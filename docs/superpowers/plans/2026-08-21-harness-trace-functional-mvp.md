# Harness Trace Functional MVP Implementation Plan

> **For agentic workers:** Execute this plan directly in the current workspace, task by task. Stop at every human review gate. This project does not use TDD; implement each focused slice first, then add and run proportionate verification. Do not dispatch subagents unless the user explicitly requests them.

**Goal:** Turn the completed Codex trace viewer into a responsive, deterministic session investigator with suspicious-session ranking, evidence-backed findings, and direct navigation to supporting trace events.

**Architecture:** Split the oversized session response into lightweight summaries, a transcript-free detail response, server-side transcript pages, and on-demand evidence. Add a pure diagnostic registry over normalized `TraceSession` values, cache reports by session and detector version, and expose compact attention summaries separately from full findings. Integrate diagnostics into the existing React session workflow without a database, second harness abstraction, or separate analytics application.

**Tech Stack:** Node.js 20.19+, TypeScript 7, React 19, Vite 8, Node's built-in test runner through `tsx`, and the existing local JSONL reader/normalizer.

**Spec:** `docs/superpowers/specs/2026-08-21-harness-trace-functional-mvp-design.md`

## Global Constraints

- Codex-only, local, and read-only; never modify Codex history or a user's source repository.
- Keep normalized traces and diagnostics in memory. Add SQLite only after measured evidence and a separate human decision.
- Never copy source code from agent-profiler or AgentTrace and do not create a reference-code folder.
- Use deterministic findings only; no model-generated diagnosis or remediation.
- Keep severity and confidence independent and preserve exact normalized-entity and raw-row provenance.
- Display **No diagnostic findings**, never a claim that a session is healthy.
- Preserve both themes, Markdown Preview/Source, transcript role structure, raw evidence, and adjustable turns-per-page.
- Implement first, then add focused checks and perform real-session verification; do not use TDD.
- Commit after each accepted task. Do not cross a human gate without explicit acceptance.

## File Map

- Create `src/shared/diagnostics.ts` for the public diagnostic contract.
- Modify `src/shared/trace.ts` for per-session versions, slim detail/chart DTOs, and transcript query/page DTOs.
- Modify `src/server/session-store.ts` for logical-session caching, transcript queries, detail DTOs, and diagnostic caching.
- Create `src/server/transcript-query.ts` for server-side grouping, search, filtering, focus, and pagination.
- Modify `src/server/http-handler.ts` for split detail/transcript/evidence endpoints.
- Create `src/server/diagnostics/contracts.ts`, `helpers.ts`, `score.ts`, `registry.ts`, and one file per detector.
- Modify `src/ui/hooks/useSessions.ts` to separate summary, detail, and transcript fetching.
- Modify `src/ui/App.tsx`, `SessionList.tsx`, `SessionDetail.tsx`, and `Transcript.tsx` to consume the new contracts.
- Create `src/ui/components/NeedsAttention.tsx` and `FindingsPanel.tsx`.
- Modify `src/ui/styles.css`, `package.json`, and `README.md`.
- Create focused server tests and `docs/reviews/2026-08-21-functional-mvp-review.md`.

---

## Slice A — Performance Foundation

### Task 1: Add slim contracts and stable logical-session versions

**Files:**
- Create: `src/shared/diagnostics.ts`
- Modify: `src/shared/trace.ts`
- Modify: `src/server/session-store.ts`
- Modify: `src/server/session-store.test.ts`

**Interfaces:**
- Produces the complete public diagnostic contract plus `emptyDiagnosticReport(sessionId)`.
- Produces `SessionDetail`, `ContextPoint`, `ToolUsageSummary`, `TranscriptQuery`, `TranscriptTurn`, and `TranscriptPageResponse`.
- Produces `SessionSummary.sessionVersion`, `SessionsResponse.attentionSessionIds`, and `SessionStore.getVersion(sessionId)`.
- Preserves `TraceSession` as the complete internal representation.

- [ ] **Step 1: Add the complete shared diagnostic contract and empty report**

Create `src/shared/diagnostics.ts`:

