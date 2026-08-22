import assert from "node:assert/strict";
import test from "node:test";

import type { CodexSessionFile, RawRecord, ReadResult } from "../../shared/trace.js";
import { normalizeSession } from "./normalize.js";

const file: CodexSessionFile = {
  sessionId: "session-1",
  traceId: "trace-1",
  path: "/trace/rollout.jsonl",
  mtimeMs: 100,
  sizeBytes: 1000,
};

function record(row: number, type: string, payload: unknown, timestamp = `2026-01-01T00:00:0${row}Z`): RawRecord {
  return {
    id: `session-1:row:${row}`,
    sessionId: "session-1",
    timestamp,
    type,
    payload,
    supportStatus: "supported",
    sourcePath: file.path,
    startRow: row,
    endRow: row,
  };
}

function read(records: RawRecord[]): ReadResult {
  return { records, warnings: [], ignoredTrailingFragment: false };
}

function token(row: number, usage: Record<string, number>, timestamp?: string): RawRecord {
  return record(row, "event_msg", { type: "token_count", info: { last_token_usage: usage } }, timestamp);
}

test("pairs a tool result by call_id even when timestamps are out of order", () => {
  const session = normalizeSession(file, read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a" }),
    record(1, "response_item", { type: "function_call", name: "shell", call_id: "call-a", arguments: "pwd" }, "2026-01-01T00:00:09Z"),
    record(2, "response_item", { type: "function_call_output", call_id: "call-a", output: "C:/Harness Trace" }, "2026-01-01T00:00:03Z"),
    token(3, { input_tokens: 10, cached_input_tokens: 2, output_tokens: 5, reasoning_output_tokens: 1 }),
    record(4, "event_msg", { type: "task_complete", turn_id: "turn-a" }),
  ]));

  const tool = session.turns[0]!.inferences[0]!.tools[0]!;
  assert.equal(tool.callId, "call-a");
  assert.equal(tool.source.startRow, 1);
  assert.equal(tool.source.endRow, 2);
  assert.equal(tool.durationMs, 0);
});

test("returns identical IDs for identical input", () => {
  const fixture = read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a" }),
    token(1, { input_tokens: 10, cached_input_tokens: 0, output_tokens: 2, reasoning_output_tokens: 0 }),
    record(2, "event_msg", { type: "task_complete", turn_id: "turn-a" }),
  ]);
  const first = normalizeSession(file, fixture);
  const second = normalizeSession(file, fixture);

  assert.deepEqual(
    [first.id, ...first.turns.flatMap((turn) => [turn.id, ...turn.inferences.flatMap((inference) => [inference.id, ...inference.tools.map((tool) => tool.id)])])],
    [second.id, ...second.turns.flatMap((turn) => [turn.id, ...turn.inferences.flatMap((inference) => [inference.id, ...inference.tools.map((tool) => tool.id)])])],
  );
});

test("keeps an unfinished turn visible as running", () => {
  const session = normalizeSession(file, read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a" }),
  ]));

  assert.equal(session.turns[0]!.state, "running");
  assert.equal(session.state, "running");
});

test("counts each token_count record once", () => {
  const session = normalizeSession(file, read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a" }),
    token(1, { input_tokens: 10, cached_input_tokens: 3, output_tokens: 2, reasoning_output_tokens: 1 }),
    token(2, { input_tokens: 20, cached_input_tokens: 5, output_tokens: 4, reasoning_output_tokens: 2 }),
    record(3, "event_msg", { type: "task_complete", turn_id: "turn-a" }),
  ]));

  assert.deepEqual(session.metrics.tokens, { input: 22, cachedInput: 8, output: 9 });
  assert.equal(session.metrics.inferenceCount, 2);
});

test("creates a readable transcript with semantic message and tool entries", () => {
  const session = normalizeSession(file, read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a", model_context_window: 200_000 }),
    record(1, "turn_context", { turn_id: "turn-a", model: "gpt-5.6-codex" }),
    record(2, "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Inspect the current project." }] }),
    record(3, "response_item", { type: "function_call", name: "shell", call_id: "call-a", arguments: "git status --short" }),
    record(4, "response_item", { type: "function_call_output", call_id: "call-a", output: " M src/ui/App.tsx" }),
    record(5, "response_item", { type: "message", role: "assistant", phase: "commentary", content: [{ type: "output_text", text: "I found one modified file." }] }),
    record(6, "event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 100, cached_input_tokens: 25, output_tokens: 5, reasoning_output_tokens: 0 } } }),
    record(7, "event_msg", { type: "agent_message", message: "The project has one modified file." }),
    record(8, "event_msg", { type: "task_complete", turn_id: "turn-a" }),
  ]));

  assert.deepEqual(session.transcript.map((entry) => entry.kind), ["operator", "tool", "model", "final"]);
  const tool = session.transcript[1]!.tool!;
  assert.equal(tool.input, "git status --short");
  assert.equal(tool.output, " M src/ui/App.tsx");
  assert.equal(session.transcript[0]!.model, "gpt-5.6-codex");
  assert.equal(session.turns[0]!.inferences[0]!.model, "gpt-5.6-codex");
  assert.equal(session.metrics.peakContextTokens, 100);
  assert.equal(session.metrics.contextWindowTokens, 200_000);
  assert.equal(session.metrics.cacheHitRate, .25);
});

test("uses response-item user prompts and final-answer phases from desktop traces", () => {
  const session = normalizeSession(file, read([
    record(0, "event_msg", { type: "task_started", turn_id: "turn-a" }),
    record(1, "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>irrelevant</environment_context>" }] }),
    record(2, "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Summarize the current trace." }] }),
    record(3, "response_item", { type: "message", role: "assistant", phase: "final_answer", content: [{ type: "output_text", text: "The trace is complete." }] }),
    token(4, { input_tokens: 10, cached_input_tokens: 0, output_tokens: 2, reasoning_output_tokens: 0 }),
    record(5, "event_msg", { type: "task_complete", turn_id: "turn-a" }),
  ]));

  assert.equal(session.turns[0]!.prompt, "Summarize the current trace.");
  assert.equal(session.transcript.find((entry) => entry.kind === "final")?.content, "The trace is complete.");
  assert.equal(session.transcript.filter((entry) => entry.kind === "model").length, 0);
});
