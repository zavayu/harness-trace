import { resolve } from "node:path";

import type { CodexSessionFile, ReadResult, SessionMetrics, SessionSummary, SessionsResponse, TokenUsage, TraceSession } from "../shared/trace.js";
import { discoverSessions, resolveSessionsRoot } from "./codex/discover.js";
import { normalizeSession, toSessionSummary } from "./codex/normalize.js";
import { readSessionFile } from "./codex/reader.js";

interface CacheEntry {
  fingerprint: string;
  session: TraceSession;
}

interface UnavailableEntry {
  summary: SessionSummary;
}

type Discover = (root: string, limit?: number) => Promise<CodexSessionFile[]>;
type Read = (file: CodexSessionFile) => Promise<ReadResult>;
type Normalize = (file: CodexSessionFile, read: ReadResult) => TraceSession;

export class SessionStore {
  private readonly root: string;
  private readonly discover: Discover;
  private readonly read: Read;
  private readonly normalize: Normalize;
  private readonly cache = new Map<string, CacheEntry>();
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
    this.conversations = new Map([...grouped.entries()].map(([sessionId, entries]) => [sessionId, mergeConversation(sessionId, entries)]));
    const summaries = [...this.conversations.values()].map((session) => toSessionSummary(session, Math.max(...grouped.get(session.id)!.map(({ file }) => file.mtimeMs))));

    const maxMtime = files.reduce((maximum, file) => Math.max(maximum, file.mtimeMs), 0);
    const totalSize = files.reduce((total, file) => total + file.sizeBytes, 0);
    return {
      version: `${files.length}:${maxMtime}:${totalSize}`,
      sessions: summaries.sort((left, right) => right.mtimeMs - left.mtimeMs || left.id.localeCompare(right.id)),
    };
  }

  get(sessionId: string): TraceSession | undefined {
    return this.conversations.get(sessionId);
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