```ts
import type { SourceRange } from "./trace.js";

export type DiagnosticSeverity = "information" | "warning" | "critical";
export type DiagnosticConfidence = "low" | "medium" | "high";
export type DiagnosticCoverageStatus = "supported" | "limited" | "unavailable";
export type AttentionLevel = "watch" | "elevated" | "high" | "urgent";

export interface AttentionSummary {
  score: number;
  level: AttentionLevel | null;
  findingCount: number;
  highestSeverity: DiagnosticSeverity | null;
  leadingFindingTitle: string | null;
}

export interface DiagnosticEvidence {
  id: string;
  kind: "turn" | "inference" | "tool" | "raw";
  summary: string;
  sessionId: string;
  turnId: string | null;
  inferenceId: string | null;
  toolSpanId: string | null;
  inferenceOrdinal: number | null;
  source: SourceRange;
  measurements: Record<string, number | string | boolean | null>;
}

export interface DiagnosticFinding {
  id: string;
  detectorId: string;
  detectorVersion: number;
  severity: DiagnosticSeverity;
  confidence: DiagnosticConfidence;
  title: string;
  explanation: string;
  observed: { value: number; unit: string };
  threshold: { operator: ">="; value: number; unit: string };
  remediation: string;
  evidence: DiagnosticEvidence[];
}

export interface DetectorCoverage {
  detectorId: string;
  detectorVersion: number;
  status: DiagnosticCoverageStatus;
  explanation: string | null;
}

export interface DiagnosticReport {
  sessionId: string;
  reportVersion: string;
  coverage: DetectorCoverage[];
  findings: DiagnosticFinding[];
  attention: AttentionSummary;
}

export function emptyDiagnosticReport(sessionId: string): DiagnosticReport;
```

`emptyDiagnosticReport` returns an empty coverage/findings list and the zero-valued attention summary. It lets Slice A compile and serve a stable detail contract before detectors are registered.

Add public DTOs to `src/shared/trace.ts`:

```ts
export interface ContextPoint {
  inferenceId: string;
  turnId: string;
  ordinal: number;
  tokens: number;
  source: SourceRange;
}

export interface ToolUsageSummary { name: string; count: number }

export interface TranscriptQuery {
  query: string;
  kinds: TranscriptEntryKind[];
  failedToolsOnly: boolean;
  page: number;
  pageSize: 10 | 25 | 50 | 100;
  focusTurnId: string | null;
}
```

Define `SessionDetail` explicitly rather than spreading `TraceSession`; it contains metadata, metrics, warnings, `turnCount`, `contextSeries`, `toolUsage`, `sessionVersion`, and `diagnostics: DiagnosticReport`, but never `turns`, `transcript`, or `rawRecords`.

- [ ] **Step 2: Cache merged conversations by physical rollout fingerprint**

Add:

```ts
interface ConversationCacheEntry {
  version: string;
  session: TraceSession;
}

private conversationCache = new Map<string, ConversationCacheEntry>();

getVersion(sessionId: string): string | undefined {
  return this.conversationCache.get(sessionId)?.version;
}
```

Build the version from sorted `traceId`, `mtimeMs`, and `sizeBytes`. Reuse the merged `TraceSession` object when unchanged and remove entries when a logical session disappears.

- [ ] **Step 3: Attach version and empty attention to every summary**

Extend `SessionSummary` with `sessionVersion` and `attention`. Add `attentionSessionIds: string[]` to `SessionsResponse`; it is empty until Slice B. Until Slice B use:

```ts
const NO_ATTENTION: AttentionSummary = {
  score: 0,
  level: null,
  findingCount: 0,
  highestSeverity: null,
  leadingFindingTitle: null,
};
```

- [ ] **Step 4: Add verification after implementation**

Add store checks for unchanged logical object identity/version, one changed conversation version, removed conversations, and summary payloads containing no transcript/raw records.

```powershell
npm test
npm run typecheck
```

- [ ] **Step 5: Commit Task 1**

```powershell
git add src/shared/diagnostics.ts src/shared/trace.ts src/server/session-store.ts src/server/session-store.test.ts
git commit -m "perf: version logical session summaries"
```

### Task 2: Move transcript search, filtering, and pagination to the server

**Files:**
- Create: `src/server/transcript-query.ts`
- Create: `src/server/transcript-query.test.ts`
- Modify: `src/shared/trace.ts`
- Modify: `src/server/session-store.ts`

**Interfaces:**
- Produces `queryTranscript(session: TraceSession, query: TranscriptQuery): Omit<TranscriptPageResponse, "sessionVersion">`.
- Produces `SessionStore.transcript(sessionId, query)`.

