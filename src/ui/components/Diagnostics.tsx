import { useEffect, useState } from "react";

import type { DiagnosticEvidence, DiagnosticFinding, DiagnosticSeverity } from "../../shared/diagnostics";
import { useDiagnostics } from "../hooks/useSessions";

function measured(value: number, unit: string): string {
  if (unit === "bytes") return `${(value / 1024).toFixed(value >= 10 * 1024 ? 1 : 0)} KB`;
  if (unit === "ms") return value >= 60_000 ? `${(value / 60_000).toFixed(1)} min` : `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)} sec`;
  if (unit === "ratio") return `${(value * 100).toFixed(1)}%`;
  return `${value} ${unit}`;
}

const SEVERITIES: DiagnosticSeverity[] = ["critical", "warning", "information"];
const PAGE_SIZES = [10, 25, 50, 100] as const;

function FindingRow({ finding, index, onFocusEvidence }: { finding: DiagnosticFinding; index: number; onFocusEvidence: (evidence: DiagnosticEvidence) => void }) {
  return <details className={`finding is-${finding.severity}`}>
    <summary><span className="finding-index">{index}</span><span className={`finding-severity is-${finding.severity}`}>{finding.severity}</span><strong>{finding.title}</strong><span>{measured(finding.observed.value, finding.observed.unit)} / ≥ {measured(finding.threshold.value, finding.threshold.unit)}</span><em>{finding.confidence} confidence</em></summary>
    <div className="finding-expanded"><p>{finding.explanation}</p><p className="finding-remediation"><strong>Next step:</strong> {finding.remediation}</p><div className="finding-meta"><span>{finding.detectorId}@{finding.detectorVersion}</span></div><div className="finding-evidence">{finding.evidence.map((evidence) => <button key={evidence.id} onClick={() => onFocusEvidence(evidence)}>View evidence · {evidence.summary}</button>)}</div></div>
  </details>;
}

export function Diagnostics({ sessionId, reportVersion, onFocusEvidence }: { sessionId: string; reportVersion: string; onFocusEvidence: (evidence: DiagnosticEvidence) => void }) {
  const diagnostics = useDiagnostics(sessionId, reportVersion);
  const [pageInput, setPageInput] = useState("1");
  const pageCount = diagnostics.data?.pageCount ?? 1;
  const activePage = diagnostics.data?.page ?? diagnostics.page;
  useEffect(() => setPageInput(String(activePage)), [activePage]);
  const goToPage = () => {
    const requested = Number.parseInt(pageInput, 10);
    const next = Number.isFinite(requested) ? Math.min(pageCount, Math.max(1, requested)) : activePage;
    diagnostics.setPage(next);
    setPageInput(String(next));
  };
  return <div className="diagnostics-browser">
    <div className="transcript-controls diagnostics-controls"><label className="transcript-search"><span aria-hidden="true">⌕</span><input value={diagnostics.query} onChange={(event) => diagnostics.setQuery(event.target.value)} placeholder="Search diagnostic findings" aria-label="Search diagnostics" /></label><div className="transcript-filters" aria-label="Filter diagnostic findings">{SEVERITIES.map((severity) => <button key={severity} className={diagnostics.severities.has(severity) ? "is-active" : ""} aria-pressed={diagnostics.severities.has(severity)} onClick={() => diagnostics.toggleSeverity(severity)}>{severity}</button>)}</div></div>
    <div className="diagnostics-results"><span>{diagnostics.data ? `${diagnostics.data.totalFindings.toLocaleString()} matching findings` : "Loading diagnostics…"}</span><label>Sort <select value={diagnostics.sort} onChange={(event) => diagnostics.setSort(event.target.value as typeof diagnostics.sort)}><option value="priority">Priority</option><option value="severity">Severity</option><option value="detector">Detector</option></select></label><label>Rows <select value={diagnostics.pageSize} onChange={(event) => diagnostics.setPageSize(Number(event.target.value))}>{PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}</select></label></div>
    {diagnostics.error && <div className="transcript-empty" role="alert">{diagnostics.error}</div>}
    {diagnostics.data && diagnostics.data.findings.length > 0 ? <div className="finding-list">{diagnostics.data.findings.map((finding, index) => <FindingRow key={finding.id} index={(diagnostics.data!.page - 1) * diagnostics.data!.pageSize + index + 1} finding={finding} onFocusEvidence={onFocusEvidence} />)}</div> : !diagnostics.loading && !diagnostics.error && <div className="transcript-empty">No diagnostic findings match the current search and filters.</div>}
    <nav className="transcript-pagination" aria-label="Diagnostic pages"><button disabled={activePage === 1} onClick={() => diagnostics.setPage(Math.max(1, activePage - 1))}>Previous</button><label>Page <input type="number" min="1" max={pageCount} value={pageInput} onChange={(event) => setPageInput(event.target.value)} onBlur={goToPage} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); goToPage(); } }} aria-label="Go to diagnostic page" /> of {pageCount}</label><button disabled={activePage === pageCount} onClick={() => diagnostics.setPage(Math.min(pageCount, activePage + 1))}>Next</button></nav>
  </div>;
}
