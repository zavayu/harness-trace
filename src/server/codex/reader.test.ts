import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { CodexSessionFile } from "../../shared/trace.js";
import { discoverSessions } from "./discover.js";
import { readSessionEvidence, readSessionFile } from "./reader.js";

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), "harness-trace-reader-"));
}

function file(path: string): CodexSessionFile {
  return { sessionId: "session-1", traceId: "trace-1", path, mtimeMs: 0, sizeBytes: 0 };
}

test("keeps valid rows around malformed JSON and reports its physical row", async (t) => {
  const directory = await temporaryDirectory();
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "trace.jsonl");
  await writeFile(path, '{"type":"event_msg","timestamp":"2026-01-01T00:00:00Z"}\n{not json}\n{"type":"response_item"}\n');

  const result = await readSessionFile(file(path));

  assert.deepEqual(result.records.map((record) => record.startRow), [0, 2]);
  assert.deepEqual(result.warnings, [{ row: 1, code: "malformed-json", message: "Row is not valid JSON." }]);
});

test("ignores an incomplete trailing line until it receives a newline", async (t) => {
  const directory = await temporaryDirectory();
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "trace.jsonl");
  await writeFile(path, '{"type":"event_msg"}\n{"type":"response_item"');

  const result = await readSessionFile(file(path));

  assert.equal(result.records.length, 1);
  assert.equal(result.ignoredTrailingFragment, true);
});

test("reads only requested raw evidence rows with tolerant JSONL semantics", async (t) => {
  const directory = await temporaryDirectory();
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "trace.jsonl");
  await writeFile(path, [
    '{"type":"event_msg"}',
    "{not json}",
    "[]",
    '{"type":"response_item"}',
    '{"type":"event_msg"',
  ].join("\n"));

  const result = await readSessionEvidence(file(path), 1, 4);

  assert.deepEqual(result.records.map((record) => record.startRow), [3]);
  assert.deepEqual(result.warnings.map((entry) => entry.row), [1, 2]);
});

test("discovery ignores non-rollout files and sorts newest first", async (t) => {
  const root = await temporaryDirectory();
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = join(root, "rollout-2026-01-01T00-00-00-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jsonl");
  const second = join(root, "rollout-2026-01-02T00-00-00-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jsonl");
  await writeFile(first, "");
  await writeFile(second, "");
  await writeFile(join(root, "notes.txt"), "not a session");
  await utimes(first, new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"));
  await utimes(second, new Date("2026-01-02T00:00:00Z"), new Date("2026-01-02T00:00:00Z"));

  const sessions = await discoverSessions(root);

  assert.deepEqual(sessions.map((session) => session.path), [second, first]);
});
