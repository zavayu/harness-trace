import { emptyDiagnosticReport } from "../../shared/diagnostics.js";
import type { DetectorCoverage, DiagnosticFinding, DiagnosticReport } from "../../shared/diagnostics.js";
import type { TraceSession } from "../../shared/trace.js";
import type { Detector } from "./contracts.js";
import { repeatedFailureDetector } from "./detectors/repeated-failure.js";
import { slowOperationDetector } from "./detectors/slow-operation.js";
import { largeOutputDetector } from "./detectors/large-output.js";
import { contextPressureDetector } from "./detectors/context-pressure.js";
import { repeatedWaitDetector } from "./detectors/repeated-wait.js";
import { unchangedReadDetector } from "./detectors/unchanged-read.js";
import { scoreFindings, sortFindings } from "./score.js";

export const INITIAL_DETECTORS: readonly Detector[] = [repeatedFailureDetector, slowOperationDetector, largeOutputDetector, contextPressureDetector, repeatedWaitDetector, unchangedReadDetector];

export function detectorManifest(detectors: readonly Detector[] = INITIAL_DETECTORS): string {
  return detectors.map(({ id, version }) => `${id}@${version}`).join(",");
}

export function runDiagnostics(session: TraceSession, detectors: readonly Detector[] = INITIAL_DETECTORS): DiagnosticReport {
  const empty = emptyDiagnosticReport(session.id);
  const findings: DiagnosticFinding[] = [];
  const coverage: DetectorCoverage[] = [];
  for (const detector of detectors) {
    try {
      const result = detector.run(session);
      coverage.push(result.coverage);
      findings.push(...result.findings);
    } catch (error) {
      const message = error instanceof Error && error.message.trim() ? error.message.replace(/\s+/g, " ").slice(0, 160) : "Detector execution failed.";
      coverage.push({ detectorId: detector.id, detectorVersion: detector.version, status: "unavailable", explanation: message });
    }
  }
  const sorted = sortFindings(findings);
  return { ...empty, reportVersion: detectorManifest(detectors) || "none", coverage, findings: sorted, attention: scoreFindings(sorted) };
}
