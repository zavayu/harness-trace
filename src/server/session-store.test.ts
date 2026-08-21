import assert from "node:assert/strict";
import test from "node:test";

import type { CodexSessionFile, ReadResult, TraceSession } from "../shared/trace.js";
import { SessionStore } from "./session-store.js";

function file(id: string, sizeBytes: number, mtimeMs = 100): CodexSessionFile {
  return { sessionId: id, path: `C:/trace/${id}.jsonl`, sizeBytes, mtimeMs };
}

function trace(sessionFile: CodexSessionFile): TraceSession {
  return {
    id: sessionFile.sessionId,
    sourcePath: sessionFile.path,
    title: sessionFile.sessionId,
    cwd: null,
    state: "complete",
    startMs: 0,
    endMs: 1,
    metrics: { durationMs: 1, tokens: { input: 0, cachedInput: 0, output: 0 }, inferenceCount: 0, toolCount: 0, peakContextTokens: null, contextWindowTokens: null, cacheHitRate: null },
    warnings: [],
    turns: [],
    transcript: [],
    rawRecords: [],
  };
}

function storeFor(files: () => CodexSessionFile[], reads: string[]): SessionStore {
  return new SessionStore({
    root: "C:/trace",
    discover: async () => files(),
    read: async (sessionFile) => {
      reads.push(sessionFile.sessionId);
      return { records: [], warnings: [], ignoredTrailingFragment: false } satisfies ReadResult;
    },
    normalize: (sessionFile) => trace(sessionFile),
  });
}

test("does not reread an unchanged fingerprint", async () => {
  const reads: string[] = [];
  const target = file("first", 10);
  const store = storeFor(() => [target], reads);

  await store.refresh();
  await store.refresh();

  assert.deepEqual(reads, ["first"]);
});

test("rereads only the changed session", async () => {
  const reads: string[] = [];
  let files = [file("first", 10), file("second", 20)];
  const store = storeFor(() => files, reads);

  await store.refresh();
  files = [file("first", 11), file("second", 20)];
  await store.refresh();

  assert.deepEqual(reads, ["first", "second", "first"]);
});

test("removes a session that leaves the discovered slice", async () => {
  const reads: string[] = [];
  let files = [file("first", 10)];
  const store = storeFor(() => files, reads);

  await store.refresh();
  files = [];
  await store.refresh();

  assert.equal(store.get("first"), undefined);
});
