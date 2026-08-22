import type { SourceRange } from "./trace.js";

export type DiagnosticSeverity = "information" | "warning" | "critical";
export type DiagnosticConfidence = "low" | "medium" | "high";
export type DiagnosticCoverageStatus = "supported" | "limited" | "unavailable";
export type AttentionLevel = "watch" | "elevated" | "high" | "urgent";

export interface AttentionSummary {
  score: number;
  level: AttentionLevel | null;
  findingCount: number;
  highestSeverity: DiagnosticSeverity | null;
  leadingFindingTitle: string | null;
}

export interface DiagnosticEvidence {
  id: string;
  kind: "turn" | "inference" | "tool" | "raw";
  summary: string;
  sessionId: string;
  turnId: string | null;
  inferenceId: string | null;
  toolSpanId: string | null;
  inferenceOrdinal: number | null;
  source: SourceRange;
  measurements: Record<string, number | string | boolean | null>;
}

export interface DiagnosticFinding {
  id: string;
  detectorId: string;
  detectorVersion: number;
  severity: DiagnosticSeverity;
  confidence: DiagnosticConfidence;
  title: string;
  explanation: string;
  observed: { value: number; unit: string };
  threshold: { operator: ">="; value: number; unit: string };
  remediation: string;
  evidence: DiagnosticEvidence[];
}

export interface DetectorCoverage {
  detectorId: string;
  detectorVersion: number;
  status: DiagnosticCoverageStatus;
  explanation: string | null;
}

export interface DiagnosticReport {
  sessionId: string;
  reportVersion: string;
  coverage: DetectorCoverage[];
  findings: DiagnosticFinding[];
  attention: AttentionSummary;
}

export interface DiagnosticSummaryReport {
  sessionId: string;
  reportVersion: string;
  coverage: DetectorCoverage[];
  attention: AttentionSummary;
  findingCounts: Record<DiagnosticSeverity, number>;
}

export type DiagnosticSort = "priority" | "severity" | "detector";

export interface DiagnosticQuery {
  query: string;
  severities: DiagnosticSeverity[];
  page: number;
  pageSize: 10 | 25 | 50 | 100;
  sort: DiagnosticSort;
}

export interface DiagnosticPageResponse {
  sessionId: string;
  reportVersion: string;
  page: number;
  pageSize: DiagnosticQuery["pageSize"];
  pageCount: number;
  totalFindings: number;
  findings: DiagnosticFinding[];
}

export function summarizeDiagnosticReport(report: DiagnosticReport): DiagnosticSummaryReport {
  const findingCounts: Record<DiagnosticSeverity, number> = { information: 0, warning: 0, critical: 0 };
  for (const finding of report.findings) findingCounts[finding.severity] += 1;
  return { sessionId: report.sessionId, reportVersion: report.reportVersion, coverage: report.coverage, attention: report.attention, findingCounts };
}

export function emptyDiagnosticReport(sessionId: string): DiagnosticReport {
  return {
    sessionId,
    reportVersion: "none",
    coverage: [],
    findings: [],
    attention: {
      score: 0,
      level: null,
      findingCount: 0,
      highestSeverity: null,
      leadingFindingTitle: null,
    },
  };
}
