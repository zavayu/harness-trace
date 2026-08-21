# Harness Trace Pre-MVP Implementation Plan

> **Execution requirement:** Implement this plan inline in the primary working session. Do not use subagent-driven execution or a TDD workflow. Implement each vertical slice first, add focused verification afterward, and stop at every human review gate. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local, read-only Codex trace viewer that discovers real sessions, reconstructs turns, inferences, and tool spans, and presents normalized and raw records in the approved basic interface.

**Architecture:** One TypeScript package contains a React/Vite browser interface and a Node.js local server. The server follows `discover → read → normalize → serve`; the UI only consumes typed HTTP responses. Raw JSONL is the source of truth, normalized sessions are cached in memory by file fingerprint, and polling is the only live-update mechanism.

**Tech Stack:** Node.js 20.19+, TypeScript 7, React 19, Vite 8, Node built-in `http`, `fs`, `path`, and `node:test`; plain CSS; npm.

**Spec:** `docs/superpowers/specs/2026-08-20-harness-trace-product-design.md`

**Design:** [Harness Trace — Product Ideation](https://www.figma.com/design/yuEgf2o0HiVQRUint84M0x)

## Global Constraints

- Codex is the only supported source.
- Session files are opened read-only and trace content never leaves the machine.
- No source code is copied from AgentTrace or agent-profiler.
- Do not add SQLite, Electron, Tauri, a router, a state-management library, Tailwind, an adapter registry, OpenTelemetry, authentication, telemetry, or AI-generated analysis.
- The UI never imports `node:*` modules or reads files directly.
- Causality uses turn IDs, call IDs, parent IDs, and JSONL append order; timestamp proximity is never used for pairing.
- Every user-visible ID is deterministic across unchanged refreshes.
- Every normalized entity retains its source row range.
- No TDD: implement the behavior, verify it manually, then add the exact focused regression checks specified here.
- Stop after Tasks 1, 4, and 7 for mandatory human review. Do not begin the next batch without explicit acceptance.

---

## Planned File Structure

| Path | Responsibility |
| --- | --- |
| `package.json` | Scripts, runtime dependencies, and version floors |
| `tsconfig.json` | Shared browser/type-check configuration |
| `tsconfig.server.json` | Node ESM production build |
| `vite.config.ts` | React build plus development API middleware |
| `index.html` | Browser entry document |
| `.gitignore` | Generated and local-only files |
| `src/shared/trace.ts` | Typed API and normalized trace contracts |
| `src/server/codex/discover.ts` | Codex session directory resolution and file discovery |
| `src/server/codex/reader.ts` | Tolerant, read-only JSONL ingestion |
| `src/server/codex/normalize.ts` | Pure Codex record-to-trace reconstruction |
| `src/server/session-store.ts` | In-memory fingerprint cache and session summaries |
| `src/server/http-handler.ts` | Shared JSON API and static-file request handling |
| `src/server/index.ts` | Production local server entry point |
| `src/ui/main.tsx` | React entry point |
| `src/ui/App.tsx` | Application selection and layout state |
| `src/ui/hooks/useSessions.ts` | Five-second session-list polling and detail fetching |
| `src/ui/components/SessionList.tsx` | Searchable recent-session sidebar |
| `src/ui/components/SessionDetail.tsx` | Session metadata and trace hierarchy |
| `src/ui/components/TraceTree.tsx` | Turn, inference, and tool-span rendering |
| `src/ui/components/RawInspector.tsx` | Selected source-row payload rendering |
| `src/ui/styles.css` | Approved dark visual direction and responsive layout |
| `README.md` | Local setup, configuration, commands, and phase limits |

Tests are colocated with the server modules they protect. There are no browser snapshot tests in the pre-MVP.

---

## Batch A — Product Shell

### Task 1: Bootstrap the One-Package Application and Basic UI

**Files:**

- Create: `package.json`
- Create: `tsconfig.json`
- Create: `tsconfig.server.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `.gitignore`
- Create: `src/ui/main.tsx`
- Create: `src/ui/App.tsx`
- Create: `src/ui/styles.css`

**Interfaces:**

- Produces: a Vite development application at `http://127.0.0.1:4173`
- Produces: the initial two-column Harness Trace shell with empty-session guidance
- Consumes: no application modules

- [ ] **Step 1: Initialize version control and the npm package**

Run:

```powershell
git init
npm init -y
npm install react@^19 react-dom@^19
npm install --save-dev typescript@^7 @types/node@^22 @types/react@^19 @types/react-dom@^19 vite@^8 @vitejs/plugin-react@^6 tsx@^4
```

Replace the generated scripts and package metadata with:

```json
{
  "name": "harness-trace",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20.19.0" },
  "scripts": {
    "dev": "vite --host 127.0.0.1 --port 4173",
    "typecheck": "tsc --noEmit",
    "build": "npm run typecheck && vite build"
  }
}
```

Keep the dependency fields written by npm.

- [ ] **Step 2: Add TypeScript and Vite configuration**

Use browser-oriented bundler resolution in `tsconfig.json` and a Node ESM override in `tsconfig.server.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "types": ["vite/client", "node"],
    "noEmit": true
  },
  "include": ["src", "vite.config.ts"]
}
```

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "rootDir": "src",
    "outDir": "dist-server",
    "noEmit": false,
    "declaration": false
  },
  "include": ["src/server/**/*.ts", "src/shared/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
```

Start `vite.config.ts` with React only. Task 4 adds the shared API middleware.

Use this `.gitignore`:

```gitignore
node_modules/
dist/
dist-server/
*.log
.harness-trace-figma-state.json
```

- [ ] **Step 3: Build the basic approved shell**

Create a React layout with:

- A 232-pixel left rail labeled “Harness Trace” and “LOCAL · CODEX”.
- A search input disabled until sessions load.
- An empty main view titled “Select a Codex session”.
- A concise explanation that data is read locally and remains on the machine.
- Graphite/navy surfaces, Geist-compatible system fallbacks, blue selection, amber warnings, and red errors.
- No timeline, metrics cards, findings, or placeholder repository analytics.

The initial `App` has no remote state:

```tsx
export function App() {
  return (
    <div className="app-shell">
      <aside className="session-rail">
        <strong>Harness Trace</strong>
        <span className="local-status">● LOCAL · CODEX</span>
        <label htmlFor="session-search">Sessions</label>
        <input id="session-search" type="search" placeholder="Search sessions" disabled />
      </aside>
      <main className="empty-state">
        <p className="eyebrow">LOCAL TRACE VIEWER</p>
        <h1>Select a Codex session</h1>
        <p>Harness Trace reads local session history without uploading or modifying it.</p>
      </main>
    </div>
  );
}
```

- [ ] **Step 4: Verify the shell before review**

Run:

```powershell
npm run typecheck
npm run build
npm run dev
```

Expected:

- Type checking exits successfully.
- `dist/index.html` is created.
- `http://127.0.0.1:4173` shows the dark two-column shell without console errors.

### Human Review Gate A — Shell Direction

Stop execution and show the running shell to the user. Review only:

- Information density and typography
- Sidebar width and main-panel balance
- Fidelity to the approved visual direction
- Empty-state copy and local-only trust signal

Record **accept**, **revise**, or **stop**. On acceptance, create the first checkpoint:

```powershell
git add -- package.json package-lock.json tsconfig.json tsconfig.server.json vite.config.ts index.html .gitignore src/ui/main.tsx src/ui/App.tsx src/ui/styles.css
git commit -m "chore: establish Harness Trace pre-MVP shell"
```

Do not begin Task 2 without acceptance.

---

## Batch B — Trustworthy Codex Ingestion

### Task 2: Define Trace Contracts and Read Live Codex JSONL

**Files:**

- Create: `src/shared/trace.ts`
- Create: `src/server/codex/discover.ts`
- Create: `src/server/codex/reader.ts`
- Create: `src/server/codex/reader.test.ts`

**Interfaces:**

- Produces: `resolveSessionsRoot(env?: NodeJS.ProcessEnv): string`
- Produces: `discoverSessions(root: string, limit?: number): Promise<CodexSessionFile[]>`
- Produces: `readSessionFile(file: CodexSessionFile): Promise<ReadResult>`
- Produces: shared `RawRecord`, `ParseWarning`, `CodexSessionFile`, and trace types
- Consumes: Node filesystem metadata only; never writes to the discovered paths

- [ ] **Step 1: Define the shared contracts**

Use discriminated, JSON-serializable interfaces. The essential shapes are:

```ts
export type SessionState = 'complete' | 'aborted' | 'running';
export type SupportStatus = 'supported' | 'unknown';

export interface SourceRange {
  sourcePath: string;
  startRow: number;
  endRow: number;
}

export interface ParseWarning {
  row: number;
  code: 'malformed-json' | 'invalid-record';
  message: string;
}

export interface RawRecord extends SourceRange {
  id: string;
  sessionId: string;
  timestamp: string | null;
  type: string;
  payload: unknown;
  supportStatus: SupportStatus;
}

export interface CodexSessionFile {
  sessionId: string;
  path: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface ReadResult {
  records: RawRecord[];
  warnings: ParseWarning[];
  ignoredTrailingFragment: boolean;
}

export interface TokenUsage {
  input: number;
  cachedInput: number;
  output: number;
}

export interface ToolSpan {
  id: string;
  name: string;
  callId: string | null;
  inputSummary: string;
  outputSummary: string | null;
  outputBytes: number | null;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  status: 'ok' | 'error' | 'missing';
  source: SourceRange;
}

export interface Inference {
  id: string;
  ordinal: number;
  model: string | null;
  kind: 'reasoning' | 'message' | 'tool-use' | 'mixed' | 'unknown';
  summary: string;
  tokens: TokenUsage;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  tools: ToolSpan[];
  source: SourceRange;
}

export interface Turn {
  id: string;
  codexTurnId: string;
  prompt: string;
  state: SessionState;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  tokens: TokenUsage;
  inferences: Inference[];
  source: SourceRange;
}

export interface SessionMetrics {
  durationMs: number | null;
  tokens: TokenUsage;
  inferenceCount: number;
  toolCount: number;
}

export interface TraceSession {
  id: string;
  sourcePath: string;
  title: string;
  cwd: string | null;
  state: SessionState;
  startMs: number | null;
  endMs: number | null;
  metrics: SessionMetrics;
  warnings: ParseWarning[];
  turns: Turn[];
  rawRecords: RawRecord[];
}

export interface SessionSummary {
  id: string;
  sourcePath: string;
  title: string;
  cwd: string | null;
  state: SessionState | 'unavailable';
  startMs: number | null;
  mtimeMs: number;
  metrics: SessionMetrics | null;
  warningCount: number;
  error: string | null;
}

export interface SessionsResponse {
  version: string;
  sessions: SessionSummary[];
}

export interface SessionResponse {
  session: TraceSession;
}
```

- [ ] **Step 2: Implement deterministic discovery**

`resolveSessionsRoot` uses this exact precedence:

1. `HARNESS_TRACE_SESSIONS_DIR`
2. `${CODEX_HOME}/sessions`
3. `${homedir()}/.codex/sessions`

`discoverSessions` recursively walks the `YYYY/MM/DD` tree, accepts files matching `rollout-*.jsonl`, derives a UUID from the final 36 filename characters when present, and otherwise uses `createHash('sha256').update(relative(root, path)).digest('hex').slice(0, 24)`. Sort by `mtimeMs` descending and `sessionId` ascending as the tiebreaker, then cap to 200 by default. Catch unreadable directories and individual `stat` failures without ending the scan.

- [ ] **Step 3: Implement tolerant read-only JSONL ingestion**

`readSessionFile` must:

- Call `readFile(file.path, 'utf8')` only.
- If the file does not end in `\n`, exclude the final fragment and set `ignoredTrailingFragment: true`.
- Parse each complete line independently.
- Preserve the physical zero-based row number even when another row is malformed.
- Create raw ID `${sessionId}:row:${row}`.
- Accept object records with string `type`; represent other valid JSON values as an `invalid-record` warning.
- Preserve unsupported object types as `supportStatus: 'unknown'`.
- Never evaluate strings found in payloads.

- [ ] **Step 4: Verify real discovery manually**

Run a short TypeScript probe against the resolved root:

```powershell
npx tsx -e "import { discoverSessions, resolveSessionsRoot } from './src/server/codex/discover.ts'; const root=resolveSessionsRoot(); console.log(root, (await discoverSessions(root,5)).map(x=>x.path));"
```

Expected: zero to five existing Codex rollout paths, newest first, with no files changed.

- [ ] **Step 5: Add focused reader regression checks after implementation**

Use `node:test`, `node:assert/strict`, and a temporary directory. Cover these exact cases:

```ts
test('keeps valid rows around malformed JSON and reports its physical row', async () => {
  // line 0 valid, line 1 malformed, line 2 valid
  // expect record row ranges [0, 2] and warning row 1
});

test('ignores an incomplete trailing line until it receives a newline', async () => {
  // expect one complete record and ignoredTrailingFragment === true
});

test('discovery ignores non-rollout files and sorts newest first', async () => {
  // create two rollout JSONL files and one notes.txt with controlled mtimes
  // expect only the two rollout files in descending mtime order
});
```

Run:

```powershell
npx tsx --test src/server/codex/reader.test.ts
```

Expected: three passing checks.

### Task 3: Reconstruct Turns, Inferences, and Tool Spans

**Files:**

- Create: `src/server/codex/normalize.ts`
- Create: `src/server/codex/normalize.test.ts`
- Modify: `src/shared/trace.ts`

**Interfaces:**

- Consumes: `normalizeSession(file: CodexSessionFile, read: ReadResult): TraceSession`
- Produces: a deterministic `TraceSession` hierarchy and `SessionSummary`
- Produces: `toSessionSummary(session: TraceSession): SessionSummary`

- [ ] **Step 1: Implement session metadata and turn slicing**

Use append order, never timestamp proximity:

- The canonical session ID is always the discovered `CodexSessionFile.sessionId`, keeping raw-record and normalized IDs consistent. Preserve `session_meta.payload.id` only inside its raw record.
- CWD comes from `session_meta.payload.cwd`, falling back to the first `turn_context.payload.cwd`.
- Title is the first non-empty `event_msg.user_message.message`, collapsed to one line and capped at 120 characters.
- Each `event_msg.task_started` with `payload.turn_id` opens a turn.
- Rows remain in that turn until the next task start.
- A matching `task_complete` marks `complete`; a matching `turn_aborted` marks `aborted`; neither marks `running`.
- Turn ID is `${sessionId}:turn:${turnId}`; if `turn_id` is absent, use `${sessionId}:turn-row:${startRow}`.

- [ ] **Step 2: Implement inference windows and token totals**

Within each turn, each `event_msg.token_count` closes one inference. The inference begins after the preceding token count, or after `task_started` for the first inference. Use ID `${turn.id}:inference:${ordinal}`.

Read `payload.info.last_token_usage` and map:

```ts
{
  input: Math.max(0, input_tokens - cached_input_tokens),
  cachedInput: cached_input_tokens,
  output: output_tokens + reasoning_output_tokens
}
```

Sum inference usage into turn and session metrics exactly once. A turn aborted before its first token count remains visible with an empty inference list.

- [ ] **Step 3: Pair tools structurally by `call_id`**

Index `function_call_output` and `custom_tool_call_output` rows by `call_id` within their turn. Create tool spans for `function_call`, `custom_tool_call`, and `web_search_call` response items.

Use:

- ID `${inference.id}:tool:${callId}` when a call ID exists.
- ID `${inference.id}:tool-row:${startRow}` otherwise.
- Start from the call row timestamp.
- End from the structurally paired output timestamp.
- Status `missing` when no structurally paired output exists.
- Status `error` when custom output metadata contains a non-zero `exit_code` or textual output contains `Process exited with code N` where `N` is non-zero.
- Status `ok` otherwise.

Input and output summaries are capped at 4,000 characters. Full payloads remain accessible through the source-row references.

- [ ] **Step 4: Add post-implementation normalization checks**

Create small in-memory `ReadResult` fixtures for these exact cases:

```ts
test('pairs a tool result by call_id even when timestamps are out of order', () => {
  // output timestamp precedes call timestamp, but matching call_id still pairs
  // expect one tool span with the output source row and a non-negative displayed duration
});

test('returns identical IDs for identical input', () => {
  // normalize the same fixture twice and compare all session/turn/inference/tool IDs
});

test('keeps an unfinished turn visible as running', () => {
  // omit task_complete and expect state === 'running'
});

test('counts each token_count record once', () => {
  // two inference token_count rows produce the exact sum of their last_token_usage values
});
```

Run:

```powershell
npx tsx --test src/server/codex/normalize.test.ts
```

Expected: four passing checks.

### Task 4: Add the Fingerprint Cache and Shared Local API

**Files:**

- Modify: `package.json`
- Create: `src/server/session-store.ts`
- Create: `src/server/session-store.test.ts`
- Create: `src/server/http-handler.ts`
- Create: `src/server/index.ts`
- Modify: `vite.config.ts`

**Interfaces:**

- Produces: `SessionStore.refresh(): Promise<SessionsResponse>`
- Produces: `SessionStore.get(sessionId: string): TraceSession | undefined`
- Produces: `createRequestHandler(store, staticRoot?): (req, res) => Promise<void>`
- Consumes: discovery, reader, normalizer, and the shared response contracts

- [ ] **Step 1: Implement the in-memory session store**

Use one map keyed by absolute source path:

```ts
interface CacheEntry {
  fingerprint: string;
  session: TraceSession;
}

export class SessionStore {
  constructor(options?: {
    root?: string;
    discover?: typeof discoverSessions;
    read?: typeof readSessionFile;
    normalize?: typeof normalizeSession;
  });
  async refresh(): Promise<SessionsResponse>;
  get(sessionId: string): TraceSession | undefined;
}
```

The fingerprint is `${mtimeMs}:${sizeBytes}`. `refresh` discovers the newest 200 files, reuses unchanged entries, reads and normalizes changed entries, removes entries no longer in the discovered slice, and builds the response version `${count}:${maxMtime}:${totalSize}`. Sort summaries newest first. A file-level read failure becomes an unavailable summary with its source path and concise error instead of disappearing.

- [ ] **Step 2: Add the three local API routes**

The shared handler supports:

- `GET /api/health` → `{ "ok": true, "source": "codex" }`
- `GET /api/sessions` → `SessionsResponse`
- `GET /api/session?id=<encoded session id>` → `SessionResponse` or JSON 404

Return JSON with `Cache-Control: no-store`. Other `/api/*` routes return JSON 404. Only `GET` is accepted; other methods return JSON 405.

When `staticRoot` is provided, serve files from `dist` with a normalized path constrained inside that directory. Unknown non-API paths fall back to `index.html`. Do not expose arbitrary local paths.

- [ ] **Step 3: Reuse the same handler in development and production**

In `vite.config.ts`, add a plugin whose `configureServer` mounts the request handler before Vite’s SPA fallback. In `src/server/index.ts`, create one Node HTTP server, serve `dist`, listen on `127.0.0.1`, and use `HARNESS_TRACE_PORT` with default `4173`.

Replace the root scripts with the complete development and production set:

```json
{
  "scripts": {
    "dev": "vite --host 127.0.0.1 --port 4173",
    "test": "tsx --test src/server/codex/reader.test.ts src/server/codex/normalize.test.ts src/server/session-store.test.ts",
    "typecheck": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit",
    "build": "npm run typecheck && vite build && tsc -p tsconfig.server.json",
    "start": "node dist-server/server/index.js",
    "verify": "npm run test && npm run build"
  }
}
```

Keep the existing name, version, engine, dependency, and dev-dependency fields unchanged.

- [ ] **Step 4: Verify cache invalidation after implementation**

Add these exact `SessionStore` checks using injected discovery/read functions and in-memory counters:

```ts
test('does not reread an unchanged fingerprint', async () => {
  // call refresh twice; expect the read counter to remain 1
});

test('rereads only the changed session', async () => {
  // expose two files, change one size, refresh, expect only that file read again
});

test('removes a session that leaves the discovered slice', async () => {
  // second discovery omits the file; expect get(sessionId) to be undefined
});
```

Run:

```powershell
npm run test
npm run typecheck
npm run build
npm run start
```

Then inspect:

```powershell
Invoke-RestMethod http://127.0.0.1:4173/api/health
Invoke-RestMethod http://127.0.0.1:4173/api/sessions
```

Expected: all checks pass, health returns `ok: true`, and sessions returns a version plus zero or more real local summaries.

### Human Review Gate B — Trace Trust

Stop execution. Review five real sessions through the JSON API and compare them against their source JSONL:

- Titles and CWD values are credible.
- Turn boundaries follow Codex turn IDs.
- Tool calls pair through call IDs.
- Inference and session token totals are not duplicated.
- Running sessions remain visible.
- Malformed rows and incomplete trailing fragments do not hide earlier data.
- Repeated refreshes preserve identifiers.

Record **accept**, **revise**, or **stop**. On acceptance, create the ingestion checkpoint:

```powershell
git add -- src/shared/trace.ts src/server/codex src/server/session-store.ts src/server/session-store.test.ts src/server/http-handler.ts src/server/index.ts vite.config.ts
git commit -m "feat: reconstruct local Codex sessions"
```

Do not begin Task 5 without acceptance.

---

## Batch C — Usable Session Viewer

### Task 5: Build the Searchable Session List and Polling Flow

**Files:**

- Create: `src/ui/hooks/useSessions.ts`
- Create: `src/ui/components/SessionList.tsx`
- Modify: `src/ui/App.tsx`
- Modify: `src/ui/styles.css`

**Interfaces:**

- Produces: `useSessions(pollMs?: number)` returning summaries, version, loading, error, and refetch
- Produces: `useSessionDetail(sessionId: string | null, version: string | null)`
- Produces: `SessionList` callbacks using deterministic session IDs
- Consumes: `/api/sessions` and `/api/session?id=`

- [ ] **Step 1: Implement version-aware five-second polling**

`useSessions(5000)` fetches immediately and every five seconds. Keep the previous version in a ref. Replace summary state only when the server version changes, so an unchanged poll preserves React object identity and selection. Abort in-flight fetches on unmount.

`useSessionDetail` fetches when selection changes or the list version changes. If a selected session disappears, `App` clears selection and displays a concise notice.

- [ ] **Step 2: Implement the sidebar list**

Render:

- Search input filtering title and CWD locally, case-insensitively.
- Newest-first session rows.
- Title, repository/CWD basename, relative start time, duration, and running/aborted indicator.
- Selected state keyed by deterministic session ID.
- Loading skeleton, empty-history message, and retryable API error.

Do not add repository pages, suspicious ranking, severity, cost, or findings.

- [ ] **Step 3: Verify polling and selection manually**

With the development server running:

1. Select a session.
2. Wait through two unchanged polls and confirm selection does not flicker.
3. Search by a visible title fragment and by a CWD basename.
4. Temporarily set `HARNESS_TRACE_SESSIONS_DIR` to an empty directory and confirm the empty state.
5. Stop the server and confirm the interface shows a retryable connection error.

### Task 6: Build Session Detail, Trace Tree, and Raw Inspector

**Files:**

- Create: `src/ui/components/SessionDetail.tsx`
- Create: `src/ui/components/TraceTree.tsx`
- Create: `src/ui/components/RawInspector.tsx`
- Modify: `src/ui/App.tsx`
- Modify: `src/ui/styles.css`

**Interfaces:**

- Produces: `TraceTree({ session, selection, onSelect })`
- Produces: `RawInspector({ session, selection, onClose })`
- Produces: `SourceSelection = { entityId: string; source: SourceRange }`
- Consumes: normalized `TraceSession` and its preserved `rawRecords`

- [ ] **Step 1: Render the session header and trustworthy metadata**

Show title, full source path, CWD, start/end, duration, state, input/output/cache token totals, tool count, and parse-warning count. Use explicit “unavailable” labels rather than zero when a value cannot be recovered.

- [ ] **Step 2: Render the hierarchical trace stream**

Display ordered turns. Each turn expands to inferences; each inference expands to tool spans. Rows show:

- Human-readable name
- Start time and duration when available
- Token totals on inferences
- Tool status and output size on tool spans
- Running, aborted, missing-result, unknown-record, and parse-warning states

Clicking a turn, inference, or tool span sets a `SourceSelection` using its exact row range. The pre-MVP uses a vertical hierarchy, not the multi-lane graphical timeline reserved for the MVP.

- [ ] **Step 3: Render exact raw evidence**

`RawInspector` filters `session.rawRecords` to the selected inclusive row range and renders:

- Physical row number
- Timestamp and type
- Formatted JSON payload in a scrollable monospace block
- Support status
- Parse warnings adjacent to the affected row when present

JSON rendering uses `JSON.stringify(payload, null, 2)` as text content; never use `dangerouslySetInnerHTML`.

- [ ] **Step 4: Verify five representative sessions manually**

Review:

- A short completed session
- A long completed session
- A session with multiple tool calls
- An aborted or malformed session
- A currently running session, when available

For one tool in each usable session, compare the displayed call/result range and raw payload with the physical JSONL rows.

### Task 7: Production Verification, Documentation, and Pre-MVP Acceptance

**Files:**

- Create: `README.md`
- Modify: files from Tasks 1–6 only when verification exposes a concrete defect

**Interfaces:**

- Produces: one-command development launch and built local production launch
- Produces: the human-review evidence required by the product specification

- [ ] **Step 1: Document the exact local workflow**

`README.md` includes:

```powershell
npm install
npm run dev
npm run verify
npm run build
npm run start
```

Document configuration precedence for `HARNESS_TRACE_SESSIONS_DIR` and `CODEX_HOME`, local-only/read-only behavior, default host and port, and the pre-MVP exclusions. State explicitly that diagnostics, suspicious ranking, repository analytics, graphical timelines, and non-Codex sources are not implemented.

- [ ] **Step 2: Run the complete automated verification**

Run:

```powershell
npm run verify
```

Expected:

- Ten focused server checks pass: three reader, four normalizer, and the three session-store checks added in Task 4. No case is hidden or skipped.
- Both TypeScript configurations pass.
- Vite creates the browser build.
- The Node server build is emitted under `dist-server`.

- [ ] **Step 3: Run the production smoke test**

Run `npm run start`, open `http://127.0.0.1:4173`, and confirm:

- The built UI loads without Vite.
- `/api/health` returns healthy.
- A session can be selected and inspected.
- Refreshing a session URL returns the SPA rather than a filesystem error.
- No request can retrieve a path outside `dist`.

- [ ] **Step 4: Prepare the human review record**

Record, for each of five reviewed sessions:

- Session identifier and source filename
- Complete, aborted, or running state
- Number of turns, inferences, tool spans, and parse warnings
- One manually verified source-row range
- Any mismatch or confusing presentation

Do not include raw prompt or tool payload content in the review record.

### Human Review Gate C — Pre-MVP Acceptance

Stop execution and demonstrate the production build with the five-session review record. The reviewer decides:

- **Accept:** the session viewer is trustworthy and useful enough to begin MVP specification refinement.
- **Revise:** list concrete defects; fix only those defects and repeat Gate C.
- **Stop:** preserve the pre-MVP and do not plan the MVP.

On acceptance, create the phase checkpoint:

```powershell
git add -- README.md src package.json package-lock.json tsconfig.json tsconfig.server.json vite.config.ts index.html .gitignore
git commit -m "feat: complete Harness Trace pre-MVP viewer"
```

Do not implement suspicious ranking, detectors, findings, repository analytics, SQLite, desktop packaging, or additional harnesses as part of this plan.
