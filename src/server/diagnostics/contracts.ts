import type { DetectorCoverage, DiagnosticFinding } from "../../shared/diagnostics.js";
import type { TraceSession } from "../../shared/trace.js";

export interface DetectorResult {
  coverage: DetectorCoverage;
  findings: DiagnosticFinding[];
}

export interface Detector {
  id: string;
  version: number;
  run(session: TraceSession): DetectorResult;
}
