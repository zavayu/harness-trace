import type { DiagnosticSummaryReport } from "../../shared/diagnostics";

interface FindingsPanelProps {
  report: DiagnosticSummaryReport;
}

export function FindingsPanel({ report }: FindingsPanelProps) {
  const caveats = report.coverage.filter((item) => item.status !== "supported");
  if (report.attention.findingCount === 0) return <section className="findings-panel findings-summary">
    <header><div><span className="eyebrow">DIAGNOSTICS</span><h2>{caveats.length === 0 ? "No diagnostic findings" : "No findings from available diagnostics"}</h2></div><span className="findings-score">{report.attention.score === 0 ? "No attention score" : `Score ${report.attention.score}`}</span></header>
    {caveats.length > 0 && <div className="coverage-disclosure">{caveats.map((item) => <p key={item.detectorId}><strong>{item.detectorId}</strong>: {item.explanation ?? item.status}</p>)}</div>}
  </section>;
  return <section className="findings-panel findings-summary" aria-label="Session diagnostic summary">
    <header><div><span className="eyebrow">DIAGNOSTICS</span><h2>{report.attention.findingCount.toLocaleString()} finding{report.attention.findingCount === 1 ? "" : "s"}</h2></div><span className={`findings-score is-${report.attention.level ?? "none"}`}>{report.attention.level ?? "attention"} · {report.attention.score}</span></header>
    <div className="findings-summary-body"><span className="summary-leading">{report.attention.leadingFindingTitle ?? "Recorded findings need review."}</span><div className="summary-severities"><span className="is-critical">{report.findingCounts.critical} critical</span><span className="is-warning">{report.findingCounts.warning} warning</span><span className="is-information">{report.findingCounts.information} info</span></div><p>Open the Diagnostics tab to search, sort, page through, and inspect individual findings.</p></div>
  </section>;
}
