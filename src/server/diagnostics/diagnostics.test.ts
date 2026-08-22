import assert from "node:assert/strict";
import test from "node:test";

import type { DiagnosticFinding } from "../../shared/diagnostics.js";
import type { TraceSession } from "../../shared/trace.js";
import type { Detector } from "./contracts.js";
import { canonicalizeToolInput, classifyTool, fingerprint } from "./helpers.js";
import { runDiagnostics } from "./registry.js";
import { scoreFindings, sortFindings } from "./score.js";
import { repeatedFailureDetector } from "./detectors/repeated-failure.js";
import { slowOperationDetector } from "./detectors/slow-operation.js";
import { largeOutputDetector } from "./detectors/large-output.js";
import { contextPressureDetector } from "./detectors/context-pressure.js";
import { repeatedWaitDetector } from "./detectors/repeated-wait.js";
import { unchangedReadDetector } from "./detectors/unchanged-read.js";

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

function failureSession(tools: Array<{ input?: string; output?: string | null; status?: "ok" | "error" | "missing"; name?: string }>): TraceSession {
  const trace = session();
  trace.turns = [{
    id: "turn-1", codexTurnId: "turn-1", prompt: "Run commands", state: "complete", startMs: 0, endMs: tools.length, durationMs: tools.length,
    tokens: { input: 0, cachedInput: 0, output: 0 }, source,
    inferences: [{
      id: "inference-1", ordinal: 1, model: "gpt-5", kind: "tool-use", summary: "", tokens: { input: 0, cachedInput: 0, output: 0 }, startMs: 0, endMs: tools.length, durationMs: tools.length, source,
      tools: tools.map((item, index) => ({
        id: `tool-${index + 1}`, name: item.name ?? "exec", callId: null, input: item.input ?? "command", inputSummary: "command", output: item.output === undefined ? "error" : item.output,
        outputSummary: "error", outputBytes: null, startMs: index, endMs: index + 1, durationMs: 1, status: item.status ?? "error", source: { ...source, startRow: index + 1, endRow: index + 1 },
      })),
    }],
  }];
  return trace;
}

function slowSession(durationMs: number | null, status: "ok" | "error" | "missing" = "ok", state: "complete" | "aborted" | "running" = "complete"): TraceSession {
  const trace = failureSession([{ status }]);
  const turn = trace.turns[0]!;
  const tool = turn.inferences[0]!.tools[0]!;
  trace.state = state;
  trace.endMs = state === "running" ? null : 120_000;
  turn.state = state;
  turn.endMs = state === "running" ? null : 120_000;
  tool.startMs = durationMs === null ? null : 0;
  tool.endMs = status === "missing" ? null : durationMs;
  tool.durationMs = status === "missing" ? null : durationMs;
  return trace;
}

function contextSession(windowTokens: number | null, inputs: number[]): TraceSession {
  const trace = session();
  trace.metrics.contextWindowTokens = windowTokens;
  trace.turns = [{
    id: "turn-1", codexTurnId: "turn-1", prompt: "Inspect", state: "complete", startMs: 0, endMs: inputs.length, durationMs: inputs.length,
    tokens: { input: 0, cachedInput: 0, output: 0 }, source,
    inferences: inputs.map((input, index) => ({
      id: `inference-${index + 1}`, ordinal: index + 1, model: "gpt-5", kind: "message" as const, summary: "", tokens: { input, cachedInput: 0, output: 0 }, startMs: index, endMs: index + 1, durationMs: 1, tools: [], source: { ...source, startRow: index + 1, endRow: index + 1 },
    })),
  }];
  return trace;
}

