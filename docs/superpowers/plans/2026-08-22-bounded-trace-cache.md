# Bounded Trace Cache Implementation Plan

> **For agentic workers:** Execute this plan directly in the current workspace, task by task. Do not dispatch subagents unless the user explicitly requests them. This project does not use TDD: implement each focused change first, then add and run proportionate verification.

**Goal:** Reduce persistent server memory by retaining compact indexes for every discovered Codex session and no more than three full logical traces, without changing diagnostic, transcript, or raw-evidence accuracy.

**Architecture:** SessionStore will replace all-session raw/normalized retention with a compact logical-session index and a three-entry access-ordered full-trace LRU. Refresh parses only changed logical sessions to rebuild compact summary/detail metadata and deterministic diagnostic summaries, then releases full traces. Detail, transcript, and findings requests acquire an exact full trace on demand; raw evidence validates a known source file and parses only its requested JSONL rows.

**Tech Stack:** Node.js 20.19+, TypeScript 7, Node fs/promises, React 19/Vite 8, and Node's built-in test runner via tsx.

**Spec:** docs/superpowers/specs/2026-08-22-bounded-trace-cache-design.md

## Global Constraints

- Codex-only, local, and read-only. Never modify Codex traces or user repositories.
- Retain at most **three** complete logical TraceSession values and full DiagnosticReport values.
- Preserve existing normalizer, detector thresholds, detector versions, and diagnostic semantics exactly.
- Keep all discovered sessions in a compact index; do not add SQLite, a database, telemetry, uploads, or dependencies.
- The compact index must not retain raw payloads, transcript entries, turns, tool input/output, or complete findings.
- Reparse source traces on cache misses. Do not approximate results or retain stale attention ranking.
- Preserve tolerant JSONL behavior: ignore an incomplete trailing line and report malformed/invalid complete lines by physical zero-based row number.
- Keep UI and response shapes stable except for cache-miss latency already handled by the client.
- Implement first, then add focused tests and verification. Do not use TDD.
- Commit each completed task and stop for the final human verification gate.

## File Map

- Modify src/server/codex/reader.ts and reader.test.ts to add an on-demand JSONL row-range reader with the current tolerant semantics.
- Modify src/server/session-store.ts and session-store.test.ts to introduce compact logical entries, source descriptors, full LRU acquisition, invalidation, and exact cache-miss reparse.
- Modify src/server/http-handler.ts and relevant tests to await asynchronous full-data store operations while preserving route shapes.
- Modify README.md and docs/reviews/2026-08-21-functional-mvp-review.md after real measurements.

---

### Task 1: Add precise, on-demand raw-evidence reading

**Files:**

- Modify: src/server/codex/reader.ts
- Modify: src/server/codex/reader.test.ts

**Interfaces:**

- Consumes CodexSessionFile, SourceRange, and existing ReadResult/RawRecord contracts.
- Produces readSessionEvidence(file, startRow, endRow): Promise of records and warnings.
- Leaves readSessionFile(file): Promise of ReadResult unchanged.

- [ ] **Step 1: Extract a shared complete-line parser**

Move existing JSON-object/type validation into a private function that receives complete JSONL lines, a CodexSessionFile, and an inclusive row predicate:

    function parseCompleteLines(
      file: CodexSessionFile,
      lines: string[],
      includeRow: (row: number) => boolean,
    ): Pick<ReadResult, "records" | "warnings">;

Retain record IDs in the current traceId:row format. The parser must omit both records and warnings outside the interval.

- [ ] **Step 2: Implement exact range reading**

Add this exported operation beside readSessionFile:

    export async function readSessionEvidence(
      file: CodexSessionFile,
      startRow: number,
      endRow: number,
    ): Promise<Pick<ReadResult, "records" | "warnings">> {
      const content = await readFile(file.path, "utf8");
      const completeContent = content.endsWith("\n")
        ? content
        : content.slice(0, content.lastIndexOf("\n") + 1);
      const lines = completeContent === "" ? [] : completeContent.split("\n").slice(0, -1);
      return parseCompleteLines(file, lines, (row) => row >= startRow && row <= endRow);
    }

The buffer is temporary. Do not add a raw-file cache.

- [ ] **Step 3: Add focused checks after implementation**

Create a fixture with supported rows, malformed JSON, an invalid non-record, and an incomplete final line. Assert a range returns only selected records/warnings and that selecting the incomplete trailing line returns nothing. Retain the existing full-reader tests unchanged.

- [ ] **Step 4: Verify**

    npm test
    npm run typecheck
    git diff --check