- [ ] **Step 1: Define the transcript page contract**

```ts
export interface TranscriptTurn {
  id: string;
  ordinal: number;
  prompt: string;
  durationMs: number | null;
  tokens: TokenUsage;
  toolCount: number;
  errorCount: number;
  model: string | null;
  operator: TranscriptEntry | null;
  final: TranscriptEntry | null;
  entries: TranscriptEntry[];
}

export interface TranscriptPageResponse {
  sessionId: string;
  sessionVersion: string;
  page: number;
  pageSize: TranscriptQuery["pageSize"];
  pageCount: number;
  totalTurns: number;
  totalEntries: number;
  turns: TranscriptTurn[];
}
```

- [ ] **Step 2: Extract current grouping and matching semantics**

Move turn grouping and search fields from `Transcript.tsx` into pure server functions. Apply search and filters before pagination. Without filters include User, all Inner Work, and Codex; with filters return only matching event kinds.

When `focusTurnId` is present, compute its page:

```ts
const focusIndex = filteredTurns.findIndex((turn) => turn.id === query.focusTurnId);
const requestedPage = focusIndex >= 0
  ? Math.floor(focusIndex / query.pageSize) + 1
  : query.page;
```

Clamp page and page size. Search label, preview, content, model, tool name, input, and output. `totalTurns` and `totalEntries` count the filtered result before pagination, not the complete unfiltered session.

- [ ] **Step 3: Expose the query through the store**

```ts
transcript(sessionId: string, query: TranscriptQuery): TranscriptPageResponse | undefined {
  const session = this.conversations.get(sessionId);
  const sessionVersion = this.getVersion(sessionId);
  return session && sessionVersion
    ? { ...queryTranscript(session, query), sessionVersion }
    : undefined;
}
```

- [ ] **Step 4: Verify after implementation**

Cover session-wide search before pagination, failed-tools filtering without unrelated events, a focused turn beyond page one, and out-of-range page clamping.

```powershell
npm test
npm run typecheck
```

- [ ] **Step 5: Commit Task 2**

```powershell
git add src/shared/trace.ts src/server/transcript-query.ts src/server/transcript-query.test.ts src/server/session-store.ts
git commit -m "perf: page transcripts on the server"
```

### Task 3: Split endpoints and update client fetching

**Files:**
- Modify: `src/server/http-handler.ts`
- Create: `src/server/http-handler.test.ts`
- Modify: `src/ui/hooks/useSessions.ts`
- Modify: `src/ui/components/Transcript.tsx`
- Modify: `src/ui/components/SessionDetail.tsx`
- Modify: `src/ui/App.tsx`
- Modify: `package.json`
- Create: `docs/reviews/2026-08-21-functional-mvp-review.md`

**Interfaces:**
- Produces transcript-free `GET /api/session?id=...`.
- Produces `GET /api/transcript` with query, kinds, failed-only, page, page size, and focus-turn parameters.
- Produces `useTranscript(sessionId, sessionVersion, controls)`.

- [ ] **Step 1: Replace the spread-based detail mapper**

Export `toSessionDetail(session, sessionVersion, diagnostics)`. Populate each allowed field explicitly, flatten inference tokens into `contextSeries`, and aggregate tool counts into `toolUsage`. Pass `emptyDiagnosticReport(session.id)` until Task 4 wires the registry. Never spread `TraceSession` into the response.

- [ ] **Step 2: Validate transcript parameters**

Export `parseTranscriptQuery(url)`. Accept only known entry kinds, page sizes `10|25|50|100`, positive pages, and Boolean failed-only values. Return 400 for invalid parameters and 404 for missing sessions.

- [ ] **Step 3: Add `useTranscript` and simplify `Transcript`**

The summary hook stores and returns `attentionSessionIds` alongside chronological `sessions`. The transcript hook owns query, kind filters, failed-only state, page, page size, loading, and error. Debounce text search by 150 ms, abort superseded requests, and keep the prior page visible during refresh. `Transcript` renders returned `TranscriptTurn[]` and no longer derives/searches the entire session.

- [ ] **Step 4: Refresh detail only for the selected session version**

```ts
const selectedSummary = sessions.find((session) => session.id === selectedId) ?? null;
const detail = useSessionDetail(selectedId, selectedSummary?.sessionVersion ?? null);
```

