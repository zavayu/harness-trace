import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

import type { CodexSessionFile } from "../../shared/trace.js";

const DEFAULT_LIMIT = 200;
const ROLLOUT_FILE = /^rollout-.*\.jsonl$/;
const UUID_SUFFIX = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

async function sessionIdFromMeta(path: string, fallback: string): Promise<string> {
  try {
    const handle = await open(path, "r");
    const buffer = Buffer.alloc(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    await handle.close();
    const firstLine = buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0];
    const record: unknown = firstLine ? JSON.parse(firstLine) : null;
    if (typeof record === "object" && record !== null && "payload" in record) {
      const payload = record.payload;
      if (typeof payload === "object" && payload !== null && "session_id" in payload && typeof payload.session_id === "string") return payload.session_id;
    }
  } catch {
    // A rollout may be mid-write. Its filename-derived ID remains a safe fallback.
  }
  return fallback;
}

export function resolveSessionsRoot(env: NodeJS.ProcessEnv = process.env): string {
  if (env.HARNESS_TRACE_SESSIONS_DIR) {
    return resolve(env.HARNESS_TRACE_SESSIONS_DIR);
  }

  if (env.CODEX_HOME) {
    return resolve(env.CODEX_HOME, "sessions");
  }

  return join(homedir(), ".codex", "sessions");
}

async function walk(root: string, directory: string, files: CodexSessionFile[]): Promise<void> {
  let entries: Dirent<string>[];

  try {
    entries = await readdir(directory, { withFileTypes: true, encoding: "utf8" });
  } catch {
    return;
  }

  await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      await walk(root, path, files);
      return;
    }

    if (!entry.isFile() || !ROLLOUT_FILE.test(entry.name)) {
      return;
    }

    try {
      const metadata = await stat(path);
      const stem = basename(entry.name, ".jsonl");
      const ids = [...stem.matchAll(UUID)].map((match) => match[0]!);
      const traceId = UUID_SUFFIX.exec(stem)?.[1] ?? ids.at(-1) ?? createHash("sha256")
        .update(relative(root, path))
        .digest("hex")
        .slice(0, 24);
      const sessionId = await sessionIdFromMeta(path, ids[0] ?? traceId);

      files.push({ sessionId, traceId, path: resolve(path), mtimeMs: metadata.mtimeMs, sizeBytes: metadata.size });
    } catch {
      // A session can be removed while discovery is in progress. Ignore it for this refresh.
    }
  }));
}

export async function discoverSessions(root: string, limit = DEFAULT_LIMIT): Promise<CodexSessionFile[]> {
  const files: CodexSessionFile[] = [];
  const resolvedRoot = resolve(root);
  await walk(resolvedRoot, resolvedRoot, files);

  return files
    .sort((left, right) => right.mtimeMs - left.mtimeMs || left.sessionId.localeCompare(right.sessionId))
    .slice(0, limit);
}