- [ ] **Step 5: Commit Task 1**

    git add src/server/codex/reader.ts src/server/codex/reader.test.ts
    git commit -m "perf: load raw evidence on demand"

### Task 2: Replace retained all-session traces with compact logical entries

**Files:**

- Modify: src/server/session-store.ts
- Modify: src/server/session-store.test.ts
- Modify: src/server/http-handler.ts
- Modify: src/server/http-handler.test.ts if route/mapping tests need adaptation.

**Interfaces:**

- Consumes discoverSessions, readSessionFile, normalizeSession, mergeConversation, runDiagnostics, toSessionSummary, toSessionDetail, and readSessionEvidence.
- Produces unchanged refresh(): Promise of SessionsResponse entirely from compact entries.
- Produces asynchronous detail, transcript, and diagnosticPage operations that acquire full traces.
- Produces compact-source-validated, on-demand evidence.

- [ ] **Step 1: Define private cache tiers**

Replace the current physical cache, conversation cache, diagnostic cache, and conversations map with:

    const FULL_SESSION_CACHE_LIMIT = 3;

    interface CompactSessionEntry {
      version: string;
      sources: CodexSessionFile[];
      summary: SessionSummary;
      detail: SessionDetail;
      coverage: DiagnosticReport["coverage"];
    }

    interface FullSessionCacheEntry {
      version: string;
      session: TraceSession;
      report: DiagnosticReport;
    }

    private compact = new Map<string, CompactSessionEntry>();
    private full = new Map<string, FullSessionCacheEntry>();

Import SessionDetail and readSessionEvidence. Do not retain physical-file TraceSession values: they duplicate raw payloads.

- [ ] **Step 2: Build or reuse compact entries in refresh**

Group discovered files by sessionId. Use the current stable version scheme:

    function logicalVersion(files: CodexSessionFile[]): string {
      return files
        .map((file) => file.traceId + ":" + file.mtimeMs + ":" + file.sizeBytes)
        .sort()
        .join("|");
    }

For an unchanged logical version, reuse its compact entry and never call reader, normalizer, or diagnostics.

For a changed version, sequentially read/normalize its files, call the existing mergeConversation, run runDiagnostics, then derive:

    const report = runDiagnostics(session);
    const detail = toSessionDetail(session, version, report);
    const summary: SessionSummary = {
      ...toSessionSummary(session, Math.max(...files.map((file) => file.mtimeMs))),
      sessionVersion: version,
      attention: report.attention,
    };

Store only version, copied source descriptors, summary, detail, and report.coverage. Release local session and report references. Preserve existing unavailable-source behavior and drop unavailable/compact/full entries for disappearing sources.

- [ ] **Step 3: Implement full-trace LRU acquisition**

Add private helpers:

    private touchFull(sessionId: string, entry: FullSessionCacheEntry): void;
    private evictFull(): void;
    private async acquireFull(sessionId: string): Promise<FullSessionCacheEntry | undefined>;
    private async loadLogicalSession(entry: CompactSessionEntry): Promise<TraceSession>;

touchFull deletes then reinserts the key, making map insertion order least-to-most recently used. evictFull removes the first key until the map size is no greater than the limit.

On a full cache miss, acquireFull rereads/normalizes every known source in stable order, merges, reruns diagnostics, inserts version/session/report, then evicts. If a source cannot be read during acquisition, return undefined; do not mix inconsistent source versions.

- [ ] **Step 4: Route APIs to their correct tier**

Change store APIs to asynchronous operations:

    async detail(sessionId: string): Promise<SessionDetail | undefined>;
    async transcript(sessionId: string, query: TranscriptQuery): Promise<TranscriptPageResponse | undefined>;
    async diagnosticPage(sessionId: string, query: DiagnosticQuery): Promise<DiagnosticPageResponse | undefined>;
    async evidence(sessionId: string, sourcePath: string, startRow: number, endRow: number): Promise<{ records: RawRecord[]; warnings: ParseWarning[] } | undefined>;

detail, transcript, and diagnosticPage call acquireFull. Detail calls toSessionDetail with the acquired session/report. Transcript and diagnostics use the same exact trace/report.

evidence resolves and validates sourcePath against compact sources, then calls readSessionEvidence. It must not promote a full trace because it has no need to retain one. Unknown paths or read errors return undefined.

Update routes to await these methods. Keep URLs, payloads, validation, and status wording. Replace the session route’s get/diagnostics flow with await store.detail(id).

- [ ] **Step 5: Add cache behavior tests after implementation**

Using injected fake reader/normalizer sessions, verify:

1. Refresh reads each new source once and does not reread unchanged sources for the sidebar.
2. Acquiring A, B, C, touching A, then acquiring D evicts B. A new B acquisition increments only B’s read count, proving capacity three and real LRU order.
3. A changed A fingerprint invalidates compact/full entries; a later detail produces updated metrics/title and a recomputed report.
4. Disappearance removes a session from summaries and makes detail/transcript/diagnostics/evidence unavailable.
5. A transcript and diagnostic page after eviction retain pre-eviction title, report version, finding IDs, attention summary, and evidence source ranges.

Do not depend on the user’s Codex directory.

- [ ] **Step 6: Verify**

    npm test
    npm run build
    git diff --check

- [ ] **Step 7: Commit Task 2**

    git add src/server/session-store.ts src/server/session-store.test.ts src/server/http-handler.ts src/server/http-handler.test.ts
    git commit -m "perf: bound retained Codex traces"

### Task 3: Verify endpoints, measure memory, and document behavior

**Files:**

- Modify: src/server/http-handler.test.ts
- Modify: README.md
- Modify: docs/reviews/2026-08-21-functional-mvp-review.md

**Interfaces:**

- Consumes unchanged sessions, session-detail, transcript, diagnostics, and evidence routes.
- Produces documented three-session LRU behavior and a privacy-safe memory calibration record.

- [ ] **Step 1: Add endpoint cache-miss coverage after implementation**

Exercise an evicted session through the public routes in this order:

    GET /api/sessions
    GET /api/session?id=evicted
    GET /api/transcript?id=evicted&page=1&pageSize=10
    GET /api/diagnostics?id=evicted&page=1&pageSize=10
    GET /api/evidence?id=evicted&sourcePath=...&startRow=0&endRow=0

Assert existing status/payload shapes and exact source-range evidence. Assert an evidence path not listed in the compact entry returns 404.

- [ ] **Step 2: Run complete automated verification**

    npm run verify
    git diff --check
    git status --short

- [ ] **Step 3: Perform real-session checks**

Using existing local history, record only counts/measurements (never prompt text, tool output, raw rows, or sensitive paths):

1. Open a session twice; confirm the second detail/transcript/diagnostics visit does not reparse it.
2. Open three sessions, revisit the first, open a fourth, then reopen the LRU session; verify transcript, finding IDs, and evidence navigation remain correct.
3. Open a large or active session after eviction; verify complete context history, warnings, and findings.
4. Measure the process bound to port 4173 before and after the same 44-session scan with Get-Process WorkingSet64 and PrivateMemorySize64. Restart the development server once before the after measurement so old V8 reservation is not confused with retained live objects.

- [ ] **Step 4: Document the result**

Add this concise README section:

    ### Memory behavior

    Harness Trace retains compact indexes for discovered sessions and at most three full traces in memory. Opening an older session can briefly reparse its local JSONL source; it never changes the trace, detector rules, or recorded findings.

Add a Slice E — Memory calibration record with corpus count, before/after values, route checks, and observed cache-miss latency in the review file. Use sanitized IDs/counts only.

- [ ] **Step 5: Commit Task 3**

    git add src/server/http-handler.test.ts README.md docs/reviews/2026-08-21-functional-mvp-review.md
    git commit -m "docs: record bounded cache verification"

## Human Review Gate — Bounded Cache

Before accepting the optimization, review:

- Every session remains listed and attention ranking is unchanged after refresh.
- Recent sessions remain responsive; cache-miss sessions load correct complete data rather than stale/partial data.
- Transcript, findings, and raw evidence of evicted sessions match their trace sources.
- Raw inspector rejects unknown source paths and remains read-only.
- Measured working set/private memory and cache-miss tradeoffs are acceptable.

Record **Accept** or exact revisions in docs/reviews/2026-08-21-functional-mvp-review.md. Commit the review decision only after explicit user acceptance:

    git add docs/reviews/2026-08-21-functional-mvp-review.md
    git commit -m "docs: accept bounded trace cache"

## Plan Self-Review

- **Spec coverage:** Tasks 1–2 implement compact indexing, a three-entry full LRU, fingerprint invalidation, exact reparse, on-demand raw evidence, and stable endpoints. Task 3 verifies behavior and records memory measurements.
- **Diagnostic accuracy:** Both compact attention and full findings still use the same normalizer and detector registry. No threshold or semantic behavior changes.
- **Memory scope:** All retained physical/full session caches are removed. Evidence file data is temporary and no database/dependency is introduced.
- **Placeholder scan:** Each task has named files, interfaces, exact checks, and commands; no deferred implementation placeholders remain.
- **Type consistency:** Cache entry types are private. Public APIs continue returning existing detail, transcript, diagnostics, and evidence response DTOs.