Preserve matching detail content during background refresh; show a full loading screen only when no detail exists for the selected ID.

- [ ] **Step 5: Add checks after implementation**

Verify detail excludes transcript/turns/raw records, transcript parsing rejects unknown kinds/page sizes, and focused queries normalize correctly. Set the test script to:

```json
"test": "tsx --test src/server/codex/reader.test.ts src/server/codex/normalize.test.ts src/server/session-store.test.ts src/server/transcript-query.test.ts src/server/http-handler.test.ts"
```

- [ ] **Step 6: Measure the payload boundary**

With the dev server running:

```powershell
$htSessions = Invoke-RestMethod 'http://127.0.0.1:4173/api/sessions'
$htId = [uri]::EscapeDataString($htSessions.sessions[0].id)
$htDetail = Invoke-WebRequest "http://127.0.0.1:4173/api/session?id=$htId"
[pscustomobject]@{ DetailBytes = $htDetail.RawContentLength; HasTranscript = $htDetail.Content.Contains('"transcript"') }
```

Expected: `HasTranscript` is `False` and detail size is materially below the previously observed roughly 15 MB.

```powershell
npm run build
git diff --check
```

- [ ] **Step 7: Commit Task 3**

Create the review record with headings for Gates A–E and detector calibration. Set each gate's initial status to **Pending human review**; do not include trace content.

```powershell
git add src/server/http-handler.ts src/server/http-handler.test.ts src/ui/hooks/useSessions.ts src/ui/components/Transcript.tsx src/ui/components/SessionDetail.tsx src/ui/App.tsx package.json docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "perf: split session and transcript loading"
```

## Human Review Gate A — Performance Foundation

Stop and review a small and a very large real session in both themes. Session switching and expansion must be responsive; polling must not show frequent full-page loading; server-side search and every existing filter must work across pages; adjustable page size, arrows, and typed navigation must work; User/Inner Work/Codex, Markdown Preview/Source, and raw evidence must remain intact; an active append must refresh without losing selection.

Record results under **Gate A** in `docs/reviews/2026-08-21-functional-mvp-review.md`. Proceed only after explicit acceptance.

After the reviewer accepts:

```powershell
git add docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "docs: record performance review gate"
```

---

## Slice B — Diagnostic Foundation

### Task 4: Add diagnostic helpers, scoring, registry, and cache

**Files:**
- Modify: `src/shared/diagnostics.ts`
- Create: `src/server/diagnostics/contracts.ts`
- Create: `src/server/diagnostics/helpers.ts`
- Create: `src/server/diagnostics/score.ts`
- Create: `src/server/diagnostics/registry.ts`
- Create: `src/server/diagnostics/diagnostics.test.ts`
- Modify: `src/server/session-store.ts`

**Interfaces:**
- Produces `Detector`, `runDiagnostics(session)`, `scoreFindings(findings)`, canonicalization/fingerprint helpers, and `SessionStore.diagnostics(sessionId)`.

- [ ] **Step 1: Define the internal detector result contract**

```ts
export interface DetectorResult {
  coverage: DetectorCoverage;
  findings: DiagnosticFinding[];
}
```

Import the public evidence, finding, coverage, and report types from `src/shared/diagnostics.ts`; do not duplicate them in the server layer.

- [ ] **Step 2: Implement canonicalization and stable fingerprints**

Use SHA-256 from `node:crypto`. Recursively sort JSON object keys. For non-JSON strings, normalize line endings and trailing whitespace without changing meaningful content.

```ts
export function canonicalizeToolInput(value: string): string;
export function canonicalizeTarget(tool: ToolSpan): string | null;
export function fingerprint(value: string | null): string | null;
```

- [ ] **Step 3: Implement the approved score exactly**

Use base weights `1/4/9`, confidence multipliers `.4/.75/1`, one highest finding per detector, cap 20, then `Math.ceil` the total so every finding contributes at least one integer point. Use ranges watch `1–4`, elevated `5–9`, high `10–14`, urgent `15–20`. Sort findings by severity, confidence, magnitude above threshold, then stable ID.

- [ ] **Step 4: Implement isolated detector execution**

