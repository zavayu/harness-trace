import type { AttentionSummary, DiagnosticFinding, DiagnosticSeverity } from "../../shared/diagnostics.js";

const SEVERITY_WEIGHT: Record<DiagnosticSeverity, number> = { information: 1, warning: 4, critical: 9 };
const CONFIDENCE_WEIGHT = { low: .4, medium: .75, high: 1 } as const;
const SEVERITY_ORDER: Record<DiagnosticSeverity, number> = { critical: 3, warning: 2, information: 1 };
const CONFIDENCE_ORDER = { high: 3, medium: 2, low: 1 } as const;

export function sortFindings(findings: readonly DiagnosticFinding[]): DiagnosticFinding[] {
  return [...findings].sort((left, right) =>
    SEVERITY_ORDER[right.severity] - SEVERITY_ORDER[left.severity]
    || CONFIDENCE_ORDER[right.confidence] - CONFIDENCE_ORDER[left.confidence]
    || (right.observed.value - right.threshold.value) - (left.observed.value - left.threshold.value)
    || left.id.localeCompare(right.id));
}

export function scoreFindings(findings: readonly DiagnosticFinding[]): AttentionSummary {
  const strongestByDetector = new Map<string, DiagnosticFinding>();
  for (const finding of sortFindings(findings)) {
    if (!strongestByDetector.has(finding.detectorId)) strongestByDetector.set(finding.detectorId, finding);
  }
  const selected = [...strongestByDetector.values()];
  const score = Math.ceil(Math.min(20, selected.reduce((total, finding) => total + SEVERITY_WEIGHT[finding.severity] * CONFIDENCE_WEIGHT[finding.confidence], 0)));
  const highest = sortFindings(findings)[0];
  return {
    score,
    level: score === 0 ? null : score <= 4 ? "watch" : score <= 9 ? "elevated" : score <= 14 ? "high" : "urgent",
    findingCount: findings.length,
    highestSeverity: highest?.severity ?? null,
    leadingFindingTitle: highest?.title ?? null,
  };
}
