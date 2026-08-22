import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";

import type { SourceRange, TranscriptEntry, TranscriptEntryKind, TranscriptTurn } from "../../shared/trace";
import { useTranscript } from "../hooks/useSessions";

import type { SourceSelection } from "./TraceTree";

interface TranscriptProps {
  sessionId: string;
  sessionVersion: string;
  onInspect: (selection: SourceSelection) => void;
  onFocusConsumed: () => void;
  focus: EvidenceFocus | null;
}

export interface EvidenceFocus {
  turnId: string | null;
  entityId: string;
  inferenceId: string | null;
}

const ENTRY_TYPES: Array<{ kind: TranscriptEntryKind; label: string }> = [
  { kind: "operator", label: "Operator" },
  { kind: "model", label: "Model" },
  { kind: "thinking", label: "Thinking" },
  { kind: "tool", label: "Tool" },
  { kind: "final", label: "Final" },
];

const PAGE_SIZES = [10, 25, 50, 100] as const;

function duration(value: number | null): string {
  if (value === null) return "—";
  return value < 1_000 ? `${value}ms` : `${(value / 1_000).toFixed(value < 10_000 ? 1 : 0)}s`;
}

function time(value: number | null): string {
  return value === null ? "time unavailable" : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(value);
}

function detail(entry: TranscriptEntry): string {
  if (entry.kind === "tool" && entry.tool) return `${entry.tool.status} · ${duration(entry.tool.durationMs)}${entry.tool.outputBytes === null ? "" : ` · ${entry.tool.outputBytes.toLocaleString()} B`}`;
  if (entry.model) return entry.model;
  return time(entry.startMs);
}

function RoleIcon({ kind }: { kind: TranscriptEntry["kind"] }) {
  if (kind === "operator") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.2" /><path d="M5.5 20c.7-4 3-6 6.5-6s5.8 2 6.5 6" /></svg>;
  if (kind === "thinking") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 17.5a4.5 4.5 0 0 1-1.7-8.2A4.7 4.7 0 0 1 15 7.7a4.5 4.5 0 0 1 .8 8.7v1.1H8.2z" /><path d="M9.5 20h5" /></svg>;
  if (kind === "tool") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="m7.5 10 2.5 2-2.5 2M12.5 15h4" /></svg>;
  if (kind === "final") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="m8.5 12 2.3 2.3 4.7-4.8" /></svg>;
  return <svg className="codex-model-icon" viewBox="118.557 119.958 484.139 479.818" aria-hidden="true"><path d="M304.246 294.611V249.028C304.246 245.189 305.687 242.309 309.044 240.392L400.692 187.612C413.167 180.415 428.042 177.058 443.394 177.058C500.971 177.058 537.44 221.682 537.44 269.182C537.44 272.54 537.44 276.379 536.959 280.218L441.954 224.558C436.197 221.201 430.437 221.201 424.68 224.558L304.246 294.611ZM518.245 472.145V363.224C518.245 356.505 515.364 351.707 509.608 348.349L389.174 278.296L428.519 255.743C431.877 253.826 434.757 253.826 438.115 255.743L529.762 308.523C556.154 323.879 573.905 356.505 573.905 388.171C573.905 424.636 552.315 458.225 518.245 472.141V472.145ZM275.937 376.182L236.592 353.152C233.235 351.235 231.794 348.354 231.794 344.515V238.956C231.794 187.617 271.139 148.749 324.4 148.749C344.555 148.749 363.264 155.468 379.102 167.463L284.578 222.164C278.822 225.521 275.942 230.319 275.942 237.039V376.186L275.937 376.182ZM360.626 425.122L304.246 393.455V326.283L360.626 294.616L417.002 326.283V393.455L360.626 425.122ZM396.852 570.989C376.698 570.989 357.989 564.27 342.151 552.276L436.674 497.574C442.431 494.217 445.311 489.419 445.311 482.699V343.552L485.138 366.582C488.495 368.499 489.936 371.379 489.936 375.219V480.778C489.936 532.117 450.109 570.985 396.852 570.985V570.989ZM283.134 463.99L191.486 411.211C165.094 395.854 147.343 363.229 147.343 331.562C147.343 294.616 169.415 261.509 203.48 247.593V356.991C203.48 363.71 206.361 368.508 212.117 371.866L332.074 441.437L292.729 463.99C289.372 465.907 286.491 465.907 283.134 463.99ZM277.859 542.68C223.639 542.68 183.813 501.895 183.813 451.514C183.813 447.675 184.294 443.836 184.771 439.997L279.295 494.698C285.051 498.056 290.812 498.056 296.568 494.698L417.002 425.127V470.71C417.002 474.549 415.562 477.429 412.204 479.346L320.557 532.126C308.081 539.323 293.206 542.68 277.854 542.68H277.859ZM396.852 599.776C454.911 599.776 503.37 558.513 514.41 503.812C568.149 489.896 602.696 439.515 602.696 388.176C602.696 354.587 588.303 321.962 562.392 298.45C564.791 288.373 566.231 278.296 566.231 268.224C566.231 199.611 510.571 148.267 446.274 148.267C433.322 148.267 420.846 150.184 408.37 154.505C386.775 133.392 357.026 119.958 324.4 119.958C266.342 119.958 217.883 161.22 206.843 215.921C153.104 229.837 118.557 280.218 118.557 331.557C118.557 365.146 132.95 397.771 158.861 421.283C156.462 431.36 155.022 441.437 155.022 451.51C155.022 520.123 210.682 571.466 274.978 571.466C287.931 571.466 300.407 569.549 312.883 565.228C334.473 586.341 364.222 599.776 396.852 599.776Z" fill="currentColor" /></svg>;
}