```ts
export interface Detector {
  id: string;
  version: number;
  run(session: TraceSession): DetectorResult;
}

export function runDiagnostics(
  session: TraceSession,
  detectors: readonly Detector[] = INITIAL_DETECTORS,
): DiagnosticReport;
```

Catch errors per detector and emit unavailable coverage with a concise message; never expose a stack trace in the report.

`INITIAL_DETECTORS` is an empty typed array in Task 4 so this slice compiles. Tasks 5–8 append each implemented detector to the registry.

- [ ] **Step 5: Cache reports by session version and detector manifest**

Use:

```ts
const reportKey = `${sessionVersion}:${detectors.map(({ id, version }) => `${id}@${version}`).join(",")}`;
```

Recompute only for the changed logical session. Put compact attention on summaries and full reports on details. Populate `SessionsResponse.attentionSessionIds` by score descending, highest severity, activity time descending, then stable session ID; keep `sessions` itself in chronological order for repository browsing.

- [ ] **Step 6: Verify after implementation**

Cover stable fingerprints, key-order-independent JSON, exact score levels, one contribution per detector, deterministic sorting, and isolated detector failure.

```powershell
npm test
npm run typecheck
```

Update the test script to append `src/server/diagnostics/diagnostics.test.ts` to the explicit file list established in Task 3.

- [ ] **Step 7: Commit Task 4**

```powershell
git add src/shared/diagnostics.ts src/server/diagnostics src/server/session-store.ts src/server/session-store.test.ts package.json
git commit -m "feat: add deterministic diagnostic registry"
```

### Task 5: Implement repeated failure and retry findings

**Files:**
- Create: `src/server/diagnostics/detectors/repeated-failure.ts`
- Modify: `src/server/diagnostics/registry.ts`
- Modify: `src/server/diagnostics/diagnostics.test.ts`

**Interfaces:**
- Produces `repeatedFailureDetector`, ID `repeated-tool-failure`, version `1`.

- [ ] **Step 1: Implement consecutive grouping and confidence**

Flatten tools in turn/inference order. Group consecutive matching failures by normalized tool name, and exact retries by canonical input plus output fingerprint. Stop a group when a nonmatching tool intervenes.

```ts
const WARNING_COUNT = 3;
const CRITICAL_COUNT = 5;
```

Use high confidence for identical canonical inputs and outputs, medium for the same tool repeatedly failing with changed input, and low only when result content is absent but status remains error.

- [ ] **Step 2: Emit precise evidence and wording**

Include every participating tool span and raw range. Use **Repeated identical tool call** or **Repeated tool failure**; never label changed-input attempts identical.

- [ ] **Step 3: Verify after implementation**

Cover two calls/no finding, three/warning, five/critical, changed-input medium confidence, an intervening success, and stable evidence IDs.

```powershell
npm test
npm run typecheck
```

- [ ] **Step 4: Commit Task 5**

```powershell
git add src/server/diagnostics/detectors/repeated-failure.ts src/server/diagnostics/registry.ts src/server/diagnostics/diagnostics.test.ts
git commit -m "feat: detect repeated tool failures"
```

### Task 6: Implement slow and incomplete operation findings

**Files:**
- Create: `src/server/diagnostics/detectors/slow-operation.ts`
- Modify: `src/server/diagnostics/registry.ts`
- Modify: `src/server/diagnostics/diagnostics.test.ts`
- Modify: `src/server/http-handler.ts`

**Interfaces:**
- Produces `slowOperationDetector`, ID `slow-or-incomplete-tool`, version `1`.

- [ ] **Step 1: Implement duration and boundary rules**

```ts
const WARNING_MS = 30_000;
const CRITICAL_MS = 120_000;
```

Use `ToolSpan.durationMs`. For `status === "missing"`, emit nothing while its turn/session is running. For a completed or aborted boundary, measure to turn end, falling back to session end; warn below 120 seconds and mark critical at or above it.

- [ ] **Step 2: Report partial timestamp coverage**

Allow measured spans to produce findings while returning limited coverage when other spans lack timestamps. State how many spans were unmeasurable.

- [ ] **Step 3: Verify after implementation**

Cover 29.999, 30, and 120 seconds; missing result in running and completed turns; absent timestamps; and detail/summary diagnostic separation.

```powershell
npm test
npm run build
git diff --check
```

- [ ] **Step 4: Commit Task 6**

