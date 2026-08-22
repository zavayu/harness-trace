import { useEffect, useState } from "react";

import type { ParseWarning, RawRecord } from "../../shared/trace";

import type { SourceSelection } from "./TraceTree";

interface RawInspectorProps {
  sessionId: string;
  selection: SourceSelection | null;
  onClose: () => void;
}

export function RawInspector({ sessionId, selection, onClose }: RawInspectorProps) {
  const [records, setRecords] = useState<RawRecord[]>([]);
  const [warnings, setWarnings] = useState<ParseWarning[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const query = new URLSearchParams({ id: sessionId, sourcePath: selection.source.sourcePath, startRow: String(selection.source.startRow), endRow: String(selection.source.endRow) });
        const response = await fetch(`/api/evidence?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Evidence could not be loaded.");
        const data = await response.json() as { records: RawRecord[]; warnings: ParseWarning[] };
        setRecords(data.records);
        setWarnings(data.warnings);
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Evidence could not be loaded.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [selection, sessionId]);

  if (!selection) return null;

  return <aside className="raw-inspector" aria-label="Raw source evidence">
    <div className="inspector-heading"><div><span className="eyebrow">RAW EVIDENCE</span><strong>Rows {selection.source.startRow}–{selection.source.endRow}</strong></div><button className="icon-button" onClick={onClose} aria-label="Close raw inspector">×</button></div>
    <p className="inspector-copy">Read-only source rows preserved from the local Codex JSONL file.</p>
    <div className="raw-records">
      {loading && <div className="trace-empty">Loading source evidence…</div>}
      {error && <div className="trace-empty">{error}</div>}
      {records.map((record) => <article className="raw-record" key={record.id}>
        <div className="raw-record-meta"><span>ROW {record.startRow}</span><span>{record.timestamp ?? "no timestamp"}</span><span>{record.type}</span><span>{record.supportStatus}</span></div>
        <pre>{JSON.stringify(record.payload, null, 2)}</pre>
      </article>)}
      {warnings.map((warning) => <div className="raw-warning" key={`${warning.row}-${warning.code}`}>Row {warning.row}: {warning.message}</div>)}
      {!loading && !error && records.length === 0 && warnings.length === 0 && <div className="trace-empty">No readable records in this source range.</div>}
    </div>
  </aside>;
}
