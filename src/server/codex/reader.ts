import { readFile } from "node:fs/promises";

import type { CodexSessionFile, ParseWarning, RawRecord, ReadResult, SupportStatus } from "../../shared/trace.js";

const SUPPORTED_TYPES = new Set(["session_meta", "turn_context", "event_msg", "response_item"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function warning(row: number, code: ParseWarning["code"], message: string): ParseWarning {
  return { row, code, message };
}

export async function readSessionFile(file: CodexSessionFile): Promise<ReadResult> {
  const content = await readFile(file.path, "utf8");
  const endsWithNewline = content.endsWith("\n");
  const ignoredTrailingFragment = !endsWithNewline && content.length > 0;
  const completeContent = endsWithNewline ? content : content.slice(0, content.lastIndexOf("\n") + 1);
  const lines = completeContent === "" ? [] : completeContent.split("\n").slice(0, -1);
  const records: RawRecord[] = [];
  const warnings: ParseWarning[] = [];

  lines.forEach((line, row) => {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      warnings.push(warning(row, "malformed-json", "Row is not valid JSON."));
      return;
    }

    if (!isObject(value) || typeof value.type !== "string") {
      warnings.push(warning(row, "invalid-record", "JSON value is not an object record with a string type."));
      return;
    }

    const supportStatus: SupportStatus = SUPPORTED_TYPES.has(value.type) ? "supported" : "unknown";
    records.push({
      id: `${file.sessionId}:row:${row}`,
      sessionId: file.sessionId,
      timestamp: typeof value.timestamp === "string" ? value.timestamp : null,
      type: value.type,
      payload: "payload" in value ? value.payload : null,
      supportStatus,
      sourcePath: file.path,
      startRow: row,
      endRow: row,
    });
  });

  return { records, warnings, ignoredTrailingFragment };
}
