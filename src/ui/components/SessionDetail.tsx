import { useEffect, useMemo, useRef, useState } from "react";

import type { SessionDetail as SessionDetailData } from "../../shared/trace";

import { RawInspector } from "./RawInspector";
import { Diagnostics } from "./Diagnostics";
import { FindingsPanel } from "./FindingsPanel";
import { Transcript } from "./Transcript";
import type { EvidenceFocus } from "./Transcript";
import type { SourceSelection } from "./TraceTree";

function duration(value: number | null): string {
  if (value === null) return "Unavailable";
  return value < 60_000 ? `${(value / 1_000).toFixed(1)}s` : `${Math.floor(value / 60_000)}m ${Math.floor((value % 60_000) / 1_000)}s`;
}

function compact(value: number | null): string {
  if (value === null) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="dashboard-metric"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

function ContextChart({ session, focusInferenceId }: { session: SessionDetailData; focusInferenceId: string | null }) {
  const [mode, setMode] = useState<"tokens" | "percent">("tokens");
  const [activeBar, setActiveBar] = useState<{ index: number; value: number; percent: number; x: number } | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const values = session.contextSeries;
  const maximum = Math.max(...values.map((point) => point.tokens), 1);
  const scale = session.metrics.contextWindowTokens ?? maximum;
  const peak = session.metrics.peakContextTokens ?? 0;
  useEffect(() => {
    if (!focusInferenceId) return;
    const target = plotRef.current?.querySelector<HTMLElement>(`[data-entity-id="${focusInferenceId}"]`);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusInferenceId]);
  return <section className="chart-card context-chart">
    <header><span>CONTEXT WINDOW OVER TIME</span><div className="chart-actions"><small>{session.metrics.inferenceCount} inferences</small><button className="chart-toggle" onClick={() => setMode((current) => current === "tokens" ? "percent" : "tokens")}>{mode === "tokens" ? "Show %" : "Show tokens"}</button></div></header>
    <div className="context-plot" ref={plotRef}>
      <div className="context-axis"><span>{mode === "tokens" ? compact(scale) : "100%"}</span><span>{mode === "tokens" ? compact(Math.round(scale / 2)) : "50%"}</span><span>0</span></div>
      <div className="bar-chart" onMouseLeave={() => setActiveBar(null)}>{values.length === 0 ? <div className="chart-empty">No completed inference windows.</div> : values.map((point, index) => {
        const value = point.tokens;
        const percent = value / scale * 100;
        const height = Math.max(5, Math.min(percent, 100));
        const exact = mode === "tokens" ? `${compact(value)} tokens` : `${percent.toFixed(1)}% of ${compact(scale)} token window`;
        const activate = (target: HTMLButtonElement) => {
          const plot = plotRef.current?.getBoundingClientRect();
          const bar = target.getBoundingClientRect();
          const center = plot ? bar.left - plot.left + bar.width / 2 : 0;
          // The tooltip is centered on the bar unless that would put it outside the chart.
          const x = plot ? Math.min(Math.max(center, 88), plot.width - 88) : center;
          setActiveBar({ index, value, percent, x });
        };
        return <button data-entity-id={point.inferenceId} className={`context-bar ${value > scale ? "is-over-window" : ""} ${focusInferenceId === point.inferenceId ? "is-evidence-focus" : ""}`} key={point.inferenceId} aria-label={`Inference ${index + 1}: ${exact}`} onMouseEnter={(event) => activate(event.currentTarget)} onFocus={(event) => activate(event.currentTarget)} onBlur={() => setActiveBar(null)} style={{ height: `${height}%` }} />;
      })}</div>{activeBar && <div className="context-tooltip" role="status" style={{ left: `${activeBar.x}px` }}><strong>Inference {activeBar.index + 1}</strong><span>{compact(activeBar.value)} tokens</span><small>{activeBar.percent.toFixed(1)}% of window</small></div>}
    </div>
    <footer className="chart-footnote"><span>Peak {compact(peak)} / {compact(scale)} tokens</span>{peak > scale && <strong>Peak exceeds recorded window</strong>}</footer>
  </section>;
}

function ToolChart({ session }: { session: SessionDetailData }) {
  const tools = useMemo(() => session.toolUsage.slice(0, 6), [session.toolUsage]);
  const maximum = Math.max(...tools.map(({ count }) => count), 1);
  return <section className="chart-card tool-chart"><header><span>TOOL CALLS</span><small>{session.metrics.toolCount} total</small></header><div className="tool-bars">{tools.length === 0 ? <div className="chart-empty">No tool calls recorded.</div> : tools.map(({ name, count }) => <div className="tool-bar" key={name}><span title={name}>{name}</span><i><b style={{ width: `${count / maximum * 100}%` }} /></i><em>{count}</em></div>)}</div></section>;
}

export function SessionDetail({ session, refreshing = false }: { session: SessionDetailData; refreshing?: boolean }) {
  const [selection, setSelection] = useState<SourceSelection | null>(null);
  const [focus, setFocus] = useState<EvidenceFocus | null>(null);
  const [activeView, setActiveView] = useState<"transcript" | "diagnostics">("transcript");
  const { tokens } = session.metrics;
  const cacheRate = session.metrics.cacheHitRate === null ? "—" : `${(session.metrics.cacheHitRate * 100).toFixed(1)}%`;
  const contextNote = session.metrics.contextWindowTokens === null ? "recovered peak" : `${((session.metrics.peakContextTokens ?? 0) / session.metrics.contextWindowTokens * 100).toFixed(1)}% of window`;
  return <main className="session-workbench">
    <header className="workbench-header">
      <div><div className="eyebrow">SESSION OVERVIEW · {session.state.toUpperCase()}</div><h1>{session.title}</h1><div className="detail-path" title={session.sourcePath}>{session.cwd ?? "Unknown workspace"} · {session.sourcePath}</div></div>
      <div className="header-facts"><span>{session.turnCount} turns</span><span>{session.metrics.toolCount} tool calls</span><span>{duration(session.metrics.durationMs)}</span>{refreshing && <span className="refresh-indicator">Refreshing session…</span>}</div>
    </header>
    <section className="dashboard-metrics" aria-label="Session metrics">
      <Metric label="TOTAL INPUT" value={compact(tokens.input + tokens.cachedInput)} note={`${compact(tokens.cachedInput)} cached`} />
      <Metric label="TOTAL OUTPUT" value={compact(tokens.output)} note={`${session.metrics.inferenceCount} inferences`} />
      <Metric label="PEAK CONTEXT" value={compact(session.metrics.peakContextTokens)} note={contextNote} />
      <Metric label="CACHE HIT RATE" value={cacheRate} note="of recorded input" />
      <Metric label="TOOL CALLS" value={String(session.metrics.toolCount)} note={`${session.warnings.length} parse warnings`} />
      <Metric label="DURATION" value={duration(session.metrics.durationMs)} note={session.state} />
    </section>
    <FindingsPanel report={session.diagnostics} />
    <section className="chart-grid"><ContextChart session={session} focusInferenceId={focus?.inferenceId ?? null} /><ToolChart session={session} /></section>
    <section className="transcript-panel"><header className="transcript-heading"><div><span className="eyebrow">SESSION INVESTIGATION</span><h2>{activeView === "transcript" ? "What happened" : "Diagnostics"}</h2></div><p>{activeView === "transcript" ? "Search, filter, and page through the session. Expand any row for complete recorded content." : "Search, sort, and page through deterministic findings. Expand one to inspect its evidence and remediation."}</p></header><div className="investigation-tabs" role="tablist" aria-label="Session investigation views"><button role="tab" aria-selected={activeView === "transcript"} className={activeView === "transcript" ? "is-active" : ""} onClick={() => setActiveView("transcript")}>Transcript</button><button role="tab" aria-selected={activeView === "diagnostics"} className={activeView === "diagnostics" ? "is-active" : ""} onClick={() => setActiveView("diagnostics")}>Diagnostics <span>{session.diagnostics.attention.findingCount.toLocaleString()}</span></button></div>{activeView === "transcript" ? <Transcript sessionId={session.id} sessionVersion={session.sessionVersion} onInspect={setSelection} focus={focus} /> : <Diagnostics sessionId={session.id} reportVersion={session.diagnostics.reportVersion} onFocusEvidence={(evidence) => { setFocus({ turnId: evidence.turnId, entityId: evidence.toolSpanId ?? evidence.inferenceId ?? evidence.id, inferenceId: evidence.kind === "inference" ? evidence.inferenceId : null }); setSelection({ entityId: evidence.id, source: evidence.source }); setActiveView("transcript"); }} />}</section>
    <RawInspector sessionId={session.id} selection={selection} onClose={() => setSelection(null)} />
  </main>;
}