```powershell
git add src/server/diagnostics/detectors/slow-operation.ts src/server/diagnostics/registry.ts src/server/diagnostics/diagnostics.test.ts src/server/http-handler.ts
git commit -m "feat: detect slow and incomplete tools"
```

## Human Review Gate B — Diagnostic Foundation

Stop and inspect repeated-failure and slow/incomplete findings in real sessions. Confirm every measurement against raw rows, confirm active calls are not falsely incomplete, confirm severity differs from confidence, confirm observational wording, and confirm detector failure isolation.

Record results under **Gate B**. Proceed only after explicit acceptance.

After acceptance, commit the updated review record:

```powershell
git add docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "docs: record diagnostic foundation gate"
```

---

## Slice C — Complete Initial Detector Set

### Task 7: Implement large-output and context-pressure detectors

**Files:**
- Create: `src/server/diagnostics/detectors/large-output.ts`
- Create: `src/server/diagnostics/detectors/context-pressure.ts`
- Modify: `src/server/diagnostics/registry.ts`
- Modify: `src/server/diagnostics/diagnostics.test.ts`

**Interfaces:**
- Produces `large-tool-output@1` and `context-pressure@1`.

- [ ] **Step 1: Implement output-size thresholds**

```ts
const WARNING_BYTES = 10 * 1024;
const CRITICAL_BYTES = 50 * 1024;
```

Use `ToolSpan.outputBytes` only. Use high confidence for measured bytes and unavailable coverage when no spans have usable sizes. Say the output **may increase context pressure**, never that it was unnecessary.

- [ ] **Step 2: Implement recorded context utilization**

```ts
const utilization = (inference.tokens.input + inference.tokens.cachedInput) / contextWindowTokens;
```

Warn at `>= .75`, critical at `>= .90`. Primary evidence is the highest-utilization inference; include peers at the same severity. Return unavailable coverage when the recorded window is absent; never guess from model name.

- [ ] **Step 3: Verify and commit**

Cover immediately below/at/above each threshold, missing sizes/window, and exact inference IDs/ordinals.

```powershell
npm test
npm run typecheck
git add src/server/diagnostics/detectors/large-output.ts src/server/diagnostics/detectors/context-pressure.ts src/server/diagnostics/registry.ts src/server/diagnostics/diagnostics.test.ts
git commit -m "feat: detect large outputs and context pressure"
```

### Task 8: Implement repeated-wait and unchanged-read detectors

**Files:**
- Create: `src/server/diagnostics/detectors/repeated-wait.ts`
- Create: `src/server/diagnostics/detectors/unchanged-read.ts`
- Modify: `src/server/diagnostics/helpers.ts`
- Modify: `src/server/diagnostics/registry.ts`
- Modify: `src/server/diagnostics/diagnostics.test.ts`

**Interfaces:**
- Produces `repeated-wait@1`, `repeated-unchanged-read@1`, and `classifyTool(tool)`.

- [ ] **Step 1: Define narrow tool classifications**

```ts
export function classifyTool(tool: ToolSpan): "wait" | "read" | "other";
```

Use known normalized tool names and parsed executable/arguments. Ambiguous shell text remains `other`; broad substring matching is prohibited.

- [ ] **Step 2: Implement repeated waits**

Within one turn, warn on three consecutive wait-like calls and mark critical on five. Matching output/progress fingerprints are high confidence; missing/incomparable progress limits coverage and lowers confidence. Say **without observable progress**.

- [ ] **Step 3: Implement repeated unchanged reads**

Within one turn, group by canonical target and identical output fingerprint. Warn at three and mark critical at five. Ignore calls missing either value. Use **Repeated unchanged read**, never **unnecessary read**.

- [ ] **Step 4: Verify and commit**

Cover classification false positives, sequences split by state-changing tools, threshold boundaries, changed outputs, different targets, missing outputs, and exact evidence rows.

```powershell
npm test
npm run build
git diff --check
git add src/server/diagnostics/detectors/repeated-wait.ts src/server/diagnostics/detectors/unchanged-read.ts src/server/diagnostics/helpers.ts src/server/diagnostics/registry.ts src/server/diagnostics/diagnostics.test.ts
git commit -m "feat: detect repeated waits and unchanged reads"
```

## Human Review Gate C — Initial Detector Set

Stop and review all six detectors on known normal and inefficient sessions. Record false positives and missed patterns; confirm visible thresholds; confirm unavailable context never invents a model window; confirm cautious language; and compare normalized measurements with raw evidence.

