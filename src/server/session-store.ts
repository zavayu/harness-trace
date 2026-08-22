import { resolve } from "node:path";

import type { AttentionSummary, DiagnosticFinding, DiagnosticQuery, DiagnosticReport } from "../shared/diagnostics.js";
import type { CodexSessionFile, ReadResult, SessionMetrics, SessionSummary, SessionsResponse, TokenUsage, TraceSession, TranscriptPageResponse, TranscriptQuery } from "../shared/trace.js";
import { discoverSessions, resolveSessionsRoot } from "./codex/discover.js";
import { normalizeSession, toSessionSummary } from "./codex/normalize.js";
import { readSessionFile } from "./codex/reader.js";
import { queryTranscript } from "./transcript-query.js";
import { detectorManifest, runDiagnostics } from "./diagnostics/registry.js";

interface CacheEntry {
  fingerprint: string;
  session: TraceSession;
}

interface UnavailableEntry {
  summary: SessionSummary;
}

interface ConversationCacheEntry {
  version: string;
  session: TraceSession;
}

interface DiagnosticCacheEntry {
  key: string;
  report: DiagnosticReport;
}

type Discover = (root: string, limit?: number) => Promise<CodexSessionFile[]>;
type Read = (file: CodexSessionFile) => Promise<ReadResult>;
type Normalize = (file: CodexSessionFile, read: ReadResult) => TraceSession;

const NO_ATTENTION: AttentionSummary = {
  score: 0,
  level: null,
  findingCount: 0,
  highestSeverity: null,
  leadingFindingTitle: null,
};

export class SessionStore {
  private readonly root: string;
  private readonly discover: Discover;
  private readonly read: Read;
  private readonly normalize: Normalize;
  private readonly cache = new Map<string, CacheEntry>();
  private conversationCache = new Map<string, ConversationCacheEntry>();
  private diagnosticCache = new Map<string, DiagnosticCacheEntry>();
  private conversations = new Map<string, TraceSession>();
  private unavailable = new Map<string, UnavailableEntry>();

  constructor(options: { root?: string; discover?: Discover; read?: Read; normalize?: Normalize } = {}) {
    this.root = resolve(options.root ?? resolveSessionsRoot());
    this.discover = options.discover ?? discoverSessions;
    this.read = options.read ?? readSessionFile;
    this.normalize = options.normalize ?? normalizeSession;
  }