function roleLabel(entry: TranscriptEntry): string {
  return entry.kind === "model" ? entry.model ?? "MODEL UNKNOWN" : entry.kind === "tool" ? "TOOL" : entry.kind.toUpperCase();
}

function MarkdownMessage({ content, entityId, source, onInspect }: { content: string; entityId: string; source: SourceRange; onInspect: TranscriptProps["onInspect"] }) {
  const [view, setView] = useState<"rendered" | "source">("rendered");
  return <div className="turn-message-expanded">
    <button type="button" className="message-view-toggle" aria-label={`Switch to ${view === "rendered" ? "source" : "preview"} view`} aria-pressed={view === "source"} onClick={() => setView((current) => current === "rendered" ? "source" : "rendered")}>
      <span aria-hidden="true">{view === "rendered" ? "</>" : "¶"}</span>{view === "rendered" ? "Source" : "Preview"}
    </button>
    {view === "rendered" ? <div className="markdown-message"><Markdown>{content}</Markdown></div> : <pre className="markdown-source">{content}</pre>}
    <button className="evidence-link" onClick={() => onInspect({ entityId, source })}>View raw source rows {source.startRow}–{source.endRow}</button>
  </div>;
}

function TranscriptRow({ entry, turnId, onInspect }: { entry: TranscriptEntry; turnId: string; onInspect: TranscriptProps["onInspect"] }) {
  return <details className={`transcript-entry is-${entry.kind}`} data-entity-id={entry.id} data-turn-id={turnId}>
    <summary>
      <span className="transcript-index">{String(entry.source.startRow + 1).padStart(2, "0")}</span>
      <span className="transcript-kind" title={entry.kind === "model" ? entry.model ?? "Model unavailable in source trace" : undefined}><RoleIcon kind={entry.kind} />{roleLabel(entry)}</span>
      <span className="transcript-main"><strong>{entry.label}</strong><span>{entry.preview}</span></span>
      <span className="transcript-meta">{detail(entry)}</span>
    </summary>
    <div className="transcript-expanded">
      {entry.tool ? <>
        <section><span>INPUT</span><pre>{entry.tool.input}</pre></section>
        <section><span>OUTPUT</span><pre>{entry.tool.output ?? "No structurally paired tool result was recorded."}</pre></section>
        <button className="evidence-link" onClick={() => onInspect({ entityId: entry.id, source: entry.source })}>View raw source rows {entry.source.startRow}–{entry.source.endRow}</button>
      </> : entry.kind === "model" || entry.kind === "final" ? <MarkdownMessage content={entry.content ?? entry.preview ?? "This Codex record did not include readable message content."} entityId={entry.id} source={entry.source} onInspect={onInspect} /> : <>
        <section><span>FULL MESSAGE</span><pre>{entry.content ?? "This Codex record did not include readable message content."}</pre></section>
        <button className="evidence-link" onClick={() => onInspect({ entityId: entry.id, source: entry.source })}>View raw source rows {entry.source.startRow}–{entry.source.endRow}</button>
      </>}
    </div>
  </details>;
}

function compactTokens(value: number): string {
  return value >= 1_000 ? `${(value / 1_000).toFixed(1)}K` : String(value);
}