Record results under **Gate C**. Any threshold change increments that detector's version and updates its checks before proceeding.

After acceptance, commit the updated review record:

```powershell
git add docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "docs: record detector review gate"
```

---

## Slice D — Investigation Interface

### Task 9: Add Needs Attention landing and sidebar navigation

**Files:**
- Create: `src/ui/components/NeedsAttention.tsx`
- Modify: `src/ui/components/SessionList.tsx`
- Modify: `src/ui/App.tsx`
- Modify: `src/ui/styles.css`

**Interfaces:**
- Produces `NeedsAttention({ sessions, onSelect })` and `SessionList.onShowAttention`.

- [ ] **Step 1: Add explicit view state**

```ts
type AppView =
  | { kind: "attention" }
  | { kind: "session"; sessionId: string };
```

Default to attention. A removed selected session returns to attention with the existing notice. Repository selection opens a session.

- [ ] **Step 2: Implement deterministic landing filters**

Map `SessionsResponse.attentionSessionIds` to summaries, then filter by repository, minimum severity, and `24h|7d|30d|all`. Preserve that server ranking. Display title, repository, attention level, highest severity, finding count, leading finding, and activity time.

- [ ] **Step 3: Add a compact top-five sidebar group**

Place **Needs Attention** above projects with five ranked entries and **View all**. Do not auto-expand projects or change their Show More behavior.

- [ ] **Step 4: Style and verify after implementation**

Use current variables and readable text sizes. Give severity/attention distinct icon and text treatment in both themes; never show a health percentage.

```powershell
npm run build
git diff --check
```

Manually check empty findings, unavailable sessions, every filter, View all, repository browsing, keyboard focus, and light/dark contrast.

- [ ] **Step 5: Commit Task 9**

```powershell
git add src/ui/components/NeedsAttention.tsx src/ui/components/SessionList.tsx src/ui/App.tsx src/ui/styles.css
git commit -m "feat: add needs attention navigation"
```

### Task 10: Add the session findings panel

**Files:**
- Create: `src/ui/components/FindingsPanel.tsx`
- Modify: `src/ui/components/SessionDetail.tsx`
- Modify: `src/ui/styles.css`

**Interfaces:**
- Produces `FindingsPanel({ report, onFocusEvidence })`.

- [ ] **Step 1: Render compact findings before charts**

Each row shows severity, title, observed value/unit versus threshold, confidence, and concise remediation. Use server report order; do not rescore in React.

- [ ] **Step 2: Add expanded diagnostic details**

Expanded rows show explanation, detector ID/version, coverage caveat, and one action per evidence reference. Use semantic `<details>` and the application's readable minimum text size.

- [ ] **Step 3: Render precise empty states**

- All coverage supported, no findings: **No diagnostic findings**.
- Any limited/unavailable coverage, no findings: **No findings from available diagnostics**, followed by concise coverage disclosure.
- Detector errors remain inside the panel and never replace the session screen.

- [ ] **Step 4: Verify and commit**

```powershell
npm run build
git diff --check
git add src/ui/components/FindingsPanel.tsx src/ui/components/SessionDetail.tsx src/ui/styles.css
git commit -m "feat: show evidence-backed session findings"
```

### Task 11: Navigate findings to transcript and chart evidence

**Files:**
- Modify: `src/ui/components/FindingsPanel.tsx`
- Modify: `src/ui/components/SessionDetail.tsx`
- Modify: `src/ui/components/Transcript.tsx`
- Modify: `src/ui/hooks/useSessions.ts`
- Modify: `src/ui/styles.css`

**Interfaces:**
- Produces shared UI state `EvidenceFocus`.

- [ ] **Step 1: Add controlled evidence focus**

```ts
interface EvidenceFocus {
  turnId: string | null;
  entityId: string;
  inferenceId: string | null;
}
```

Selecting evidence clears query, kind filters, and failed-only mode; preserves page size; and sends `focusTurnId` so the server returns the target page.

- [ ] **Step 2: Reveal and highlight transcript entities**

Add `data-entity-id` and `data-turn-id`. After render, find the target, open ancestor Inner Work and target event `<details>`, call `scrollIntoView({ block: "center", behavior: "smooth" })`, and apply `.is-evidence-focus` for 1.8 seconds. Cancel the timer on unmount or new focus.

