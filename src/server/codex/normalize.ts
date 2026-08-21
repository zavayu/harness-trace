import { Buffer } from "node:buffer";

import type {
  CodexSessionFile,
  Inference,
  RawRecord,
  ReadResult,
  SessionMetrics,
  SessionState,
  SessionSummary,
  SourceRange,
  TokenUsage,
  ToolSpan,
  TraceSession,
  Turn,
} from "../../shared/trace.js";

interface WorkingTurn {
  turnId: string;
  start: RawRecord;
  records: RawRecord[];
  state: SessionState;
  terminal: RawRecord | null;
}

const EMPTY_TOKENS: TokenUsage = { input: 0, cachedInput: 0, output: 0 };

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringAt(value: unknown, key: string): string | null {
  const candidate = object(value)?.[key];
  return typeof candidate === "string" ? candidate : null;
}

function numberAt(value: unknown, key: string): number | null {
  const candidate = object(value)?.[key];
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
}

function payloadType(record: RawRecord): string | null {
  return stringAt(record.payload, "type");
}

function eventIs(record: RawRecord, type: string): boolean {
  return record.type === "event_msg" && payloadType(record) === type;
}

function responseIs(record: RawRecord, type: string): boolean {
  return record.type === "response_item" && payloadType(record) === type;
}

function toMs(timestamp: string | null): number | null {
  if (!timestamp) return null;
  const result = Date.parse(timestamp);
  return Number.isNaN(result) ? null : result;
}

function duration(startMs: number | null, endMs: number | null): number | null {
  return startMs === null || endMs === null ? null : Math.max(0, endMs - startMs);
}

function sumTokens(left: TokenUsage, right: TokenUsage): TokenUsage {
  return {
    input: left.input + right.input,
    cachedInput: left.cachedInput + right.cachedInput,
    output: left.output + right.output,
  };
}

function tokenUsage(record: RawRecord): TokenUsage {
  const info = object(object(record.payload)?.info);
  const usage = object(info?.last_token_usage);
  const inputTokens = numberAt(usage, "input_tokens") ?? 0;
  const cachedInputTokens = numberAt(usage, "cached_input_tokens") ?? 0;
  const outputTokens = numberAt(usage, "output_tokens") ?? 0;
  const reasoningOutputTokens = numberAt(usage, "reasoning_output_tokens") ?? 0;

  return {
    input: Math.max(0, inputTokens - cachedInputTokens),
    cachedInput: Math.max(0, cachedInputTokens),
    output: Math.max(0, outputTokens + reasoningOutputTokens),
  };
}

function source(records: RawRecord[]): SourceRange {
  const first = records[0];
  const last = records.at(-1);
  if (!first || !last) throw new Error("A source range requires at least one record.");
  return { sourcePath: first.sourcePath, startRow: first.startRow, endRow: last.endRow };
}

function cap(value: string): string {
  return value.length <= 4_000 ? value : `${value.slice(0, 3_997)}...`;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "[unserializable value]";
  }
}

function responseText(record: RawRecord): string | null {
  const payload = object(record.payload);
  const content = payload?.content;
  if (!Array.isArray(content)) return null;
  const parts = content
    .map((item) => object(item))
    .map((item) => stringAt(item, "text") ?? stringAt(item, "input_text") ?? stringAt(item, "output_text"))
    .filter((value): value is string => Boolean(value));
  return parts.length > 0 ? parts.join(" ") : null;
}

function callId(record: RawRecord): string | null {
  return stringAt(record.payload, "call_id") ?? stringAt(record.payload, "id");
}