  async refresh(): Promise<SessionsResponse> {
    const files = await this.discover(this.root, 1_000);
    const present = new Set<string>();
    const nextUnavailable = new Map<string, UnavailableEntry>();

    for (const file of files) {
      const path = resolve(file.path);
      present.add(path);
      const fingerprint = `${file.mtimeMs}:${file.sizeBytes}`;
      const existing = this.cache.get(path);

      if (!existing || existing.fingerprint !== fingerprint) {
        try {
          const session = this.normalize(file, await this.read(file));
          this.cache.set(path, { fingerprint, session });
        } catch (error) {
          this.cache.delete(path);
          nextUnavailable.set(path, {
            summary: {
              id: file.sessionId,
              sourcePath: file.path,
              title: "Unavailable Codex session",
              cwd: null,
              state: "unavailable",
              startMs: null,
              mtimeMs: file.mtimeMs,
              metrics: null,
              warningCount: 0,
              error: conciseError(error),
              sessionVersion: fingerprint,
              attention: NO_ATTENTION,
            },
          });
        }
      }

    }

    for (const path of this.cache.keys()) {
      if (!present.has(path)) this.cache.delete(path);
    }
    this.unavailable = new Map([...nextUnavailable].filter(([path]) => present.has(path)));

    const grouped = new Map<string, Array<{ file: CodexSessionFile; session: TraceSession }>>();
    for (const file of files) {
      const cached = this.cache.get(resolve(file.path));
      if (!cached) continue;
      const entries = grouped.get(file.sessionId) ?? [];
      entries.push({ file, session: cached.session });
      grouped.set(file.sessionId, entries);
    }
    const nextConversationCache = new Map<string, ConversationCacheEntry>();
    for (const [sessionId, entries] of grouped) {
      const version = entries
        .map(({ file }) => `${file.traceId}:${file.mtimeMs}:${file.sizeBytes}`)
        .sort()
        .join("|");
      const existing = this.conversationCache.get(sessionId);
      const session = existing?.version === version ? existing.session : mergeConversation(sessionId, entries);
      nextConversationCache.set(sessionId, { version, session });
    }
    this.conversationCache = nextConversationCache;
    this.conversations = new Map([...nextConversationCache.entries()].map(([sessionId, entry]) => [sessionId, entry.session]));
    const presentConversationIds = new Set(nextConversationCache.keys());
    for (const sessionId of this.diagnosticCache.keys()) {
      if (!presentConversationIds.has(sessionId)) this.diagnosticCache.delete(sessionId);
    }
    const summaries = [...nextConversationCache.entries()].map(([sessionId, entry]) => ({
      ...toSessionSummary(entry.session, Math.max(...grouped.get(sessionId)!.map(({ file }) => file.mtimeMs))),
      sessionVersion: entry.version,
      attention: this.diagnostics(sessionId)?.attention ?? NO_ATTENTION,
    }));

    const maxMtime = files.reduce((maximum, file) => Math.max(maximum, file.mtimeMs), 0);
    const totalSize = files.reduce((total, file) => total + file.sizeBytes, 0);
    return {
      version: `${files.length}:${maxMtime}:${totalSize}`,
      sessions: summaries.sort((left, right) => right.mtimeMs - left.mtimeMs || left.id.localeCompare(right.id)),
      attentionSessionIds: summaries
        .filter((summary) => summary.attention.score > 0)
        .sort((left, right) => right.attention.score - left.attention.score
          || severityRank(right.attention.highestSeverity) - severityRank(left.attention.highestSeverity)
          || right.mtimeMs - left.mtimeMs
          || left.id.localeCompare(right.id))
        .map((summary) => summary.id),
    };
  }

  get(sessionId: string): TraceSession | undefined {
    return this.conversations.get(sessionId);
  }

  getVersion(sessionId: string): string | undefined {
    return this.conversationCache.get(sessionId)?.version;
  }

  diagnostics(sessionId: string): DiagnosticReport | undefined {
    const session = this.conversations.get(sessionId);
    const version = this.getVersion(sessionId);
    if (!session || !version) return undefined;
    const key = `${version}:${detectorManifest()}`;
    const cached = this.diagnosticCache.get(sessionId);
    if (cached?.key === key) return cached.report;
    const report = runDiagnostics(session);
    this.diagnosticCache.set(sessionId, { key, report });
    return report;
  }

  transcript(sessionId: string, query: TranscriptQuery): TranscriptPageResponse | undefined {
    const session = this.conversations.get(sessionId);
    const sessionVersion = this.getVersion(sessionId);
    return session && sessionVersion ? { ...queryTranscript(session, query), sessionVersion } : undefined;
  }

  diagnosticPage(sessionId: string, query: DiagnosticQuery) {
    const report = this.diagnostics(sessionId);
    if (!report) return undefined;
    const search = query.query.trim().toLowerCase();
    const severityRank = (severity: DiagnosticFinding["severity"]) => severity === "critical" ? 3 : severity === "warning" ? 2 : 1;
    const filtered = report.findings
      .filter((finding) => query.severities.length === 0 || query.severities.includes(finding.severity))
      .filter((finding) => !search || [finding.title, finding.detectorId, finding.explanation, finding.remediation, ...finding.evidence.map((evidence) => evidence.summary)].join(" ").toLowerCase().includes(search));
    const findings = [...filtered].sort((left, right) => {
      if (query.sort === "severity") return severityRank(right.severity) - severityRank(left.severity) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
      if (query.sort === "detector") return left.detectorId.localeCompare(right.detectorId) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
      return 0;
    });
    const pageCount = Math.max(1, Math.ceil(findings.length / query.pageSize));
    const page = Math.min(query.page, pageCount);
    return {
      sessionId,
      reportVersion: report.reportVersion,
      page,
      pageSize: query.pageSize,
      pageCount,
      totalFindings: findings.length,
      findings: findings.slice((page - 1) * query.pageSize, page * query.pageSize),
    };
  }

