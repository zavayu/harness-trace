import { readFile } from "node:fs/promises";

import type { CodexSessionFile, ParseWarning, RawRecord, ReadResult, SupportStatus } from "../../shared/trace.js";

const SUPPORTED_TYPES = new Set(["session_meta", "turn_context", "event_msg", "response_item"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function warning(row: number, code: ParseWarning["code"], message: string): ParseWarning {
  return { row, code, message };
}

function completeLines(content: string): string[] {
  const completeContent = content.endsWith("\n") ? content : content.slice(0, content.lastIndexOf("\n") + 1);
  return completeContent === "" ? [] : completeContent.split("\n").slice(0, -1);
}

function parseCompleteLines(
  file: CodexSessionFile,
  lines: string[],
  includeRow: (row: number) => boolean,
): Pick<ReadResult, "records" | "warnings"> {
  const records: RawRecord[] = [];
  const warnings: ParseWarning[] = [];

  lines.forEach((line, row) => {
    if (!includeRow(row)) return;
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
      id: `${file.traceId}:row:${row}`,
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

  return { records, warnings };
}

export async function readSessionFile(file: CodexSessionFile): Promise<ReadResult> {
  const content = await readFile(file.path, "utf8");
  const ignoredTrailingFragment = !content.endsWith("\n") && content.length > 0;
  return { ...parseCompleteLines(file, completeLines(content), () => true), ignoredTrailingFragment };
}

export async function readSessionEvidence(
  file: CodexSessionFile,
  startRow: number,
  endRow: number,
): Promise<Pick<ReadResult, "records" | "warnings">> {
  const content = await readFile(file.path, "utf8");
  return parseCompleteLines(file, completeLines(content), (row) => row >= startRow && row <= endRow);
}
