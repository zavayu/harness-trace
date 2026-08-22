import type { DiagnosticEvidence, DiagnosticFinding, DetectorCoverage } from "../../../shared/diagnostics.js";
import type { ToolSpan, TraceSession } from "../../../shared/trace.js";
import type { Detector, DetectorResult } from "../contracts.js";
import { classifyTool, fingerprint } from "../helpers.js";

const WARNING_COUNT = 3;
const CRITICAL_COUNT = 5;
const DETECTOR_ID = "repeated-wait";
const DETECTOR_VERSION = 1;

interface LocatedTool { tool: ToolSpan; turnId: string; inferenceId: string; inferenceOrdinal: number }

function evidence(sessionId: string, item: LocatedTool): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${item.tool.id}`, kind: "tool", summary: `${item.tool.name} waited without a new recorded result.`, sessionId,
    turnId: item.turnId, inferenceId: item.inferenceId, toolSpanId: item.tool.id, inferenceOrdinal: item.inferenceOrdinal, source: item.tool.source,
    measurements: { outputFingerprint: fingerprint(item.tool.output), status: item.tool.status },
  };
}

function finding(session: TraceSession, group: LocatedTool[]): DiagnosticFinding {
  const outputs = group.map((item) => fingerprint(item.tool.output));
  const missingOutput = outputs.some((output) => output === null);
  const count = group.length;
  const severity = count >= CRITICAL_COUNT ? "critical" : "warning";
  return {
    id: `${DETECTOR_ID}:${group.map((item) => item.tool.id).join(",")}`, detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, severity,
    confidence: missingOutput ? "low" : "high", title: "Repeated wait without observable progress",
    explanation: `${group[0]!.tool.name} was called ${count} consecutive times without observable progress in the recorded results.`,
    observed: { value: count, unit: "consecutive waits" }, threshold: { operator: ">=", value: severity === "critical" ? CRITICAL_COUNT : WARNING_COUNT, unit: "consecutive waits" },
    remediation: "Inspect the linked waits and the process state before extending polling or retrying the same wait.", evidence: group.map((item) => evidence(session.id, item)),
  };
}

export const repeatedWaitDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session): DetectorResult {
    const findings: DiagnosticFinding[] = [];
    let missingOutputCount = 0;
    for (const turn of session.turns) {
      let group: LocatedTool[] = [];
      const flush = () => {
        if (group.length >= WARNING_COUNT) findings.push(finding(session, group));
        group = [];
      };
      for (const inference of turn.inferences) {
        for (const tool of inference.tools) {
          if (classifyTool(tool) !== "wait") {
            flush();
            continue;
          }
          if (tool.output === null) missingOutputCount += 1;
          const item = { tool, turnId: turn.id, inferenceId: inference.id, inferenceOrdinal: inference.ordinal };
          const groupOutput = group[0] ? fingerprint(group[0].tool.output) : fingerprint(tool.output);
          const nextOutput = fingerprint(tool.output);
          if (group.length > 0 && groupOutput !== null && nextOutput !== null && groupOutput !== nextOutput) flush();
          group.push(item);
        }
      }
      flush();
    }
    const coverage: DetectorCoverage = {
      detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: missingOutputCount > 0 ? "limited" : "supported",
      explanation: missingOutputCount > 0 ? `${missingOutputCount} wait result${missingOutputCount === 1 ? "" : "s"} could not be compared for progress.` : null,
    };
    return { coverage, findings };
  },
};
