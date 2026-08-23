import { resolve } from "node:path";

import type { AttentionSummary, DiagnosticQuery, DiagnosticReport } from "../shared/diagnostics.js";
import type { CodexSessionFile, ParseWarning, RawRecord, ReadResult, SessionDetail, SessionMetrics, SessionSummary, SessionsResponse, TokenUsage, TraceSession, TranscriptPageResponse, TranscriptQuery } from "../shared/trace.js";
import { discoverSessions, resolveSessionsRoot } from "./codex/discover.js";
import { normalizeSession, toSessionSummary } from "./codex/normalize.js";
import { readSessionEvidence, readSessionFile } from "./codex/reader.js";
import { detectorManifest, runDiagnostics } from "./diagnostics/registry.js";
import { toSessionDetail } from "./http-handler.js";
import { queryTranscript } from "./transcript-query.js";

const FULL_SESSION_CACHE_LIMIT = 3;

interface UnavailableEntry { summary: SessionSummary; }

interface CompactSessionEntry {
  version: string;
  detectorKey: string;
  sources: CodexSessionFile[];
  summary: SessionSummary;
  detail: SessionDetail;
  coverage: DiagnosticReport["coverage"];
}

interface FullSessionCacheEntry {
  version: string;
  detectorKey: string;
  session: TraceSession;
  report: DiagnosticReport;
}

type Discover = (root: string, limit?: number) => Promise<CodexSessionFile[]>;
type Read = (file: CodexSessionFile) => Promise<ReadResult>;
type Normalize = (file: CodexSessionFile, read: ReadResult) => TraceSession;

const NO_ATTENTION: AttentionSummary = { score: 0, level: null, findingCount: 0, highestSeverity: null, leadingFindingTitle: null };

export class SessionStore {
  private readonly root: string;
  private readonly discover: Discover;
  private readonly read: Read;
  private readonly normalize: Normalize;
  private compact = new Map<string, CompactSessionEntry>();
  private full = new Map<string, FullSessionCacheEntry>();
  private unavailable = new Map<string, UnavailableEntry>();

  constructor(options: { root?: string; discover?: Discover; read?: Read; normalize?: Normalize } = {}) {
    this.root = resolve(options.root ?? resolveSessionsRoot());
    this.discover = options.discover ?? discoverSessions;
    this.read = options.read ?? readSessionFile;
    this.normalize = options.normalize ?? normalizeSession;
  }

  async refresh(): Promise<SessionsResponse> {
    const files = await this.discover(this.root, 1_000);
    const grouped = groupFiles(files);
    const currentDetectorKey = detectorManifest();
    const nextCompact = new Map<string, CompactSessionEntry>();
    const nextUnavailable = new Map<string, UnavailableEntry>();

    for (const [sessionId, sourceFiles] of grouped) {
      const version = logicalVersion(sourceFiles);
      const existing = this.compact.get(sessionId);
      if (existing?.version === version && existing.detectorKey === currentDetectorKey) {
        nextCompact.set(sessionId, existing);
        continue;
      }
      try {
        const session = await this.loadLogicalSession(sessionId, sourceFiles);
        const report = runDiagnostics(session);
        const summary: SessionSummary = {
          ...toSessionSummary(session, Math.max(...sourceFiles.map((file) => file.mtimeMs))),
          sessionVersion: version,
          attention: report.attention,
        };
        nextCompact.set(sessionId, {
          version,
          detectorKey: currentDetectorKey,
          sources: [...sourceFiles],
          summary,
          detail: toSessionDetail(session, version, report),
          coverage: report.coverage,
        });
      } catch (error) {
        this.full.delete(sessionId);
        const latest = sourceFiles.reduce((current, file) => current.mtimeMs > file.mtimeMs ? current : file);
        nextUnavailable.set(sessionId, { summary: unavailableSummary(sessionId, latest, version, error) });
      }
    }

    this.compact = nextCompact;
    this.unavailable = nextUnavailable;
    for (const [sessionId, entry] of this.full) {
      const compact = this.compact.get(sessionId);
      if (!compact || compact.version !== entry.version || compact.detectorKey !== entry.detectorKey) this.full.delete(sessionId);
    }

    const summaries = [...nextCompact.values(), ...nextUnavailable.values()].map((entry) => entry.summary);
    const maxMtime = files.reduce((maximum, file) => Math.max(maximum, file.mtimeMs), 0);
    const totalSize = files.reduce((total, file) => total + file.sizeBytes, 0);
    return {
      version: `${files.length}:${maxMtime}:${totalSize}`,
      sessions: summaries.sort((left, right) => right.mtimeMs - left.mtimeMs || left.id.localeCompare(right.id)),
      attentionSessionIds: summaries
        .filter((summary) => summary.attention.score > 0)
        .sort((left, right) => right.attention.score - left.attention.score
          || severityRank(right.attention.highestSeverity) - severityRank(left.attention.highestSeverity)
          || right.mtimeMs - left.mtimeMs || left.id.localeCompare(right.id))
        .map((summary) => summary.id),
    };
  }

  getVersion(sessionId: string): string | undefined { return this.compact.get(sessionId)?.version; }

  async detail(sessionId: string): Promise<SessionDetail | undefined> {
    const entry = await this.acquireFull(sessionId);
    return entry ? toSessionDetail(entry.session, entry.version, entry.report) : undefined;
  }

  async transcript(sessionId: string, query: TranscriptQuery): Promise<TranscriptPageResponse | undefined> {
    const entry = await this.acquireFull(sessionId);
    return entry ? { ...queryTranscript(entry.session, query), sessionVersion: entry.version } : undefined;
  }

