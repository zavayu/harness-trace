import assert from "node:assert/strict";
import test from "node:test";

import type { CodexSessionFile, ReadResult, TraceSession } from "../shared/trace.js";
import { SessionStore } from "./session-store.js";

function file(id: string, sizeBytes: number, mtimeMs = 100): CodexSessionFile {
  return { sessionId: id, traceId: id, path: `C:/trace/${id}.jsonl`, sizeBytes, mtimeMs };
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

function segment(sessionId: string, traceId: string, startMs: number, prompt: string): { file: CodexSessionFile; session: TraceSession } {
  const sessionFile = { sessionId, traceId, path: `C:/trace/${traceId}.jsonl`, sizeBytes: 10, mtimeMs: startMs };
  return {
    file: sessionFile,
    session: { ...trace(sessionFile), startMs, endMs: startMs + 10, title: prompt, transcript: [{ id: `${traceId}:operator`, kind: "operator", label: "Operator input", preview: prompt, content: prompt, model: null, startMs, endMs: startMs, durationMs: 0, tokens: null, tool: null, source: { sourcePath: sessionFile.path, startRow: 0, endRow: 0 } }] },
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

  assert.equal(await store.detail("first"), undefined);
});

test("merges rollout files that share a Codex session ID", async () => {
  const first = segment("conversation-1", "trace-a", 10, "Plan the viewer.");
  const second = segment("conversation-1", "trace-b", 20, "Implement the viewer.");
  const sessions = new Map([[first.file.path, first.session], [second.file.path, second.session]]);
  const store = new SessionStore({
    root: "C:/trace",
    discover: async () => [first.file, second.file],
    read: async () => ({ records: [], warnings: [], ignoredTrailingFragment: false }),
    normalize: (sessionFile) => sessions.get(sessionFile.path)!,
  });

  const result = await store.refresh();

  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0]!.id, "conversation-1");
  assert.equal(result.sessions[0]!.title, "Plan the viewer.");
  assert.equal((await store.detail("conversation-1"))?.title, "Plan the viewer.");
});

test("keeps an unchanged logical session version without rereading the compact index", async () => {
  const reads: string[] = [];
  const target = file("first", 10);
  const store = storeFor(() => [target], reads);

  const firstResponse = await store.refresh();
  const firstVersion = store.getVersion("first");
  const secondResponse = await store.refresh();

  assert.equal(store.getVersion("first"), firstVersion);
  assert.equal(secondResponse.sessions[0]!.sessionVersion, firstResponse.sessions[0]!.sessionVersion);
  assert.deepEqual(reads, ["first"]);
});

test("changes only the changed logical session version", async () => {
  const reads: string[] = [];
  let files = [file("first", 10), file("second", 20)];
  const store = storeFor(() => files, reads);

  await store.refresh();
  const firstVersion = store.getVersion("first");
  const secondVersion = store.getVersion("second");
  files = [file("first", 11), file("second", 20)];
  await store.refresh();

  assert.notEqual(store.getVersion("first"), firstVersion);
  assert.equal(store.getVersion("second"), secondVersion);
});

test("summary payloads contain no transcript or raw records", async () => {
  const reads: string[] = [];
  const store = storeFor(() => [file("first", 10)], reads);

  const response = await store.refresh();
  const summary = response.sessions[0]! as unknown as Record<string, unknown>;

  assert.equal("transcript" in summary, false);
  assert.equal("rawRecords" in summary, false);
  assert.deepEqual(response.attentionSessionIds, []);
});

test("reuses a full report while resident and reparses after a changed logical version", async () => {
  const reads: string[] = [];
  let files = [file("first", 10)];
  const store = storeFor(() => files, reads);

  await store.refresh();
  await store.detail("first");
  await store.detail("first");
  assert.deepEqual(reads, ["first", "first"]);

  files = [file("first", 11)];
  await store.refresh();
  await store.detail("first");
  assert.deepEqual(reads, ["first", "first", "first", "first"]);
});

test("retains only three full logical sessions in least-recently-used order", async () => {
  const reads: string[] = [];
  const store = storeFor(() => [file("a", 1), file("b", 1), file("c", 1), file("d", 1)], reads);

  await store.refresh();
  await store.detail("a");
  await store.detail("b");
  await store.detail("c");
  await store.detail("a");
  await store.detail("d");
  const readsBeforeB = reads.filter((id) => id === "b").length;
  await store.detail("b");

  assert.equal(reads.filter((id) => id === "b").length, readsBeforeB + 1);
  assert.equal(reads.filter((id) => id === "a").length, 2);
});
