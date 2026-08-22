import type { AttentionSummary, DiagnosticSummaryReport } from "./diagnostics.js";

export type SessionState = "complete" | "aborted" | "running";
export type SupportStatus = "supported" | "unknown";

export interface SourceRange {
  sourcePath: string;
  startRow: number;
  endRow: number;
}

export interface ParseWarning {
  row: number;
  code: "malformed-json" | "invalid-record";
  message: string;
}

export interface RawRecord extends SourceRange {
  id: string;
  sessionId: string;
  timestamp: string | null;
  type: string;
  payload: unknown;
  supportStatus: SupportStatus;
}

export interface CodexSessionFile {
  /** Stable identifier for the logical Codex conversation. */
  sessionId: string;
  /** Identifier for this physical rollout file within the conversation. */
  traceId: string;
  path: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface ReadResult {
  records: RawRecord[];
  warnings: ParseWarning[];
  ignoredTrailingFragment: boolean;
}

export interface TokenUsage {
  input: number;
  cachedInput: number;
  output: number;
}

export interface ToolSpan {
  id: string;
  name: string;
  callId: string | null;
  input: string;
  inputSummary: string;
  output: string | null;
  outputSummary: string | null;
  outputBytes: number | null;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  status: "ok" | "error" | "missing";
  source: SourceRange;
}

export type TranscriptEntryKind = "operator" | "model" | "thinking" | "tool" | "final";

export interface TranscriptEntry {
  id: string;
  kind: TranscriptEntryKind;
  label: string;
  preview: string;
  content: string | null;
  model: string | null;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  tokens: TokenUsage | null;
  tool: ToolSpan | null;
  source: SourceRange;
}

export interface Inference {
  id: string;
  ordinal: number;
  model: string | null;
  kind: "reasoning" | "message" | "tool-use" | "mixed" | "unknown";
  summary: string;
  tokens: TokenUsage;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  tools: ToolSpan[];
  source: SourceRange;
}

export interface Turn {
  id: string;
  codexTurnId: string;
  prompt: string;
  state: SessionState;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  tokens: TokenUsage;
  inferences: Inference[];
  source: SourceRange;
}

export interface SessionMetrics {
  durationMs: number | null;
  tokens: TokenUsage;
  inferenceCount: number;
  toolCount: number;
  peakContextTokens: number | null;
  contextWindowTokens: number | null;
  cacheHitRate: number | null;
}

export interface TraceSession {
  id: string;
  sourcePath: string;
  title: string;
  cwd: string | null;
  state: SessionState;
  startMs: number | null;
  endMs: number | null;
  metrics: SessionMetrics;
  warnings: ParseWarning[];
  turns: Turn[];
  transcript: TranscriptEntry[];
  rawRecords: RawRecord[];
}

export interface ContextPoint {
  inferenceId: string;
  turnId: string;
  ordinal: number;
  tokens: number;
  source: SourceRange;
}

export interface ToolUsageSummary {
  name: string;
  count: number;
}

export interface SessionDetail extends Omit<TraceSession, "turns" | "transcript" | "rawRecords"> {
  sessionVersion: string;
  turnCount: number;
  contextSeries: ContextPoint[];
  toolUsage: ToolUsageSummary[];
  diagnostics: DiagnosticSummaryReport;
}

export interface TranscriptQuery {
  query: string;
  kinds: TranscriptEntryKind[];
  failedToolsOnly: boolean;
  page: number;
  pageSize: 10 | 25 | 50 | 100;
  focusTurnId: string | null;
}

export interface TranscriptTurn {
  id: string;
  ordinal: number;
  prompt: string;
  durationMs: number | null;
  tokens: TokenUsage;
  toolCount: number;
  errorCount: number;
  model: string | null;
  operator: TranscriptEntry | null;
  final: TranscriptEntry | null;
  entries: TranscriptEntry[];
}

export interface TranscriptPageResponse {
  sessionId: string;
  sessionVersion: string;
  page: number;
  pageSize: TranscriptQuery["pageSize"];
  pageCount: number;
  totalTurns: number;
  totalEntries: number;
  turns: TranscriptTurn[];
}

export interface SessionSummary {
  id: string;
  sourcePath: string;
  title: string;
  cwd: string | null;
  state: SessionState | "unavailable";
  startMs: number | null;
  mtimeMs: number;
  metrics: SessionMetrics | null;
  warningCount: number;
  error: string | null;
  sessionVersion: string;
  attention: AttentionSummary;
}

export interface SessionsResponse {
  version: string;
  sessions: SessionSummary[];
  attentionSessionIds: string[];
}

export interface SessionResponse {
  session: SessionDetail;
}
