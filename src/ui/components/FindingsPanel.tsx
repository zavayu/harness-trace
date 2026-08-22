import type { DiagnosticEvidence, DiagnosticReport } from "../../shared/diagnostics";

interface FindingsPanelProps {
  report: DiagnosticReport;
  onFocusEvidence: (evidence: DiagnosticEvidence) => void;
}

function measured(value: number, unit: string): string {
  if (unit === "bytes") return `${(value / 1024).toFixed(value >= 10 * 1024 ? 1 : 0)} KB`;
  if (unit === "ms") return value >= 60_000 ? `${(value / 60_000).toFixed(1)} min` : `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)} sec`;
  if (unit === "ratio") return `${(value * 100).toFixed(1)}%`;
  return `${value} ${unit}`;
}

export function FindingsPanel({ report, onFocusEvidence }: FindingsPanelProps) {
  const caveats = report.coverage.filter((item) => item.status !== "supported");
  if (report.findings.length === 0) return <section className="findings-panel">
    <header><div><span className="eyebrow">DIAGNOSTICS</span><h2>{caveats.length === 0 ? "No diagnostic findings" : "No findings from available diagnostics"}</h2></div><span className="findings-score">{report.attention.score === 0 ? "No attention score" : `Score ${report.attention.score}`}</span></header>
    {caveats.length > 0 && <div className="coverage-disclosure">{caveats.map((item) => <p key={item.detectorId}><strong>{item.detectorId}</strong>: {item.explanation ?? item.status}</p>)}</div>}
  </section>;
  return <section className="findings-panel" aria-label="Session diagnostic findings">
    <header><div><span className="eyebrow">DIAGNOSTICS</span><h2>{report.findings.length} finding{report.findings.length === 1 ? "" : "s"}</h2></div><span className={`findings-score is-${report.attention.level ?? "none"}`}>{report.attention.level ?? "attention"} · {report.attention.score}</span></header>
    <div className="finding-list">{report.findings.map((finding) => <details className={`finding is-${finding.severity}`} key={finding.id}>
      <summary><span className={`finding-severity is-${finding.severity}`}>{finding.severity}</span><strong>{finding.title}</strong><span>{measured(finding.observed.value, finding.observed.unit)} / ≥ {measured(finding.threshold.value, finding.threshold.unit)}</span><em>{finding.confidence} confidence</em></summary>
      <div className="finding-expanded"><p>{finding.explanation}</p><p className="finding-remediation"><strong>Next step:</strong> {finding.remediation}</p><div className="finding-meta"><span>{finding.detectorId}@{finding.detectorVersion}</span>{report.coverage.find((item) => item.detectorId === finding.detectorId)?.explanation && <span>{report.coverage.find((item) => item.detectorId === finding.detectorId)?.explanation}</span>}</div>
        <div className="finding-evidence">{finding.evidence.map((item) => <button key={item.id} onClick={() => onFocusEvidence(item)}>View evidence · {item.summary}</button>)}</div>
      </div>
    </details>)}</div>
    {caveats.length > 0 && <div className="coverage-disclosure">{caveats.map((item) => <p key={item.detectorId}><strong>{item.detectorId}</strong>: {item.explanation ?? item.status}</p>)}</div>}
  </section>;
}
