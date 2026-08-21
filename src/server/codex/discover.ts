import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

import type { CodexSessionFile } from "../../shared/trace.js";

const DEFAULT_LIMIT = 200;
const ROLLOUT_FILE = /^rollout-.*\.jsonl$/;
const UUID_SUFFIX = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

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
      const sessionId = UUID_SUFFIX.exec(stem)?.[1] ?? createHash("sha256")
        .update(relative(root, path))
        .digest("hex")
        .slice(0, 24);

      files.push({ sessionId, path: resolve(path), mtimeMs: metadata.mtimeMs, sizeBytes: metadata.size });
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
