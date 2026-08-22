import { createHash } from "node:crypto";

import type { ToolSpan } from "../../shared/trace.js";

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => [key, stableValue(nested)]));
  }
  return value;
}

function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[\t ]+$/g, "")).join("\n");
}

export function canonicalizeToolInput(value: string): string {
  const normalized = normalizeText(value);
  try {
    return JSON.stringify(stableValue(JSON.parse(normalized)));
  } catch {
    return normalized;
  }
}

export function canonicalizeTarget(tool: ToolSpan): string | null {
  const input = canonicalizeToolInput(tool.input);
  return input.length > 0 ? `${tool.name.trim().toLowerCase()}:${input}` : null;
}

export function fingerprint(value: string | null): string | null {
  return value === null ? null : createHash("sha256").update(value).digest("hex");
}
