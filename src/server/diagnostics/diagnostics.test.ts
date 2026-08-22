import assert from "node:assert/strict";
import test from "node:test";

import type { DiagnosticFinding } from "../../shared/diagnostics.js";
import type { TraceSession } from "../../shared/trace.js";
import type { Detector } from "./contracts.js";
import { canonicalizeToolInput, fingerprint } from "./helpers.js";
import { runDiagnostics } from "./registry.js";
import { scoreFindings, sortFindings } from "./score.js";

const source = { sourcePath: "/trace/session.jsonl", startRow: 1, endRow: 1 };

function session(): TraceSession {
  return {
    id: "session-1", sourcePath: source.sourcePath, title: "Session", cwd: null, state: "complete", startMs: 0, endMs: 1,
    metrics: { durationMs: 1, tokens: { input: 0, cachedInput: 0, output: 0 }, inferenceCount: 0, toolCount: 0, peakContextTokens: null, contextWindowTokens: null, cacheHitRate: null },
    warnings: [], turns: [], transcript: [], rawRecords: [],
  };
}

function finding(id: string, detectorId: string, severity: DiagnosticFinding["severity"], confidence: DiagnosticFinding["confidence"], observed = 3, threshold = 1): DiagnosticFinding {
  return {
    id, detectorId, detectorVersion: 1, severity, confidence, title: id, explanation: "Test finding.",
    observed: { value: observed, unit: "calls" }, threshold: { operator: ">=", value: threshold, unit: "calls" }, remediation: "Inspect the trace.", evidence: [],
  };
}

test("fingerprints are stable and JSON inputs use canonical key order", () => {
  assert.equal(canonicalizeToolInput('{"b":2,"a":{"d":4,"c":3}}'), '{"a":{"c":3,"d":4},"b":2}');
  assert.equal(fingerprint("value"), fingerprint("value"));
  assert.notEqual(fingerprint("value"), fingerprint("other"));
  assert.equal(canonicalizeToolInput("line  \r\nnext\t"), "line\nnext");
});

test("scores only the strongest finding for each detector at exact attention levels", () => {
  assert.equal(scoreFindings([]).level, null);
  assert.equal(scoreFindings([finding("low", "one", "information", "low")]).level, "watch");
  assert.equal(scoreFindings([finding("warning", "one", "warning", "high")]).level, "watch");
  assert.equal(scoreFindings([finding("critical", "one", "critical", "high")]).level, "elevated");
  assert.equal(scoreFindings([finding("a", "one", "critical", "high"), finding("b", "two", "warning", "high")]).level, "high");
  assert.equal(scoreFindings([finding("a", "one", "critical", "high"), finding("b", "two", "critical", "high")]).level, "urgent");
  assert.equal(scoreFindings([finding("small", "one", "information", "low"), finding("large", "one", "critical", "high")]).score, 9);
});

test("finding ordering is deterministic", () => {
  const ordered = sortFindings([
    finding("z", "one", "warning", "medium", 5),
    finding("a", "two", "warning", "medium", 5),
    finding("critical", "three", "critical", "low"),
  ]);
  assert.deepEqual(ordered.map((item) => item.id), ["critical", "a", "z"]);
});

test("an individual detector failure is isolated as unavailable coverage", () => {
  const healthy: Detector = {
    id: "healthy", version: 1,
    run: () => ({ coverage: { detectorId: "healthy", detectorVersion: 1, status: "supported", explanation: null }, findings: [finding("survives", "healthy", "warning", "high")] }),
  };
  const broken: Detector = { id: "broken", version: 1, run: () => { throw new Error("broken detector\nstack detail"); } };
  const report = runDiagnostics(session(), [broken, healthy]);

  assert.equal(report.findings.length, 1);
  assert.deepEqual(report.coverage, [
    { detectorId: "broken", detectorVersion: 1, status: "unavailable", explanation: "broken detector stack detail" },
    { detectorId: "healthy", detectorVersion: 1, status: "supported", explanation: null },
  ]);
});