function toolSequence(name: string, values: Array<{ input?: string; output?: string | null; name?: string }>): TraceSession {
  const trace = failureSession(values.map((value) => ({ input: value.input ?? "target", output: value.output === undefined ? "same" : value.output, name: value.name ?? name })));
  trace.turns[0]!.inferences[0]!.tools.forEach((tool, index) => {
    tool.status = "ok";
    tool.name = values[index]?.name ?? name;
  });
  return trace;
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

test("repeated failure detector ignores two calls, warns at three, and escalates at five", () => {
  assert.equal(repeatedFailureDetector.run(failureSession([{}, {}])).findings.length, 0);
  const warning = repeatedFailureDetector.run(failureSession([{}, {}, {}])).findings[0]!;
  assert.equal(warning.severity, "warning");
  assert.equal(warning.confidence, "high");
  assert.equal(warning.title, "Repeated identical tool call");
  assert.equal(warning.evidence.length, 3);
  assert.deepEqual(warning.evidence.map((item) => item.id), ["repeated-tool-failure:tool-1", "repeated-tool-failure:tool-2", "repeated-tool-failure:tool-3"]);
  assert.equal(repeatedFailureDetector.run(failureSession([{}, {}, {}, {}, {}])).findings[0]!.severity, "critical");
});

test("repeated failure detector labels changed inputs without calling them identical and breaks on success", () => {
  const changed = repeatedFailureDetector.run(failureSession([{ input: "one" }, { input: "two" }, { input: "three" }])).findings[0]!;
  assert.equal(changed.title, "Repeated tool failure");
  assert.equal(changed.confidence, "medium");
  assert.equal(repeatedFailureDetector.run(failureSession([{},{ status: "ok" }, {}, {}])).findings.length, 0);
});

test("repeated failure detector uses low confidence only when an error result is absent", () => {
  const missingResult = repeatedFailureDetector.run(failureSession([{ output: null }, { output: null }, { output: null }])).findings[0]!;
  assert.equal(missingResult.confidence, "low");
});

test("slow operation detector calibrates its duration thresholds", () => {
  assert.equal(slowOperationDetector.run(slowSession(29_999)).findings.length, 0);
  const warning = slowOperationDetector.run(slowSession(30_000)).findings[0]!;
  assert.equal(warning.severity, "warning");
  assert.equal(warning.title, "Slow tool operation");
  assert.equal(slowOperationDetector.run(slowSession(120_000)).findings[0]!.severity, "critical");
});

test("slow operation detector waits for a completed boundary before calling a missing result incomplete", () => {
  assert.equal(slowOperationDetector.run(slowSession(1, "missing", "running")).findings.length, 0);
  const completed = slowOperationDetector.run(slowSession(1, "missing", "complete"));
  assert.equal(completed.findings[0]!.title, "Incomplete tool operation");
  assert.equal(completed.findings[0]!.severity, "critical");
});

test("slow operation detector reports limited coverage for spans without timestamps", () => {
  const result = slowOperationDetector.run(slowSession(null));
  assert.equal(result.coverage.status, "limited");
  assert.match(result.coverage.explanation ?? "", /1 span lacked a measurable boundary/);
});

test("large output detector uses recorded bytes at its exact thresholds", () => {
  const below = failureSession([{}]);
  below.turns[0]!.inferences[0]!.tools[0]!.outputBytes = 10 * 1024 - 1;
  assert.equal(largeOutputDetector.run(below).findings.length, 0);
  const warning = failureSession([{}]);
  warning.turns[0]!.inferences[0]!.tools[0]!.outputBytes = 10 * 1024;
  assert.equal(largeOutputDetector.run(warning).findings[0]!.severity, "warning");
  const critical = failureSession([{}]);
  critical.turns[0]!.inferences[0]!.tools[0]!.outputBytes = 50 * 1024;
  assert.equal(largeOutputDetector.run(critical).findings[0]!.severity, "critical");
  assert.equal(largeOutputDetector.run(failureSession([{}])).coverage.status, "unavailable");
});

test("context pressure uses recorded window utilization and exact inference evidence", () => {
  assert.equal(contextPressureDetector.run(contextSession(100, [74])).findings.length, 0);
  const warning = contextPressureDetector.run(contextSession(100, [75, 76]));
  assert.equal(warning.findings[0]!.severity, "warning");
  assert.deepEqual(warning.findings[0]!.evidence.map((item) => [item.inferenceId, item.inferenceOrdinal]), [["inference-2", 2], ["inference-1", 1]]);
  assert.equal(contextPressureDetector.run(contextSession(100, [90])).findings[0]!.severity, "critical");
  assert.equal(contextPressureDetector.run(contextSession(null, [90])).coverage.status, "unavailable");
});

test("tool classification is narrow and avoids substring false positives", () => {
  const probe = failureSession([{}]).turns[0]!.inferences[0]!.tools[0]!;
  probe.name = "exec";
  probe.input = '{"cmd":"Start-Sleep 1"}';
  assert.equal(classifyTool(probe), "wait");
  probe.input = '{"cmd":"Get-Content README.md"}';
  assert.equal(classifyTool(probe), "read");
  probe.input = '{"cmd":"echo wait"}';
  assert.equal(classifyTool(probe), "other");
  probe.input = '{"cmd":"rg wait"}';
  assert.equal(classifyTool(probe), "other");
});

test("repeated wait detector requires consecutive waits without changed output", () => {
  assert.equal(repeatedWaitDetector.run(toolSequence("wait", [{}, {}])).findings.length, 0);
  const warning = repeatedWaitDetector.run(toolSequence("wait", [{}, {}, {}]));
  assert.equal(warning.findings[0]!.severity, "warning");
  assert.equal(warning.findings[0]!.confidence, "high");
  assert.equal(repeatedWaitDetector.run(toolSequence("wait", [{}, {}, {}, {}, {}])).findings[0]!.severity, "critical");
  assert.equal(repeatedWaitDetector.run(toolSequence("wait", [{ output: "one" }, { output: "two" }, { output: "three" }])).findings.length, 0);
  assert.equal(repeatedWaitDetector.run(toolSequence("wait", [{}, { name: "exec" }, {}])).findings.length, 0);
  const missing = repeatedWaitDetector.run(toolSequence("wait", [{ output: null }, { output: null }, { output: null }]));
  assert.equal(missing.coverage.status, "limited");
  assert.equal(missing.findings[0]!.confidence, "low");
});

test("unchanged read detector groups only identical targets and outputs within a turn", () => {
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{}, {}])).findings.length, 0);
  const warning = unchangedReadDetector.run(toolSequence("read", [{}, {}, {}]));
  assert.equal(warning.findings[0]!.severity, "warning");
  assert.deepEqual(warning.findings[0]!.evidence.map((item) => item.source.startRow), [1, 2, 3]);
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{}, {}, {}, {}, {}])).findings[0]!.severity, "critical");
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{ output: "one" }, { output: "two" }, { output: "three" }])).findings.length, 0);
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{ input: "a" }, { input: "b" }, { input: "a" }])).findings.length, 0);
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{}, { name: "exec" }, {}, {}])).findings.length, 0);
  assert.equal(unchangedReadDetector.run(toolSequence("read", [{ output: null }, { output: null }, { output: null }])).findings.length, 0);
});
