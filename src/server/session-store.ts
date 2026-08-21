import { resolve } from "node:path";

import type { CodexSessionFile, ReadResult, SessionSummary, SessionsResponse, TraceSession } from "../shared/trace.js";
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
  private unavailable = new Map<string, UnavailableEntry>();

  constructor(options: { root?: string; discover?: Discover; read?: Read; normalize?: Normalize } = {}) {
    this.root = resolve(options.root ?? resolveSessionsRoot());
    this.discover = options.discover ?? discoverSessions;
    this.read = options.read ?? readSessionFile;
    this.normalize = options.normalize ?? normalizeSession;
  }

  async refresh(): Promise<SessionsResponse> {
    const files = await this.discover(this.root, 200);
    const present = new Set<string>();
    const nextUnavailable = new Map<string, UnavailableEntry>();
    const summaries: SessionSummary[] = [];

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

      const cached = this.cache.get(path);
      if (cached) {
        summaries.push(toSessionSummary(cached.session, file.mtimeMs));
      } else {
        const unavailable = nextUnavailable.get(path) ?? this.unavailable.get(path);
        if (unavailable) summaries.push(unavailable.summary);
      }
    }

    for (const path of this.cache.keys()) {
      if (!present.has(path)) this.cache.delete(path);
    }
    this.unavailable = new Map([...nextUnavailable].filter(([path]) => present.has(path)));

    const maxMtime = files.reduce((maximum, file) => Math.max(maximum, file.mtimeMs), 0);
    const totalSize = files.reduce((total, file) => total + file.sizeBytes, 0);
    return {
      version: `${files.length}:${maxMtime}:${totalSize}`,
      sessions: summaries.sort((left, right) => right.mtimeMs - left.mtimeMs || left.id.localeCompare(right.id)),
    };
  }

  get(sessionId: string): TraceSession | undefined {
    return [...this.cache.values()].find((entry) => entry.session.id === sessionId)?.session;
  }
}

function conciseError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unable to read this session.";
  return message.replace(/\s+/g, " ").slice(0, 180);
}
