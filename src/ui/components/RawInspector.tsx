import type { TraceSession } from "../../shared/trace";

import type { SourceSelection } from "./TraceTree";

interface RawInspectorProps {
  session: TraceSession;
  selection: SourceSelection | null;
  onClose: () => void;
}

export function RawInspector({ session, selection, onClose }: RawInspectorProps) {
  if (!selection) return null;
  const records = session.rawRecords.filter((record) => record.startRow >= selection.source.startRow && record.endRow <= selection.source.endRow);
  const warnings = session.warnings.filter((warning) => warning.row >= selection.source.startRow && warning.row <= selection.source.endRow);

  return <aside className="raw-inspector" aria-label="Raw source evidence">
    <div className="inspector-heading"><div><span className="eyebrow">RAW EVIDENCE</span><strong>Rows {selection.source.startRow}–{selection.source.endRow}</strong></div><button className="icon-button" onClick={onClose} aria-label="Close raw inspector">×</button></div>
    <p className="inspector-copy">Read-only source rows preserved from the local Codex JSONL file.</p>
    <div className="raw-records">
      {records.map((record) => <article className="raw-record" key={record.id}>
        <div className="raw-record-meta"><span>ROW {record.startRow}</span><span>{record.timestamp ?? "no timestamp"}</span><span>{record.type}</span><span>{record.supportStatus}</span></div>
        <pre>{JSON.stringify(record.payload, null, 2)}</pre>
      </article>)}
      {warnings.map((warning) => <div className="raw-warning" key={`${warning.row}-${warning.code}`}>Row {warning.row}: {warning.message}</div>)}
      {records.length === 0 && warnings.length === 0 && <div className="trace-empty">No readable records in this source range.</div>}
    </div>
  </aside>;
}
