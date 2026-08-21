import type { Inference, SourceRange, ToolSpan, TraceSession, Turn } from "../../shared/trace";

export interface SourceSelection {
  entityId: string;
  source: SourceRange;
}

interface TraceTreeProps {
  session: TraceSession;
  selection: SourceSelection | null;
  onSelect: (selection: SourceSelection) => void;
}

function clock(value: number | null): string {
  if (value === null) return "time unavailable";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(value);
}

function duration(value: number | null): string {
  if (value === null) return "—";
  return value < 1_000 ? `${value}ms` : `${(value / 1_000).toFixed(value < 10_000 ? 1 : 0)}s`;
}

function tokens(inference: Inference): string {
  const { input, cachedInput, output } = inference.tokens;
  return `${input.toLocaleString()} in · ${cachedInput.toLocaleString()} cache · ${output.toLocaleString()} out`;
}

function TreeButton({ label, detail, state, selected, onClick, level }: { label: string; detail: string; state?: string; selected: boolean; onClick: () => void; level: number }) {
  return <button className={`trace-row trace-level-${level} ${selected ? "is-selected" : ""}`} onClick={onClick}>
    <span className="trace-row-label"><span className={`trace-state ${state ?? ""}`} />{label}</span>
    <span className="trace-row-detail">{detail}</span>
  </button>;
}

function ToolRow({ tool, selection, onSelect }: { tool: ToolSpan; selection: SourceSelection | null; onSelect: TraceTreeProps["onSelect"] }) {
  return <TreeButton label={tool.name} detail={`${tool.status} · ${duration(tool.durationMs)}${tool.outputBytes === null ? "" : ` · ${tool.outputBytes.toLocaleString()} B`}`} state={tool.status} level={3} selected={selection?.entityId === tool.id} onClick={() => onSelect({ entityId: tool.id, source: tool.source })} />;
}

function InferenceRow({ inference, selection, onSelect }: { inference: Inference; selection: SourceSelection | null; onSelect: TraceTreeProps["onSelect"] }) {
  return <>
    <TreeButton label={inference.summary} detail={`${clock(inference.startMs)} · ${duration(inference.durationMs)} · ${tokens(inference)}`} state={inference.kind} level={2} selected={selection?.entityId === inference.id} onClick={() => onSelect({ entityId: inference.id, source: inference.source })} />
    {inference.tools.map((tool) => <ToolRow key={tool.id} tool={tool} selection={selection} onSelect={onSelect} />)}
  </>;
}

function TurnRow({ turn, selection, onSelect }: { turn: Turn; selection: SourceSelection | null; onSelect: TraceTreeProps["onSelect"] }) {
  return <section className="turn-group">
    <TreeButton label={turn.prompt || `Turn ${turn.codexTurnId}`} detail={`${turn.state} · ${clock(turn.startMs)} · ${duration(turn.durationMs)}`} state={turn.state} level={1} selected={selection?.entityId === turn.id} onClick={() => onSelect({ entityId: turn.id, source: turn.source })} />
    {turn.inferences.length === 0 && <div className="trace-empty">No completed inference window yet.</div>}
    {turn.inferences.map((inference) => <InferenceRow key={inference.id} inference={inference} selection={selection} onSelect={onSelect} />)}
  </section>;
}

export function TraceTree({ session, selection, onSelect }: TraceTreeProps) {
  if (session.turns.length === 0) return <div className="trace-empty">This session has no Codex turn boundaries yet.</div>;
  return <div className="trace-tree">{session.turns.map((turn) => <TurnRow key={turn.id} turn={turn} selection={selection} onSelect={onSelect} />)}</div>;
}
