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
  sessionId: string;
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
  inputSummary: string;
  outputSummary: string | null;
  outputBytes: number | null;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  status: "ok" | "error" | "missing";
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
  rawRecords: RawRecord[];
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
}

export interface SessionsResponse {
  version: string;
  sessions: SessionSummary[];
}

export interface SessionResponse {
  session: TraceSession;
}
