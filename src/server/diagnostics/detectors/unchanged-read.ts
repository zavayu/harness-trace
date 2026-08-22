import type { DiagnosticEvidence, DiagnosticFinding } from "../../../shared/diagnostics.js";
import type { ToolSpan, TraceSession } from "../../../shared/trace.js";
import type { Detector, DetectorResult } from "../contracts.js";
import { canonicalizeTarget, classifyTool, fingerprint } from "../helpers.js";

const WARNING_COUNT = 3;
const CRITICAL_COUNT = 5;
const DETECTOR_ID = "repeated-unchanged-read";
const DETECTOR_VERSION = 1;

interface LocatedTool { tool: ToolSpan; target: string; output: string; turnId: string; inferenceId: string; inferenceOrdinal: number }

function evidence(sessionId: string, item: LocatedTool): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${item.tool.id}`, kind: "tool", summary: `${item.tool.name} read the same target with the same recorded output.`, sessionId,
    turnId: item.turnId, inferenceId: item.inferenceId, toolSpanId: item.tool.id, inferenceOrdinal: item.inferenceOrdinal, source: item.tool.source,
    measurements: { targetFingerprint: fingerprint(item.target), outputFingerprint: fingerprint(item.output) },
  };
}

function finding(session: TraceSession, group: LocatedTool[]): DiagnosticFinding {
  const count = group.length;
  const severity = count >= CRITICAL_COUNT ? "critical" : "warning";
  return {
    id: `${DETECTOR_ID}:${group.map((item) => item.tool.id).join(",")}`, detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, severity, confidence: "high",
    title: "Repeated unchanged read", explanation: `${group[0]!.tool.name} returned the same recorded output for the same target ${count} consecutive times.`,
    observed: { value: count, unit: "consecutive reads" }, threshold: { operator: ">=", value: severity === "critical" ? CRITICAL_COUNT : WARNING_COUNT, unit: "consecutive reads" },
    remediation: "Inspect the linked reads and confirm whether an intervening state change is needed before reading again.", evidence: group.map((item) => evidence(session.id, item)),
  };
}

export const unchangedReadDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session): DetectorResult {
    const findings: DiagnosticFinding[] = [];
    for (const turn of session.turns) {
      let group: LocatedTool[] = [];
      const flush = () => {
        if (group.length >= WARNING_COUNT) findings.push(finding(session, group));
        group = [];
      };
      for (const inference of turn.inferences) {
        for (const tool of inference.tools) {
          if (classifyTool(tool) !== "read") {
            flush();
            continue;
          }
          const target = canonicalizeTarget(tool);
          if (target === null || tool.output === null) {
            flush();
            continue;
          }
          const item = { tool, target, output: tool.output, turnId: turn.id, inferenceId: inference.id, inferenceOrdinal: inference.ordinal };
          if (group.length > 0 && (group[0]!.target !== target || group[0]!.output !== tool.output)) flush();
          group.push(item);
        }
      }
      flush();
    }
    return { coverage: { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "supported", explanation: null }, findings };
  },
};
