import type { TranscriptEntry, TraceSession } from "../../shared/trace";

import type { SourceSelection } from "./TraceTree";

interface TranscriptProps {
  session: TraceSession;
  onInspect: (selection: SourceSelection) => void;
}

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

function TranscriptRow({ entry, index, onInspect }: { entry: TranscriptEntry; index: number; onInspect: TranscriptProps["onInspect"] }) {
  return <details className={`transcript-entry is-${entry.kind}`}>
    <summary>
      <span className="transcript-index">{String(index + 1).padStart(2, "0")}</span>
      <span className="transcript-kind" title={entry.kind === "model" ? entry.model ?? "Model unavailable in source trace" : undefined}><RoleIcon kind={entry.kind} />{roleLabel(entry)}</span>
      <span className="transcript-main"><strong>{entry.label}</strong><span>{entry.preview}</span></span>
      <span className="transcript-meta">{detail(entry)}</span>
    </summary>
    <div className="transcript-expanded">
      {entry.tool ? <>
        <section><span>INPUT</span><pre>{entry.tool.input}</pre></section>
        <section><span>OUTPUT</span><pre>{entry.tool.output ?? "No structurally paired tool result was recorded."}</pre></section>
      </> : <section><span>FULL MESSAGE</span><pre>{entry.content ?? "This Codex record did not include readable message content."}</pre></section>}
      <button className="evidence-link" onClick={() => onInspect({ entityId: entry.id, source: entry.source })}>View raw source rows {entry.source.startRow}–{entry.source.endRow}</button>
    </div>
  </details>;
}

export function Transcript({ session, onInspect }: TranscriptProps) {
  if (session.transcript.length === 0) return <div className="transcript-empty">No readable conversation entries were recorded for this session yet.</div>;
  return <div className="transcript-list">{session.transcript.map((entry, index) => <TranscriptRow entry={entry} index={index} key={entry.id} onInspect={onInspect} />)}</div>;
}
