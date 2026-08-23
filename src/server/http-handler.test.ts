import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

import type { TraceSession } from "../shared/trace.js";
import { emptyDiagnosticReport } from "../shared/diagnostics.js";
import { createRequestHandler, parseDiagnosticQuery, parseTranscriptQuery, toSessionDetail } from "./http-handler.js";
import type { SessionStore } from "./session-store.js";

function session(): TraceSession {
  return {
    id: "session-1",
    sourcePath: "/trace/session.jsonl",
    title: "Session",
    cwd: "/workspace",
    state: "complete",
    startMs: 0,
    endMs: 2,
    metrics: { durationMs: 2, tokens: { input: 5, cachedInput: 2, output: 1 }, inferenceCount: 1, toolCount: 1, peakContextTokens: 7, contextWindowTokens: 100, cacheHitRate: .4 },
    warnings: [],
    turns: [{
      id: "turn-1",
      codexTurnId: "turn-1",
      prompt: "Inspect this",
      state: "complete",
      startMs: 0,
      endMs: 2,
      durationMs: 2,
      tokens: { input: 5, cachedInput: 2, output: 1 },
      inferences: [{ id: "inference-1", ordinal: 1, model: "gpt-5", kind: "tool-use", summary: "", tokens: { input: 5, cachedInput: 2, output: 1 }, startMs: 0, endMs: 2, durationMs: 2, tools: [], source: { sourcePath: "/trace/session.jsonl", startRow: 0, endRow: 1 } }],
      source: { sourcePath: "/trace/session.jsonl", startRow: 0, endRow: 1 },
    }],
    transcript: [{
      id: "tool-entry",
      kind: "tool",
      label: "exec",
      preview: "pwd",
      content: null,
      model: "gpt-5",
      startMs: 0,
      endMs: 2,
      durationMs: 2,
      tokens: null,
      tool: { id: "tool-1", name: "exec", callId: "call-1", input: "pwd", inputSummary: "pwd", output: "/workspace", outputSummary: "/workspace", outputBytes: 10, startMs: 0, endMs: 2, durationMs: 2, status: "ok", source: { sourcePath: "/trace/session.jsonl", startRow: 0, endRow: 1 } },
      source: { sourcePath: "/trace/session.jsonl", startRow: 0, endRow: 1 },
    }],
    rawRecords: [{ id: "raw-1", sessionId: "session-1", timestamp: null, type: "event", payload: { private: true }, supportStatus: "supported", sourcePath: "/trace/session.jsonl", startRow: 0, endRow: 0 }],
  };
}

test("session detail excludes transcript, turns, and raw records", () => {
  const detail = toSessionDetail(session(), "version-1") as unknown as Record<string, unknown>;

  assert.equal("transcript" in detail, false);
  assert.equal("turns" in detail, false);
  assert.equal("rawRecords" in detail, false);
  assert.equal((detail.contextSeries as Array<{ inferenceId: string }>)[0]!.inferenceId, "inference-1");
  assert.deepEqual(detail.toolUsage, [{ name: "exec", count: 1 }]);
});

test("session detail receives only the diagnostic summary without trace payloads", () => {
  const diagnostics = emptyDiagnosticReport("session-1");
  diagnostics.findings.push({ id: "finding-1", detectorId: "example", detectorVersion: 1, severity: "warning", confidence: "high", title: "Slow tool operation", explanation: "Example", observed: { value: 1, unit: "ms" }, threshold: { operator: ">=", value: 1, unit: "ms" }, remediation: "Inspect it.", evidence: [] });
  diagnostics.attention = { score: 4, level: "watch", findingCount: 1, highestSeverity: "warning", leadingFindingTitle: "Slow tool operation" };
  const detail = toSessionDetail(session(), "version-1", diagnostics);

  assert.equal("findings" in detail.diagnostics, false);
  assert.equal(detail.diagnostics.findingCounts.warning, 1);
  assert.equal(detail.diagnostics.attention.leadingFindingTitle, "Slow tool operation");
  assert.equal("transcript" in (detail as unknown as Record<string, unknown>), false);
});

test("diagnostic parser accepts search, severity filters, paging, and sorting", () => {
  const result = parseDiagnosticQuery(new URL("http://local/api/diagnostics?query=timeout&severities=critical,warning&page=2&pageSize=50&sort=detector"));
  assert.deepEqual(result, { query: "timeout", severities: ["critical", "warning"], page: 2, pageSize: 50, sort: "detector" });
  assert.deepEqual(parseDiagnosticQuery(new URL("http://local/api/diagnostics?severities=bad")), { error: "Unknown diagnostic severity." });
});

test("transcript parser rejects unknown kinds and page sizes", () => {
  assert.deepEqual(parseTranscriptQuery(new URL("http://local/api/transcript?kinds=unknown")), { error: "Unknown transcript entry kind." });
  assert.deepEqual(parseTranscriptQuery(new URL("http://local/api/transcript?pageSize=11")), { error: "pageSize must be 10, 25, 50, or 100." });
});

test("transcript parser accepts a focused query", () => {
  const result = parseTranscriptQuery(new URL("http://local/api/transcript?query=tool&kinds=tool,model&failedToolsOnly=true&page=2&pageSize=50&focusTurnId=turn-9"));

  assert.deepEqual(result, { query: "tool", kinds: ["tool", "model"], failedToolsOnly: true, page: 2, pageSize: 50, focusTurnId: "turn-9" });
});

test("session route awaits an asynchronous cache-miss detail load", async (t) => {
  const detail = toSessionDetail(session(), "version-1");
  let detailCalls = 0;
  const store = {
    refresh: async () => ({ version: "1", sessions: [], attentionSessionIds: [] }),
    detail: async (id: string) => {
      detailCalls += 1;
      await Promise.resolve();
      return id === "session-1" ? detail : undefined;
    },
  } as unknown as SessionStore;
  const server = createServer(createRequestHandler(store));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const address = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${address.port}/api/session?id=session-1`);

  assert.equal(response.status, 200);
  assert.equal(detailCalls, 1);
  assert.equal((await response.json() as { session: { id: string } }).session.id, "session-1");
});
