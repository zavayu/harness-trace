import type { DiagnosticEvidence, DiagnosticFinding, DetectorCoverage } from "../../../shared/diagnostics.js";
import type { Inference, TraceSession, Turn } from "../../../shared/trace.js";
import type { Detector, DetectorResult } from "../contracts.js";

const WARNING_RATIO = .75;
const CRITICAL_RATIO = .90;
const DETECTOR_ID = "context-pressure";
const DETECTOR_VERSION = 1;

interface Utilization {
  turn: Turn;
  inference: Inference;
  tokens: number;
  ratio: number;
}

function severityFor(ratio: number): "warning" | "critical" | null {
  return ratio >= CRITICAL_RATIO ? "critical" : ratio >= WARNING_RATIO ? "warning" : null;
}

function toEvidence(sessionId: string, windowTokens: number, item: Utilization): DiagnosticEvidence {
  return {
    id: `${DETECTOR_ID}:${item.inference.id}`, kind: "inference", summary: `Recorded context reached ${(item.ratio * 100).toFixed(1)}% of its window.`, sessionId,
    turnId: item.turn.id, inferenceId: item.inference.id, toolSpanId: null, inferenceOrdinal: item.inference.ordinal, source: item.inference.source,
    measurements: { contextTokens: item.tokens, contextWindowTokens: windowTokens, utilization: item.ratio },
  };
}

export const contextPressureDetector: Detector = {
  id: DETECTOR_ID,
  version: DETECTOR_VERSION,
  run(session): DetectorResult {
    const windowTokens = session.metrics.contextWindowTokens;
    if (windowTokens === null || windowTokens <= 0) {
      return { coverage: { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "unavailable", explanation: "No recorded context-window size is available." }, findings: [] };
    }
    const utilization = session.turns.flatMap((turn) => turn.inferences.map((inference) => {
      const tokens = inference.tokens.input + inference.tokens.cachedInput;
      return { turn, inference, tokens, ratio: tokens / windowTokens };
    }));
    const highest = utilization.reduce<Utilization | null>((best, item) => best === null || item.ratio > best.ratio ? item : best, null);
    const severity = highest === null ? null : severityFor(highest.ratio);
    const coverage: DetectorCoverage = { detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, status: "supported", explanation: null };
    if (!highest || !severity) return { coverage, findings: [] };
    const threshold = severity === "critical" ? CRITICAL_RATIO : WARNING_RATIO;
    const peers = utilization.filter((item) => severityFor(item.ratio) === severity).sort((left, right) => right.ratio - left.ratio || left.inference.id.localeCompare(right.inference.id));
    return {
      coverage,
      findings: [{
        id: `${DETECTOR_ID}:${highest.inference.id}`, detectorId: DETECTOR_ID, detectorVersion: DETECTOR_VERSION, severity, confidence: "high", title: "Context pressure",
        explanation: `Recorded context reached ${(highest.ratio * 100).toFixed(1)}% of the ${windowTokens}-token window.`,
        observed: { value: highest.ratio, unit: "ratio" }, threshold: { operator: ">=", value: threshold, unit: "ratio" },
        remediation: "Review the linked inferences and reduce carried context only where the trace shows it is no longer needed.", evidence: peers.map((item) => toEvidence(session.id, windowTokens, item)),
      }],
    };
  },
};
