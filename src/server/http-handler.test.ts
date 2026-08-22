import assert from "node:assert/strict";
import test from "node:test";

import type { TraceSession } from "../shared/trace.js";
import { emptyDiagnosticReport } from "../shared/diagnostics.js";
import { parseTranscriptQuery, toSessionDetail } from "./http-handler.js";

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

test("session detail receives the full diagnostic report without trace payloads", () => {
  const diagnostics = emptyDiagnosticReport("session-1");
  diagnostics.attention = { score: 4, level: "watch", findingCount: 1, highestSeverity: "warning", leadingFindingTitle: "Slow tool operation" };
  const detail = toSessionDetail(session(), "version-1", diagnostics);

  assert.strictEqual(detail.diagnostics, diagnostics);
  assert.equal(detail.diagnostics.attention.leadingFindingTitle, "Slow tool operation");
  assert.equal("transcript" in (detail as unknown as Record<string, unknown>), false);
});

test("transcript parser rejects unknown kinds and page sizes", () => {
  assert.deepEqual(parseTranscriptQuery(new URL("http://local/api/transcript?kinds=unknown")), { error: "Unknown transcript entry kind." });
  assert.deepEqual(parseTranscriptQuery(new URL("http://local/api/transcript?pageSize=11")), { error: "pageSize must be 10, 25, 50, or 100." });
});

test("transcript parser accepts a focused query", () => {
  const result = parseTranscriptQuery(new URL("http://local/api/transcript?query=tool&kinds=tool,model&failedToolsOnly=true&page=2&pageSize=50&focusTurnId=turn-9"));

  assert.deepEqual(result, { query: "tool", kinds: ["tool", "model"], failedToolsOnly: true, page: 2, pageSize: 50, focusTurnId: "turn-9" });
});