  async diagnosticPage(sessionId: string, query: DiagnosticQuery) {
    const entry = await this.acquireFull(sessionId);
    if (!entry) return undefined;
    const search = query.query.trim().toLowerCase();
    const filtered = entry.report.findings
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
      reportVersion: entry.report.reportVersion,
      page,
      pageSize: query.pageSize,
      pageCount,
      totalFindings: findings.length,
      findings: findings.slice((page - 1) * query.pageSize, page * query.pageSize),
    };
  }

  async evidence(sessionId: string, sourcePath: string, startRow: number, endRow: number): Promise<{ records: RawRecord[]; warnings: ParseWarning[] } | undefined> {
    const path = resolve(sourcePath);
    const source = this.compact.get(sessionId)?.sources.find((file) => resolve(file.path) === path);
    if (!source) return undefined;
    try { return await readSessionEvidence(source, startRow, endRow); } catch { return undefined; }
  }

  private async acquireFull(sessionId: string): Promise<FullSessionCacheEntry | undefined> {
    const compact = this.compact.get(sessionId);
    if (!compact) return undefined;
    const cached = this.full.get(sessionId);
    if (cached?.version === compact.version && cached.detectorKey === compact.detectorKey) {
      this.touchFull(sessionId, cached);
      return cached;
    }
    if (cached) this.full.delete(sessionId);
    try {
      const session = await this.loadLogicalSession(sessionId, compact.sources);
      const entry: FullSessionCacheEntry = { version: compact.version, detectorKey: compact.detectorKey, session, report: runDiagnostics(session) };
      this.touchFull(sessionId, entry);
      this.evictFull();
      return entry;
    } catch { return undefined; }
  }

  private touchFull(sessionId: string, entry: FullSessionCacheEntry): void {
    this.full.delete(sessionId);
    this.full.set(sessionId, entry);
  }

  private evictFull(): void {
    while (this.full.size > FULL_SESSION_CACHE_LIMIT) {
      const oldest = this.full.keys().next().value;
      if (oldest === undefined) return;
      this.full.delete(oldest);
    }
  }

  private async loadLogicalSession(sessionId: string, files: CodexSessionFile[]): Promise<TraceSession> {
    const sessions: Array<{ file: CodexSessionFile; session: TraceSession }> = [];
    for (const file of files) sessions.push({ file, session: this.normalize(file, await this.read(file)) });
    return mergeConversation(sessionId, sessions);
  }
}

function groupFiles(files: CodexSessionFile[]): Map<string, CodexSessionFile[]> {
  const grouped = new Map<string, CodexSessionFile[]>();
  for (const file of files) {
    const entries = grouped.get(file.sessionId) ?? [];
    entries.push(file);
    grouped.set(file.sessionId, entries);
  }
  return grouped;
}

function logicalVersion(files: CodexSessionFile[]): string {
  return files.map((file) => `${file.traceId}:${file.mtimeMs}:${file.sizeBytes}`).sort().join("|");
}

function unavailableSummary(sessionId: string, file: CodexSessionFile, version: string, error: unknown): SessionSummary {
  return { id: sessionId, sourcePath: file.path, title: "Unavailable Codex session", cwd: null, state: "unavailable", startMs: null, mtimeMs: file.mtimeMs, metrics: null, warningCount: 0, error: conciseError(error), sessionVersion: version, attention: NO_ATTENTION };
}

function severityRank(severity: AttentionSummary["highestSeverity"]): number {
  return severity === "critical" ? 3 : severity === "warning" ? 2 : severity === "information" ? 1 : 0;
}

const EMPTY_TOKENS: TokenUsage = { input: 0, cachedInput: 0, output: 0 };
function sumTokens(left: TokenUsage, right: TokenUsage): TokenUsage { return { input: left.input + right.input, cachedInput: left.cachedInput + right.cachedInput, output: left.output + right.output }; }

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
  return { durationMs: firstStart === null || lastEnd === null ? null : Math.max(0, lastEnd - firstStart), tokens, inferenceCount: sessions.reduce((total, session) => total + session.metrics.inferenceCount, 0), toolCount: sessions.reduce((total, session) => total + session.metrics.toolCount, 0), peakContextTokens: sessions.reduce<number | null>((peak, session) => Math.max(peak ?? 0, session.metrics.peakContextTokens ?? 0) || null, null), contextWindowTokens: sessions.reduce<number | null>((window, session) => Math.max(window ?? 0, session.metrics.contextWindowTokens ?? 0) || null, null), cacheHitRate: totalInput > 0 ? tokens.cachedInput / totalInput : null };
}

function mergeConversation(sessionId: string, entries: Array<{ file: CodexSessionFile; session: TraceSession }>): TraceSession {
  const ordered = [...entries].sort((left, right) => (left.session.startMs ?? left.file.mtimeMs) - (right.session.startMs ?? right.file.mtimeMs) || left.file.path.localeCompare(right.file.path));
  const sessions = ordered.map(({ session }) => session);
  const latest = sessions.at(-1)!;
  return { ...latest, id: sessionId, title: meaningfulTitle(sessions) ?? latest.title, startMs: sessions.map((session) => session.startMs).find((value): value is number => value !== null) ?? null, endMs: [...sessions].reverse().map((session) => session.endMs).find((value): value is number => value !== null) ?? null, metrics: mergedMetrics(sessions), warnings: sessions.flatMap((session) => session.warnings), turns: sessions.flatMap((session) => session.turns), transcript: sessions.flatMap((session) => session.transcript), rawRecords: sessions.flatMap((session) => session.rawRecords) };
}

function conciseError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unable to read this session.";
  return message.replace(/\s+/g, " ").slice(0, 180);
}
