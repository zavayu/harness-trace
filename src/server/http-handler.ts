import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, relative, resolve, sep } from "node:path";

import { emptyDiagnosticReport, summarizeDiagnosticReport } from "../shared/diagnostics.js";
import type { DiagnosticQuery, DiagnosticReport, DiagnosticSeverity, DiagnosticSort } from "../shared/diagnostics.js";
import type { SessionDetail, TranscriptEntryKind, TranscriptQuery, TraceSession } from "../shared/trace.js";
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

const TRANSCRIPT_KINDS: TranscriptEntryKind[] = ["operator", "model", "thinking", "tool", "final"];
const TRANSCRIPT_PAGE_SIZES = [10, 25, 50, 100] as const;
const DIAGNOSTIC_SEVERITIES: DiagnosticSeverity[] = ["information", "warning", "critical"];
const DIAGNOSTIC_SORTS: DiagnosticSort[] = ["priority", "severity", "detector"];

export function toSessionDetail(session: TraceSession, sessionVersion: string, diagnostics: DiagnosticReport = emptyDiagnosticReport(session.id)): SessionDetail {
  const toolCounts = new Map<string, number>();
  for (const entry of session.transcript) {
    if (entry.tool) toolCounts.set(entry.tool.name, (toolCounts.get(entry.tool.name) ?? 0) + 1);
  }
  return {
    id: session.id,
    sourcePath: session.sourcePath,
    title: session.title,
    cwd: session.cwd,
    state: session.state,
    startMs: session.startMs,
    endMs: session.endMs,
    metrics: session.metrics,
    warnings: session.warnings,
    sessionVersion,
    turnCount: session.turns.length,
    contextSeries: session.turns.flatMap((turn) => turn.inferences.map((inference) => ({
      inferenceId: inference.id,
      turnId: turn.id,
      ordinal: inference.ordinal,
      tokens: inference.tokens.input + inference.tokens.cachedInput,
      source: inference.source,
    }))),
    toolUsage: [...toolCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    diagnostics: summarizeDiagnosticReport(diagnostics),
  };
}

export function parseDiagnosticQuery(url: URL): DiagnosticQuery | { error: string } {
  const severitiesValue = url.searchParams.get("severities") ?? "";
  const severities = severitiesValue === "" ? [] : severitiesValue.split(",");
  if (severities.some((severity) => !DIAGNOSTIC_SEVERITIES.includes(severity as DiagnosticSeverity))) return { error: "Unknown diagnostic severity." };
  const pageValue = url.searchParams.get("page") ?? "1";
  if (!/^[1-9]\d*$/.test(pageValue)) return { error: "page must be a positive integer." };
  const pageSizeValue = Number.parseInt(url.searchParams.get("pageSize") ?? "25", 10);
  if (!TRANSCRIPT_PAGE_SIZES.includes(pageSizeValue as typeof TRANSCRIPT_PAGE_SIZES[number])) return { error: "pageSize must be 10, 25, 50, or 100." };
  const sort = url.searchParams.get("sort") ?? "priority";
  if (!DIAGNOSTIC_SORTS.includes(sort as DiagnosticSort)) return { error: "Unknown diagnostic sort." };
  return { query: url.searchParams.get("query") ?? "", severities: severities as DiagnosticSeverity[], page: Number.parseInt(pageValue, 10), pageSize: pageSizeValue as DiagnosticQuery["pageSize"], sort: sort as DiagnosticSort };
}

export function parseTranscriptQuery(url: URL): TranscriptQuery | { error: string } {
  const kindsValue = url.searchParams.get("kinds") ?? "";
  const kinds = kindsValue === "" ? [] : kindsValue.split(",");
  if (kinds.some((kind) => !TRANSCRIPT_KINDS.includes(kind as TranscriptEntryKind))) return { error: "Unknown transcript entry kind." };

  const failedToolsOnly = url.searchParams.get("failedToolsOnly") ?? "false";
  if (failedToolsOnly !== "true" && failedToolsOnly !== "false") return { error: "failedToolsOnly must be true or false." };

  const pageValue = url.searchParams.get("page") ?? "1";
  if (!/^[1-9]\d*$/.test(pageValue)) return { error: "page must be a positive integer." };
  const pageSizeValue = Number.parseInt(url.searchParams.get("pageSize") ?? "25", 10);
  if (!TRANSCRIPT_PAGE_SIZES.includes(pageSizeValue as typeof TRANSCRIPT_PAGE_SIZES[number])) return { error: "pageSize must be 10, 25, 50, or 100." };

  return {
    query: url.searchParams.get("query") ?? "",
    kinds: kinds as TranscriptEntryKind[],
    failedToolsOnly: failedToolsOnly === "true",
    page: Number.parseInt(pageValue, 10),
    pageSize: pageSizeValue as TranscriptQuery["pageSize"],
    focusTurnId: url.searchParams.get("focusTurnId") || null,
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
      const version = id ? store.getVersion(id) : undefined;
      if (!session || !version) {
        json(response, 404, { error: "Session not found" });
      } else {
        json(response, 200, { session: toSessionDetail(session, version, store.diagnostics(session.id)) });
      }
      return;
    }
    if (url.pathname === "/api/transcript") {
      await store.refresh();
      const id = url.searchParams.get("id");
      if (!id) {
        json(response, 400, { error: "A session id is required." });
        return;
      }
      const query = parseTranscriptQuery(url);
      if ("error" in query) {
        json(response, 400, query);
        return;
      }
      const transcript = store.transcript(id, query);
      if (!transcript) {
        json(response, 404, { error: "Session not found" });
      } else {
        json(response, 200, transcript);
      }
      return;
    }
    if (url.pathname === "/api/diagnostics") {
      await store.refresh();
      const id = url.searchParams.get("id");
      if (!id) {
        json(response, 400, { error: "A session id is required." });
        return;
      }
      const query = parseDiagnosticQuery(url);
      if ("error" in query) {
        json(response, 400, query);
        return;
      }
      const diagnostics = store.diagnosticPage(id, query);
      if (!diagnostics) json(response, 404, { error: "Session not found" });
      else json(response, 200, diagnostics);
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
