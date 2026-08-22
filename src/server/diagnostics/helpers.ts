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

function commandText(input: string): string {
  try {
    const parsed = JSON.parse(input) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      const data = parsed as Record<string, unknown>;
      if (typeof data.cmd === "string") return data.cmd;
      if (typeof data.command === "string") return data.command;
    }
  } catch {
    // Plain-text tool input is expected for many Codex traces.
  }
  return input;
}

export function classifyTool(tool: ToolSpan): "wait" | "read" | "other" {
  const name = tool.name.trim().toLowerCase().replace(/[ _-]+/g, "");
  if (["wait", "waitforprocess", "sleep"].includes(name)) return "wait";
  if (["read", "readfile", "fileread"].includes(name)) return "read";

  if (name !== "exec" && name !== "bash" && name !== "shell" && name !== "command") return "other";
  const executable = commandText(tool.input).trim().split(/\s+/, 1)[0]?.toLowerCase().replace(/\.exe$/, "");
  if (!executable) return "other";
  if (["wait", "sleep", "start-sleep"].includes(executable)) return "wait";
  if (["cat", "type", "get-content", "more", "less", "head", "tail"].includes(executable)) return "read";
  return "other";
}

export function fingerprint(value: string | null): string | null {
  return value === null ? null : createHash("sha256").update(value).digest("hex");
}