- [ ] **Step 3: Focus exact chart inferences**

Use inference IDs for context bars instead of array-index identity. Apply a focus ring when evidence contains an inference ID. Scroll the chart into view only when the primary evidence is an inference.

- [ ] **Step 4: Preserve the existing raw inspector**

Focused entries continue to call `/api/evidence`. Raw source from a finding opens the existing `RawInspector`; do not add a second evidence UI.

- [ ] **Step 5: Verify and commit**

Manually test page 1, a later page, evidence hidden by every filter, collapsed Inner Work, first/last chart bars, and multiple references.

```powershell
npm run build
npm test
git diff --check
git add src/ui/components/FindingsPanel.tsx src/ui/components/SessionDetail.tsx src/ui/components/Transcript.tsx src/ui/hooks/useSessions.ts src/ui/styles.css
git commit -m "feat: navigate findings to trace evidence"
```

## Human Review Gate D — Investigation Interface

Stop and investigate several sessions from Needs Attention. The leading problem must be understandable without raw evidence; sidebar diagnostics must not obstruct project browsing; evidence actions must reach the correct page/event/chart; both themes must remain readable; and no-findings/partial-coverage language must remain precise.

Record results under **Gate D**. Proceed only after explicit acceptance.

After acceptance, commit the updated review record:

```powershell
git add docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "docs: record investigation interface gate"
```

---

## Slice E — Calibration and Acceptance

### Task 12: Calibrate, document limitations, and complete MVP review

**Files:**
- Modify: `src/server/diagnostics/detectors/*.ts` only when review evidence justifies a change
- Modify: `src/server/diagnostics/diagnostics.test.ts`
- Modify: `README.md`
- Modify: `docs/reviews/2026-08-21-functional-mvp-review.md`

**Interfaces:**
- Produces final versioned detector constants, documented limitations, and review evidence.

- [ ] **Step 1: Complete the privacy-safe review record created in Task 3**

```md
# Functional MVP Review

## Gate A — Performance
- Decision:
- Sessions reviewed:
- Measurements:
- Required revisions:

## Gate B — Diagnostic Foundation
## Gate C — Initial Detector Set
## Gate D — Investigation Interface
## Gate E — MVP Acceptance

## Detector Calibration
| Detector | Version | False positives | Missed patterns | Decision |
|---|---:|---:|---:|---|
```

Record sanitized labels or IDs, counts, timing, and decisions. Do not paste prompts, tool output, sensitive paths, or raw JSONL.

- [ ] **Step 2: Review at least ten varied sessions**

Include normal and inefficient runs, small and large histories, completed and active sessions, and missing-data cases. Confirm every sampled finding against normalized measurement and raw provenance.

- [ ] **Step 3: Apply only evidence-backed calibration**

For each changed threshold or semantic rule: record the motivating false positive/miss, increment detector version, update the named constant, update a focused fixture, and rerun verification.

- [ ] **Step 4: Time three investigations**

Start at Needs Attention and stop at a credible evidence-backed explanation. Record duration. Acceptance requires all three under one minute.

- [ ] **Step 5: Update README**

Document six detectors, attention-not-health, evidence navigation, read-only/local behavior, server-side transcript paging, coverage gaps, and the deferred timeline. Keep AI diagnosis, trends, baselines, exports, other harnesses, and SQLite excluded/deferred.

- [ ] **Step 6: Run final verification**

```powershell
npm run verify
git diff --check
git status --short
```

Expected: all checks pass, both TypeScript builds succeed, the production UI/server build succeeds, diff check is clean, and status shows only intended final calibration/documentation changes.

- [ ] **Step 7: Commit calibration readiness**

```powershell
git add src/server/diagnostics README.md docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "feat: calibrate functional MVP diagnostics"
```

## Human Review Gate E — Functional MVP Acceptance

Record exactly one decision:

- **Accept:** Functional MVP is complete and Phase 2 planning may begin.
- **Revise:** Record exact revisions and repeat affected checks only.
- **Stop:** Preserve the current product without broader work.

Do not plan or implement repository intelligence until explicit acceptance.

After the reviewer records the decision:

```powershell
git add docs/reviews/2026-08-21-functional-mvp-review.md
git commit -m "docs: record functional MVP decision"
```
