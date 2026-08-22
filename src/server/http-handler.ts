import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, relative, resolve, sep } from "node:path";

import type { SessionStore } from "./session-store.js";

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function json(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(payload));
}

function detailPayload(session: NonNullable<ReturnType<SessionStore["get"]>>) {
  return {
    ...session,
    // Raw JSON is preserved server-side and fetched only when an operator opens
    // evidence. It is routinely tens of megabytes for long-running conversations.
    rawRecords: [],
    // Tool input/output is already represented by transcript entries; the chart
    // only needs inference token data, so avoid transmitting the same payload twice.
    turns: session.turns.map((turn) => ({ ...turn, inferences: turn.inferences.map((inference) => ({ ...inference, tools: [] })) })),
  };
}

function isInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path === "" || (!path.startsWith(`..${sep}`) && path !== ".." && !path.includes(`..${sep}`));
}

async function staticFile(response: ServerResponse, root: string, pathname: string): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }

  const candidate = resolve(root, `.${decoded === "/" ? "/index.html" : decoded}`);
  const target = isInside(root, candidate) ? candidate : resolve(root, "index.html");
  try {
    const metadata = await stat(target);
    if (!metadata.isFile()) throw new Error("Not a file");
    response.writeHead(200, { "Content-Type": CONTENT_TYPES[extname(target)] ?? "application/octet-stream" });
    response.end(await readFile(target));
  } catch {
    const fallback = resolve(root, "index.html");
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(await readFile(fallback));
  }
}

export function createRequestHandler(store: SessionStore, staticRoot?: string) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (method !== "GET") {
      json(response, 405, { error: "Method not allowed" });
      return;
    }

    if (url.pathname === "/api/health") {
      json(response, 200, { ok: true, source: "codex" });
      return;
    }
    if (url.pathname === "/api/sessions") {
      json(response, 200, await store.refresh());
      return;
    }
    if (url.pathname === "/api/session") {
      await store.refresh();
      const id = url.searchParams.get("id");
      const session = id ? store.get(id) : undefined;
      if (!session) {
        json(response, 404, { error: "Session not found" });
      } else {
        json(response, 200, { session: detailPayload(session) });
      }
      return;
    }
    if (url.pathname === "/api/evidence") {
      await store.refresh();
      const id = url.searchParams.get("id");
      const sourcePath = url.searchParams.get("sourcePath");
      const startRow = Number.parseInt(url.searchParams.get("startRow") ?? "", 10);
      const endRow = Number.parseInt(url.searchParams.get("endRow") ?? "", 10);
      if (!id || !sourcePath || !Number.isInteger(startRow) || !Number.isInteger(endRow) || startRow < 0 || endRow < startRow) {
        json(response, 400, { error: "Valid evidence parameters are required." });
        return;
      }
      const evidence = store.evidence(id, sourcePath, startRow, endRow);
      if (!evidence) json(response, 404, { error: "Session not found." });
      else json(response, 200, evidence);
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      json(response, 404, { error: "Route not found" });
      return;
    }
    if (staticRoot) {
      await staticFile(response, resolve(staticRoot), url.pathname);
      return;
    }
    json(response, 404, { error: "Route not found" });
  };
}
