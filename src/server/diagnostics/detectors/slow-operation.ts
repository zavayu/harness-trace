import type { DiagnosticEvidence, DiagnosticFinding, DetectorCoverage } from "../../../shared/diagnostics.js";
import type { ToolSpan, TraceSession } from "../../../shared/trace.js";
import type { Detector, DetectorResult } from "../contracts.js";

const WARNING_MS = 30_000;
const CRITICAL_MS = 120_000;
const DETECTOR_ID = "slow-or-incomplete-tool";
const DETECTOR_VERSION = 1;

interface MeasuredTool {
  tool: ToolSpan;
  turnId: string;
  inferenceId: string;
  inferenceOrdinal: number;
  durationMs: number;
  incomplete: boolean;
}

function measurementFor(tool: ToolSpan, turnEndMs: number | null, session: TraceSession, turnState: TraceSession["turns"][number]["state"]): { durationMs: number | null; active: boolean } {
  if (tool.status !== "missing") return { durationMs: tool.durationMs, active: false };
  if (turnState === "running" || session.state === "running") return { durationMs: null, active: true };
  const boundary = turnEndMs ?? session.endMs;
  return { durationMs: tool.startMs === null || boundary === null ? null : Math.max(0, boundary - tool.startMs), active: false };
}

function evidence(sessionId: string, item: MeasuredTool): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${item.tool.id}`,
    kind: "tool",
    summary: item.incomplete ? `${item.tool.name} did not record a result before the turn boundary.` : `${item.tool.name} took ${item.durationMs}ms.`,
    sessionId,
    turnId: item.turnId,
    inferenceId: item.inferenceId,
    toolSpanId: item.tool.id,
    inferenceOrdinal: item.inferenceOrdinal,
    source: item.tool.source,
    measurements: { durationMs: item.durationMs, status: item.tool.status, incomplete: item.incomplete },
  };
}

function finding(session: TraceSession, item: MeasuredTool): DiagnosticFinding {
  const severity = item.durationMs >= CRITICAL_MS ? "critical" : "warning";
  const threshold = severity === "critical" ? CRITICAL_MS : WARNING_MS;
  return {
    id: `${DETECTOR_ID}:${item.tool.id}`,
    detectorId: DETECTOR_ID,
    detectorVersion: DETECTOR_VERSION,
    severity,
    confidence: "high",
    title: item.incomplete ? "Incomplete tool operation" : "Slow tool operation",
    explanation: item.incomplete
      ? `${item.tool.name} had no recorded result when the completed turn reached its boundary after ${item.durationMs}ms.`
      : `${item.tool.name} ran for ${item.durationMs}ms.`,
    observed: { value: item.durationMs, unit: "ms" },
    threshold: { operator: ">=", value: threshold, unit: "ms" },
    remediation: "Inspect the linked tool event and its surrounding turn before changing timeout or retry behavior.",
    evidence: [evidence(session.id, item)],
  };
}

export const slowOperationDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session): DetectorResult {
    const measured: MeasuredTool[] = [];
    let unmeasurable = 0;
    let active = 0;
    for (const turn of session.turns) {
      for (const inference of turn.inferences) {
        for (const tool of inference.tools) {
          const measurement = measurementFor(tool, turn.endMs, session, turn.state);
          if (measurement.active) {
            active += 1;
            continue;
          }
          if (measurement.durationMs === null) {
            unmeasurable += 1;
            continue;
          }
          measured.push({ tool, turnId: turn.id, inferenceId: inference.id, inferenceOrdinal: inference.ordinal, durationMs: measurement.durationMs, incomplete: tool.status === "missing" });
        }
      }
    }
    const skipped = unmeasurable + active;
    const coverage: DetectorCoverage = {
      detectorId: DETECTOR_ID,
      detectorVersion: DETECTOR_VERSION,
      status: skipped > 0 ? "limited" : "supported",
      explanation: skipped === 0 ? null : `${unmeasurable} span${unmeasurable === 1 ? "" : "s"} lacked a measurable boundary; ${active} active incomplete span${active === 1 ? "" : "s"} were excluded.`,
    };
    return { coverage, findings: measured.filter((item) => item.durationMs >= WARNING_MS).map((item) => finding(session, item)) };
  },
};
