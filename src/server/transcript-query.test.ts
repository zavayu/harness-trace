import assert from "node:assert/strict";
import test from "node:test";

import type { SessionMetrics, TokenUsage, TraceSession, TranscriptEntry, Turn } from "../shared/trace.js";
import { queryTranscript } from "./transcript-query.js";

const TOKENS: TokenUsage = { input: 1, cachedInput: 0, output: 1 };
const METRICS: SessionMetrics = { durationMs: 1, tokens: TOKENS, inferenceCount: 0, toolCount: 0, peakContextTokens: null, contextWindowTokens: null, cacheHitRate: null };

function turn(index: number): Turn {
  const row = index * 3;
  return {
    id: `turn-${index}`,
    codexTurnId: `turn-${index}`,
    prompt: `Prompt ${index}`,
    state: "complete",
    startMs: row,
    endMs: row + 2,
    durationMs: 2,
    tokens: TOKENS,
    inferences: [],
    source: { sourcePath: "/trace/session.jsonl", startRow: row, endRow: row + 2 },
  };
}

function entry(index: number, kind: TranscriptEntry["kind"], text: string, status: "ok" | "error" = "ok"): TranscriptEntry {
  const row = Math.floor(index / 10) * 3 + index % 10;
  return {
    id: `entry-${index}`,
    kind,
    label: kind,
    preview: text,
    content: text,
    model: null,
    startMs: row,
    endMs: row,
    durationMs: 0,
    tokens: null,
    tool: kind === "tool" ? {
      id: `tool-${index}`,
      name: "exec",
      callId: `call-${index}`,
      input: text,
      inputSummary: text,
      output: text,
      outputSummary: text,
      outputBytes: text.length,
      startMs: row,
      endMs: row,
      durationMs: 0,
      status,
      source: { sourcePath: "/trace/session.jsonl", startRow: row, endRow: row },
    } : null,
    source: { sourcePath: "/trace/session.jsonl", startRow: row, endRow: row },
  };
}

function session(): TraceSession {
  const turns = Array.from({ length: 12 }, (_, index) => turn(index));
  const transcript = turns.flatMap((_, index) => [
    entry(index * 10, "operator", `Prompt ${index}`),
    entry(index * 10 + 1, "tool", index === 8 ? "needle output" : `output ${index}`, index === 3 ? "error" : "ok"),
    entry(index * 10 + 2, "final", `Final ${index}`),
  ]);
  return {
    id: "session-1",
    sourcePath: "/trace/session.jsonl",
    title: "Session",
    cwd: null,
    state: "complete",
    startMs: 0,
    endMs: 36,
    metrics: { ...METRICS, toolCount: 12 },
    warnings: [],
    turns,
    transcript,
    rawRecords: [],
  };
}

function query(overrides: Partial<Parameters<typeof queryTranscript>[1]> = {}) {
  return {
    query: "",
    kinds: [],
    failedToolsOnly: false,
    page: 1,
    pageSize: 10 as const,
    focusTurnId: null,
    ...overrides,
  };
}

test("searches the complete session before taking a page", () => {
  const result = queryTranscript(session(), query({ query: "needle output" }));

  assert.equal(result.totalTurns, 1);
  assert.equal(result.turns[0]!.id, "turn-8");
  assert.deepEqual(result.turns[0]!.entries.map((item) => item.kind), ["tool"]);
});

test("filters failed tools without leaking unrelated work entries", () => {
  const result = queryTranscript(session(), query({ failedToolsOnly: true }));

  assert.equal(result.totalTurns, 1);
  assert.equal(result.turns[0]!.id, "turn-3");
  assert.deepEqual(result.turns[0]!.entries.map((item) => item.kind), ["tool"]);
});

test("computes the page containing a focused turn", () => {
  const result = queryTranscript(session(), query({ focusTurnId: "turn-11" }));

  assert.equal(result.page, 2);
  assert.equal(result.turns[0]!.id, "turn-10");
});

test("clamps an out-of-range page after filtering", () => {
  const result = queryTranscript(session(), query({ page: 9 }));

  assert.equal(result.pageCount, 2);
  assert.equal(result.page, 2);
  assert.equal(result.turns.length, 2);
});
