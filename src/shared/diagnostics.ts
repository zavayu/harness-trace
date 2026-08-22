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
