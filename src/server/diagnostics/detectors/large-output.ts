import type { DiagnosticEvidence, DiagnosticFinding, DetectorCoverage } from "../../../shared/diagnostics.js";
import type { ToolSpan, TraceSession } from "../../../shared/trace.js";
import type { Detector, DetectorResult } from "../contracts.js";

const WARNING_BYTES = 10 * 1024;
const CRITICAL_BYTES = 50 * 1024;
const DETECTOR_ID = "large-tool-output";
const DETECTOR_VERSION = 1;

function evidence(sessionId: string, turnId: string, inferenceId: string, inferenceOrdinal: number, tool: ToolSpan): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${tool.id}`, kind: "tool", summary: `${tool.name} returned ${tool.outputBytes} bytes.`, sessionId, turnId, inferenceId, toolSpanId: tool.id, inferenceOrdinal, source: tool.source,
    measurements: { outputBytes: tool.outputBytes, status: tool.status },
  };
}

export const largeOutputDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session): DetectorResult {
    const tools = session.turns.flatMap((turn) => turn.inferences.flatMap((inference) => inference.tools.map((tool) => ({ turn, inference, tool }))));
    const measured = tools.filter(({ tool }) => tool.outputBytes !== null);
    const coverage: DetectorCoverage = measured.length === 0
      ? { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "unavailable", explanation: "No tool spans recorded an output size." }
      : measured.length < tools.length
        ? { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "limited", explanation: `${tools.length - measured.length} tool span${tools.length - measured.length === 1 ? "" : "s"} lacked an output size.` }
        : { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "supported", explanation: null };
    const findings: DiagnosticFinding[] = measured
      .filter(({ tool }) => tool.outputBytes! >= WARNING_BYTES)
      .map(({ turn, inference, tool }) => {
        const severity = tool.outputBytes! >= CRITICAL_BYTES ? "critical" : "warning";
        const threshold = severity === "critical" ? CRITICAL_BYTES : WARNING_BYTES;
        return {
          id: `${DETECTOR_ID}:${tool.id}`, detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, severity, confidence: "high",
          title: "Large tool output", explanation: `${tool.name} recorded ${tool.outputBytes} output bytes, which may increase context pressure.`,
          observed: { value: tool.outputBytes!, unit: "bytes" }, threshold: { operator: ">=", value: threshold, unit: "bytes" },
          remediation: "Inspect the linked output and consider narrowing the command or request when its scope is broader than needed.", evidence: [evidence(session.id, turn.id, inference.id, inference.ordinal, tool)],
        };
      });
    return { coverage, findings };
  },
};
