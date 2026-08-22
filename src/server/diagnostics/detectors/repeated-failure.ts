import type { DiagnosticEvidence, DiagnosticFinding } from "../../../shared/diagnostics.js";
import type { ToolSpan, TraceSession } from "../../../shared/trace.js";
import type { Detector } from "../contracts.js";
import { canonicalizeToolInput, fingerprint } from "../helpers.js";

const WARNING_COUNT = 3;
const CRITICAL_COUNT = 5;
const DETECTOR_ID = "repeated-tool-failure";
const DETECTOR_VERSION = 1;

interface LocatedTool {
  tool: ToolSpan;
  turnId: string;
  inferenceId: string;
  inferenceOrdinal: number;
  name: string;
}

function locateTools(session: TraceSession): LocatedTool[] {
  return session.turns.flatMap((turn) => turn.inferences.flatMap((inference) => inference.tools.map((tool) => ({
    tool, turnId: turn.id, inferenceId: inference.id, inferenceOrdinal: inference.ordinal, name: tool.name.trim().toLowerCase(),
  }))));
}

function toEvidence(sessionId: string, item: LocatedTool): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${item.tool.id}`,
    kind: "tool",
    summary: `${item.tool.name} returned an error.`,
    sessionId,
    turnId: item.turnId,
    inferenceId: item.inferenceId,
    toolSpanId: item.tool.id,
    inferenceOrdinal: item.inferenceOrdinal,
    source: item.tool.source,
    measurements: { status: item.tool.status, inputFingerprint: fingerprint(canonicalizeToolInput(item.tool.input)), outputFingerprint: fingerprint(item.tool.output) },
  };
}

function findingFor(session: TraceSession, group: LocatedTool[]): DiagnosticFinding {
  const canonicalInputs = group.map(({ tool }) => canonicalizeToolInput(tool.input));
  const outputs = group.map(({ tool }) => fingerprint(tool.output));
  const identicalInputs = canonicalInputs.every((input) => input === canonicalInputs[0]);
  const identicalOutputs = outputs[0] !== null && outputs.every((output) => output === outputs[0]);
  const missingOutput = outputs.some((output) => output === null);
  const identical = identicalInputs && identicalOutputs;
  const count = group.length;
  const severity = count >= CRITICAL_COUNT ? "critical" : "warning";
  const confidence = identical ? "high" : missingOutput ? "low" : "medium";
  const toolName = group[0]!.tool.name;
  return {
    id: `${DETECTOR_ID}:${group.map(({ tool }) => tool.id).join(",")}`,
    detectorId: DETECTOR_ID,
    detectorVersion: DETECTOR_VERSION,
    severity,
    confidence,
    title: identical ? "Repeated identical tool call" : "Repeated tool failure",
    explanation: identical
      ? `${toolName} failed ${count} consecutive times with the same normalized input and result.`
      : `${toolName} failed ${count} consecutive times; the attempts did not all have identical inputs and results.`,
    observed: { value: count, unit: "consecutive failures" },
    threshold: { operator: ">=", value: severity === "critical" ? CRITICAL_COUNT : WARNING_COUNT, unit: "consecutive failures" },
    remediation: "Inspect the first failure and vary the next attempt only when its evidence supports a different action.",
    evidence: group.map((item) => toEvidence(session.id, item)),
  };
}

export const repeatedFailureDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session) {
    const findings: DiagnosticFinding[] = [];
    let group: LocatedTool[] = [];
    const flush = () => {
      if (group.length >= WARNING_COUNT) findings.push(findingFor(session, group));
      group = [];
    };

    for (const item of locateTools(session)) {
      if (item.tool.status !== "error") {
        flush();
        continue;
      }
      if (group.length > 0 && group[0]!.name !== item.name) flush();
      group.push(item);
    }
    flush();
    return {
      coverage: { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "supported", explanation: null },
      findings,
    };
  },
};