function TurnGroupRow({ group, onInspect }: { group: TranscriptTurn; onInspect: TranscriptProps["onInspect"] }) {
  const workEntries = group.entries.filter((entry) => entry.kind !== "operator" && entry.id !== group.final?.id);
  const promptText = group.operator?.content ?? (group.prompt || "No operator prompt was recorded for this turn.");
  const finalText = group.final?.content ?? group.final?.preview ?? "No final Codex response was recorded for this turn.";
  return <section className="transcript-turn" data-turn-id={group.id}>
    {group.operator && <details className="turn-message turn-user" data-entity-id={group.operator.id}>
      <summary><span className="turn-phase-icon"><RoleIcon kind="operator" /></span><span className="turn-phase-label">USER</span><em>{group.operator.preview ?? promptText}</em></summary>
      <MarkdownMessage content={promptText} entityId={group.operator.id} source={group.operator.source} onInspect={onInspect} />
    </details>}
    {workEntries.length > 0 && <details className="turn-work">
      <summary><span className="turn-phase-icon"><RoleIcon kind="thinking" /></span><span className="turn-phase-label">INNER WORK</span><span className="turn-work-metrics">{group.model && `${group.model} · `}{workEntries.length} events · {compactTokens(group.tokens.input + group.tokens.cachedInput)} in · {compactTokens(group.tokens.output)} out · {group.toolCount} tools{group.errorCount > 0 ? ` · ${group.errorCount} failed` : ""}{group.durationMs === null ? "" : ` · ${duration(group.durationMs)}`}</span></summary>
      <div className="turn-entry-list">{workEntries.map((entry) => <TranscriptRow entry={entry} turnId={group.id} key={entry.id} onInspect={onInspect} />)}</div>
    </details>}
    {group.final && <details className="turn-final" data-entity-id={group.final.id}>
      <summary><span className="turn-phase-icon"><RoleIcon kind="model" /></span><span className="turn-phase-label">CODEX</span><em>{group.final.preview ?? finalText}</em></summary>
      <MarkdownMessage content={finalText} entityId={group.final.id} source={group.final.source} onInspect={onInspect} />
    </details>}
  </section>;
}

export function Transcript({ sessionId, sessionVersion, onInspect, onFocusConsumed, focus }: TranscriptProps) {
  const transcript = useTranscript(sessionId, sessionVersion);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [pageInput, setPageInput] = useState("1");
  const pageCount = transcript.data?.pageCount ?? 1;
  const activePage = transcript.data?.page ?? transcript.page;

  useEffect(() => {
    setPageInput(String(activePage));
  }, [activePage]);

  useEffect(() => {
    if (!focus) return;
    transcript.focusTurn(focus.turnId);
  }, [focus?.entityId, focus?.turnId]);

  useEffect(() => {
    if (!focus || !transcript.data) return;
    const root = transcriptRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(`[data-entity-id="${focus.entityId}"]`) ?? root.querySelector<HTMLElement>(`[data-turn-id="${focus.turnId ?? ""}"]`);
    if (!target) {
      onFocusConsumed();
      return;
    }
    const work = target.closest<HTMLElement>(".turn-work");
    if (work instanceof HTMLDetailsElement) work.open = true;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.classList.add("is-evidence-focus");
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = window.setTimeout(() => {
      target.classList.remove("is-evidence-focus");
      onFocusConsumed();
    }, 1_800);
    return () => window.clearTimeout(timer);
  }, [focus, onFocusConsumed, transcript.data]);

  const goToPage = () => {
    const requested = Number.parseInt(pageInput, 10);
    const next = Number.isFinite(requested) ? Math.min(pageCount, Math.max(1, requested)) : activePage;
    transcript.setPage(next);
    setPageInput(String(next));
  };

  return <>
    <div className="transcript-controls">
      <label className="transcript-search"><span aria-hidden="true">⌕</span><input value={transcript.query} onChange={(event) => transcript.setQuery(event.target.value)} placeholder="Search messages and tool I/O" aria-label="Search transcript" /></label>
      <div className="transcript-filters" aria-label="Filter transcript entries">
        {ENTRY_TYPES.map(({ kind, label }) => <button className={transcript.kinds.has(kind) ? "is-active" : ""} aria-pressed={transcript.kinds.has(kind)} key={kind} onClick={() => transcript.toggleKind(kind)}>{label}</button>)}
        <button className={transcript.failedToolsOnly ? "is-active is-error-filter" : "is-error-filter"} aria-pressed={transcript.failedToolsOnly} onClick={transcript.toggleFailedTools}>Failed tools</button>
      </div>
    </div>
    <div className="transcript-results"><span>{transcript.data ? `${transcript.data.totalTurns.toLocaleString()} matching turns · ${transcript.data.totalEntries.toLocaleString()} matching entries` : "Loading transcript…"}</span><label>Turns <select value={transcript.pageSize} onChange={(event) => transcript.setPageSize(Number(event.target.value))}>{PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}</select></label></div>
    {transcript.error && <div className="transcript-empty" role="alert">{transcript.error}</div>}
    {transcript.data && transcript.data.turns.length > 0 ? <div className="transcript-list" ref={transcriptRef}>{transcript.data.turns.map((group) => <TurnGroupRow group={group} key={group.id} onInspect={onInspect} />)}</div> : !transcript.loading && !transcript.error && <div className="transcript-empty">No transcript turns match the current search and filters.</div>}
    <nav className="transcript-pagination" aria-label="Transcript pages"><button disabled={activePage === 1} onClick={() => transcript.setPage(Math.max(1, activePage - 1))}>Previous</button><label>Page <input type="number" min="1" max={pageCount} value={pageInput} onChange={(event) => setPageInput(event.target.value)} onBlur={goToPage} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); goToPage(); } }} aria-label="Go to transcript page" /> of {pageCount}</label><button disabled={activePage === pageCount} onClick={() => transcript.setPage(Math.min(pageCount, activePage + 1))}>Next</button></nav>
  </>;
}