function hasNonZeroExitCode(value: unknown, depth = 0): boolean {
  if (depth > 4 || typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return value.some((item) => hasNonZeroExitCode(item, depth + 1));
  const data = value as Record<string, unknown>;
  if (typeof data.exit_code === "number" && data.exit_code !== 0) return true;
  return Object.values(data).some((item) => hasNonZeroExitCode(item, depth + 1));
}

function toolOutput(record: RawRecord | undefined): { summary: string | null; outputBytes: number | null; error: boolean } {
  if (!record) return { summary: null, outputBytes: null, error: false };
  const payload = object(record.payload);
  const output = payload?.output ?? payload?.result ?? payload;
  const summary = cap(text(output));
  return {
    summary,
    outputBytes: Buffer.byteLength(text(output), "utf8"),
    error: hasNonZeroExitCode(payload) || /Process exited with code [1-9]\d*/.test(summary),
  };
}

function createTool(call: RawRecord, output: RawRecord | undefined, inference: Pick<Inference, "id">): ToolSpan {
  const payload = object(call.payload);
  const id = callId(call);
  const callStart = toMs(call.timestamp);
  const outputEnd = output ? toMs(output.timestamp) : null;
  const result = toolOutput(output);
  const rows = output && output.startRow < call.startRow ? [output, call] : output ? [call, output] : [call];
  const input = payload?.arguments ?? payload?.input ?? payload?.query ?? payload;

  return {
    id: id ? `${inference.id}:tool:${id}` : `${inference.id}:tool-row:${call.startRow}`,
    name: stringAt(payload, "name") ?? payloadType(call) ?? "tool call",
    callId: id,
    inputSummary: cap(text(input)),
    outputSummary: result.summary,
    outputBytes: result.outputBytes,
    startMs: callStart,
    endMs: outputEnd,
    durationMs: duration(callStart, outputEnd),
    status: output ? (result.error ? "error" : "ok") : "missing",
    source: source(rows),
  };
}

function inferenceKind(records: RawRecord[], tools: ToolSpan[]): Inference["kind"] {
  const hasReasoning = records.some((record) => responseIs(record, "reasoning"));
  const hasMessage = records.some((record) => responseIs(record, "message"));
  const hasTools = tools.length > 0;
  const count = [hasReasoning, hasMessage, hasTools].filter(Boolean).length;
  if (count > 1) return "mixed";
  if (hasReasoning) return "reasoning";
  if (hasMessage) return "message";
  if (hasTools) return "tool-use";
  return "unknown";
}

function inferenceSummary(records: RawRecord[]): string {
  const message = records.map(responseText).find((value): value is string => Boolean(value?.trim()));
  return cap(message?.replace(/\s+/g, " ").trim() ?? `${records.length} trace records`);
}

function createInferences(turn: WorkingTurn, turnId: string): Inference[] {
  const outputs = new Map<string, RawRecord>();
  turn.records.forEach((record) => {
    if (responseIs(record, "function_call_output") || responseIs(record, "custom_tool_call_output")) {
      const id = callId(record);
      if (id && !outputs.has(id)) outputs.set(id, record);
    }
  });

  const inferences: Inference[] = [];
  let startIndex = 0;
  let ordinal = 0;
  turn.records.forEach((record, index) => {
    if (!eventIs(record, "token_count")) return;
    const records = turn.records.slice(startIndex, index + 1);
    startIndex = index + 1;
    if (records.length === 0) return;
    ordinal += 1;
    const id = `${turnId}:inference:${ordinal}`;
    const tools = records
      .filter((item) => responseIs(item, "function_call") || responseIs(item, "custom_tool_call") || responseIs(item, "web_search_call"))
      .map((item) => createTool(item, callId(item) ? outputs.get(callId(item)!) : undefined, { id }));
    const tokenRecord = records.at(-1)!;
    const startMs = toMs(records[0]?.timestamp ?? null);
    const endMs = toMs(tokenRecord.timestamp);
    const model = stringAt(object(tokenRecord.payload)?.info, "model") ?? stringAt(tokenRecord.payload, "model");
    inferences.push({
      id,
      ordinal,
      model,
      kind: inferenceKind(records, tools),
      summary: inferenceSummary(records),
      tokens: tokenUsage(tokenRecord),
      startMs,
      endMs,
      durationMs: duration(startMs, endMs),
      tools,
      source: source(records),
    });
  });

  return inferences;
}

function createTurns(file: CodexSessionFile, records: RawRecord[]): Turn[] {
  const working: WorkingTurn[] = [];
  let current: WorkingTurn | null = null;

  records.forEach((record) => {
    if (eventIs(record, "task_started")) {
      const turnId = stringAt(record.payload, "turn_id") ?? `row:${record.startRow}`;
      current = { turnId, start: record, records: [record], state: "running", terminal: null };
      working.push(current);
      return;
    }

    if (!current) return;
    current.records.push(record);
    const recordTurnId = stringAt(record.payload, "turn_id");
    if (recordTurnId !== current.turnId) return;
    if (eventIs(record, "task_complete")) {
      current.state = "complete";
      current.terminal = record;
    }
    if (eventIs(record, "turn_aborted")) {
      current.state = "aborted";
      current.terminal = record;
    }
  });

  return working.map((item) => {
    const id = item.turnId.startsWith("row:") ? `${file.sessionId}:turn-row:${item.start.startRow}` : `${file.sessionId}:turn:${item.turnId}`;
    const inferences = createInferences(item, id);
    const tokens = inferences.reduce((total, inference) => sumTokens(total, inference.tokens), EMPTY_TOKENS);
    const endRecord = item.terminal ?? item.records.at(-1) ?? item.start;
    const startMs = toMs(item.start.timestamp);
    const endMs = toMs(endRecord.timestamp);
    const prompt = item.records
      .filter((record) => eventIs(record, "user_message"))
      .map((record) => stringAt(record.payload, "message"))
      .find((value): value is string => Boolean(value?.trim())) ?? "";
    return {
      id,
      codexTurnId: item.turnId,
      prompt: cap(prompt.replace(/\s+/g, " ").trim()),
      state: item.state,
      startMs,
      endMs,
      durationMs: duration(startMs, endMs),
      tokens,
      inferences,
      source: source(item.records),
    };
  });
}

function sessionTitle(records: RawRecord[]): string {
  const value = records
    .filter((record) => eventIs(record, "user_message"))
    .map((record) => stringAt(record.payload, "message"))
    .find((item): item is string => Boolean(item?.trim()));
  return value ? cap(value.replace(/\s+/g, " ").trim()) : "Untitled Codex session";
}

function sessionCwd(records: RawRecord[]): string | null {
  const meta = records.find((record) => record.type === "session_meta");
  return stringAt(meta?.payload, "cwd") ?? records
    .filter((record) => record.type === "turn_context")
    .map((record) => stringAt(record.payload, "cwd"))
    .find((value): value is string => Boolean(value)) ?? null;
}

function metrics(turns: Turn[]): SessionMetrics {
  const inferences = turns.flatMap((turn) => turn.inferences);
  const tokens = inferences.reduce((total, inference) => sumTokens(total, inference.tokens), EMPTY_TOKENS);
  return {
    durationMs: duration(turns[0]?.startMs ?? null, turns.at(-1)?.endMs ?? null),
    tokens,
    inferenceCount: inferences.length,
    toolCount: inferences.reduce((total, inference) => total + inference.tools.length, 0),
  };
}

export function normalizeSession(file: CodexSessionFile, read: ReadResult): TraceSession {
  const turns = createTurns(file, read.records);
  const lastTurn = turns.at(-1);
  const startMs = turns[0]?.startMs ?? toMs(read.records[0]?.timestamp ?? null);
  const endMs = lastTurn?.endMs ?? toMs(read.records.at(-1)?.timestamp ?? null);
  return {
    id: file.sessionId,
    sourcePath: file.path,
    title: sessionTitle(read.records),
    cwd: sessionCwd(read.records),
    state: lastTurn?.state ?? "running",
    startMs,
    endMs,
    metrics: metrics(turns),
    warnings: read.warnings,
    turns,
    rawRecords: read.records,
  };
}

export function toSessionSummary(session: TraceSession, mtimeMs = 0): SessionSummary {
  return {
    id: session.id,
    sourcePath: session.sourcePath,
    title: session.title,
    cwd: session.cwd,
    state: session.state,
    startMs: session.startMs,
    mtimeMs,
    metrics: session.metrics,
    warningCount: session.warnings.length,
    error: null,
  };
}