  evidence(sessionId: string, sourcePath: string, startRow: number, endRow: number) {
    const session = this.conversations.get(sessionId);
    if (!session) return undefined;
    return {
      records: session.rawRecords.filter((record) => record.sourcePath === sourcePath && record.startRow >= startRow && record.endRow <= endRow),
      warnings: session.warnings.filter((warning) => warning.row >= startRow && warning.row <= endRow),
    };
  }
}

function severityRank(severity: AttentionSummary["highestSeverity"]): number {
  return severity === "critical" ? 3 : severity === "warning" ? 2 : severity === "information" ? 1 : 0;
}

const EMPTY_TOKENS: TokenUsage = { input: 0, cachedInput: 0, output: 0 };

function sumTokens(left: TokenUsage, right: TokenUsage): TokenUsage {
  return { input: left.input + right.input, cachedInput: left.cachedInput + right.cachedInput, output: left.output + right.output };
}

function meaningfulTitle(sessions: TraceSession[]): string | null {
  const operatorEntries = sessions.flatMap((session) => session.transcript).filter((entry) => entry.kind === "operator");
  for (const entry of operatorEntries) {
    const value = (entry.content ?? entry.preview).replace(/\s+/g, " ").trim();
    if (value.length < 12 || /^<(?:recommended_plugins|environment_context|in-app-browser-context)/i.test(value)) continue;
    return value.slice(0, 110);
  }
  return null;
}

function mergedMetrics(sessions: TraceSession[]): SessionMetrics {
  const tokens = sessions.reduce((total, session) => sumTokens(total, session.metrics.tokens), EMPTY_TOKENS);
  const totalInput = tokens.input + tokens.cachedInput;
  const firstStart = sessions.map((session) => session.startMs).filter((value): value is number => value !== null).at(0) ?? null;
  const lastEnd = [...sessions].reverse().map((session) => session.endMs).find((value): value is number => value !== null) ?? null;
  return {
    durationMs: firstStart === null || lastEnd === null ? null : Math.max(0, lastEnd - firstStart),
    tokens,
    inferenceCount: sessions.reduce((total, session) => total + session.metrics.inferenceCount, 0),
    toolCount: sessions.reduce((total, session) => total + session.metrics.toolCount, 0),
    peakContextTokens: sessions.reduce<number | null>((peak, session) => Math.max(peak ?? 0, session.metrics.peakContextTokens ?? 0) || null, null),
    contextWindowTokens: sessions.reduce<number | null>((window, session) => Math.max(window ?? 0, session.metrics.contextWindowTokens ?? 0) || null, null),
    cacheHitRate: totalInput > 0 ? tokens.cachedInput / totalInput : null,
  };
}

function mergeConversation(sessionId: string, entries: Array<{ file: CodexSessionFile; session: TraceSession }>): TraceSession {
  const ordered = [...entries].sort((left, right) => (left.session.startMs ?? left.file.mtimeMs) - (right.session.startMs ?? right.file.mtimeMs) || left.file.path.localeCompare(right.file.path));
  const sessions = ordered.map(({ session }) => session);
  const latest = sessions.at(-1)!;
  return {
    ...latest,
    id: sessionId,
    title: meaningfulTitle(sessions) ?? latest.title,
    startMs: sessions.map((session) => session.startMs).find((value): value is number => value !== null) ?? null,
    endMs: [...sessions].reverse().map((session) => session.endMs).find((value): value is number => value !== null) ?? null,
    metrics: mergedMetrics(sessions),
    warnings: sessions.flatMap((session) => session.warnings),
    turns: sessions.flatMap((session) => session.turns),
    transcript: sessions.flatMap((session) => session.transcript),
    rawRecords: sessions.flatMap((session) => session.rawRecords),
  };
}

function conciseError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unable to read this session.";
  return message.replace(/\s+/g, " ").slice(0, 180);
}
