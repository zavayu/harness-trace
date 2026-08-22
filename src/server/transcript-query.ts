import type { TranscriptEntry, TranscriptPageResponse, TranscriptQuery, TranscriptTurn, TraceSession } from "../shared/trace.js";

type TranscriptPageData = Omit<TranscriptPageResponse, "sessionVersion">;

interface IndexedEntry {
  entry: TranscriptEntry;
  index: number;
}

function searchText(entry: TranscriptEntry): string {
  return [entry.label, entry.preview, entry.content, entry.model, entry.tool?.name, entry.tool?.input, entry.tool?.output]
    .filter((value): value is string => Boolean(value))
    .join("\n")
    .toLocaleLowerCase();
}

function entriesForTurn(session: TraceSession, turn: TraceSession["turns"][number]): IndexedEntry[] {
  return session.transcript
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.source.sourcePath === turn.source.sourcePath && entry.source.startRow >= turn.source.startRow && entry.source.endRow <= turn.source.endRow);
}

function buildTurns(session: TraceSession): Array<{ turn: TranscriptTurn; indexedEntries: IndexedEntry[] }> {
  return session.turns.map((sourceTurn, ordinal) => {
    const indexedEntries = entriesForTurn(session, sourceTurn);
    const entries = indexedEntries.map(({ entry }) => entry);
    const final = [...entries].reverse().find((entry) => entry.kind === "final")
      ?? [...entries].reverse().find((entry) => entry.kind === "model")
      ?? null;
    const operator = [...entries].reverse().find((entry) => entry.kind === "operator") ?? null;
    return {
      turn: {
        id: sourceTurn.id,
        ordinal,
        prompt: sourceTurn.prompt,
        durationMs: sourceTurn.durationMs,
        tokens: sourceTurn.tokens,
        toolCount: entries.filter((entry) => entry.kind === "tool").length,
        errorCount: entries.filter((entry) => entry.tool?.status === "error").length,
        model: entries.find((entry) => entry.model)?.model ?? null,
        operator,
        final,
        entries,
      },
      indexedEntries,
    };
  }).filter(({ turn }) => turn.entries.length > 0);
}

function matchesEntry(entry: TranscriptEntry, query: TranscriptQuery, normalizedQuery: string): boolean {
  if (query.kinds.length > 0 && !query.kinds.includes(entry.kind)) return false;
  if (query.failedToolsOnly && entry.tool?.status !== "error") return false;
  return !normalizedQuery || searchText(entry).includes(normalizedQuery);
}

function clampPage(value: number, pageCount: number): number {
  return Math.min(pageCount, Math.max(1, value));
}

export function queryTranscript(session: TraceSession, query: TranscriptQuery): TranscriptPageData {
  const normalizedQuery = query.query.trim().toLocaleLowerCase();
  const isFiltered = query.kinds.length > 0 || query.failedToolsOnly || normalizedQuery.length > 0;
  const filteredTurns = buildTurns(session).flatMap(({ turn, indexedEntries }) => {
    const matchingEntries = indexedEntries.filter(({ entry }) => matchesEntry(entry, query, normalizedQuery)).map(({ entry }) => entry);
    const matchesPrompt = query.kinds.length === 0 && !query.failedToolsOnly && normalizedQuery.length > 0 && turn.prompt.toLocaleLowerCase().includes(normalizedQuery);
    if (matchingEntries.length === 0 && !matchesPrompt) return [];
    const entries = isFiltered ? matchingEntries : turn.entries;
    const operator = entries.find((entry) => entry.id === turn.operator?.id) ?? (matchesPrompt ? turn.operator : null);
    const final = entries.find((entry) => entry.id === turn.final?.id) ?? null;
    return [{ ...turn, operator, final, entries }];
  });
  const pageCount = Math.max(1, Math.ceil(filteredTurns.length / query.pageSize));
  const focusIndex = query.focusTurnId === null ? -1 : filteredTurns.findIndex((turn) => turn.id === query.focusTurnId);
  const page = clampPage(focusIndex >= 0 ? Math.floor(focusIndex / query.pageSize) + 1 : query.page, pageCount);
  const firstTurn = (page - 1) * query.pageSize;

  return {
    sessionId: session.id,
    page,
    pageSize: query.pageSize,
    pageCount,
    totalTurns: filteredTurns.length,
    totalEntries: filteredTurns.reduce((total, turn) => total + turn.entries.length, 0),
    turns: filteredTurns.slice(firstTurn, firstTurn + query.pageSize),
  };
}
