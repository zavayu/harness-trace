# Bounded Trace Cache Design

**Status:** Proposed for implementation planning  
**Scope:** Local Harness Trace memory optimization  
**Decision:** Retain at most three fully normalized logical sessions in memory.

## Objective

Reduce the local server's memory use without changing the accuracy of deterministic diagnostics, session ranking, transcript inspection, or raw-evidence provenance.

The current store retains every discovered trace's raw payloads, normalized session, merged conversation, and diagnostic report. On the measured local history, 44 trace files totaling about 112 MiB caused the development server to retain about 1.35 GiB of resident memory. The replacement separates compact session indexing from expensive full-trace retention.

## Non-goals

- No SQLite, external database, telemetry, uploads, or writes to Codex traces.
- No detector threshold or semantic changes.
- No approximate summaries or stale attention ranking.
- No changes to the existing UI workflow beyond an honest loading state on a cache miss.

## Cache Tiers

### Compact index: every discovered logical session

The store retains a compact entry for each discovered logical session. It contains the logical-session version, source-file descriptors, session summary, attention summary, detector coverage, and the lightweight detail data used by the sidebar, Needs Attention, metrics, and charts.

The compact index does not retain raw record payloads, complete transcript entries, turns, tool input/output, or complete diagnostic findings.

### Full LRU cache: three logical sessions

The store retains a maximum of three complete `TraceSession` values plus their complete `DiagnosticReport` values. A session becomes recently used when a detail, transcript, diagnostic-page, or evidence request needs its full trace. A fourth session evicts the least recently used entry.

An evicted session remains present in the compact index and sidebar. Opening it reparses its source files, merges the logical session, reruns deterministic diagnostics, refreshes the compact entry, and then serves the request. The resulting full trace is inserted into the LRU cache.

## Refresh and Correctness

Every physical source-file fingerprint remains `traceId:mtimeMs:sizeBytes`; the sorted group forms the logical-session version. When a version changes or a session disappears, both compact and full cache entries for that logical session are invalidated.

During discovery refresh, changed sessions are parsed once to rebuild their compact index and attention summary. The complete trace is then released unless it is currently resident in the full LRU cache. The exact same normalization and detector registry continue to run, so the compact attention result and a later cache-miss reparse are identical for the same source version.

Active sessions remain safe: an incomplete final line is ignored under the existing reader semantics, and each new fingerprint causes a fresh compact result. No missing tool result is inferred from eviction.

## Endpoint Behavior

- `GET /api/sessions` reads compact index data only.
- `GET /api/session`, `/api/transcript`, `/api/diagnostics`, and `/api/evidence` acquire the full logical session through the LRU cache.
- The first request for an evicted session may take longer while it reparses; the current client behavior keeps prior content visible while detail refreshes.
- The session-detail payload remains transcript-free and full findings remain paged through `/api/diagnostics`.

## Raw Evidence

Raw Inspector is changed to read only the requested source-file row range on demand. The request remains validated against the compact index's known source files and uses the existing tolerant JSONL rules. It returns the same raw records and parse warnings that the full in-memory `rawRecords` filter would have returned for that source version.

## Verification

- Unit tests cover LRU capacity, least-recently-used eviction, reparse after eviction, invalidation after a changed fingerprint, and removal after disappearance.
- API tests cover transcript, diagnostics, and evidence requests from evicted sessions.
- A fixture compares attention summary, complete findings, and evidence source ranges before and after eviction for the same version.
- Measure working set and private memory using the process bound to port 4173 before and after; use the current 44-session corpus as the comparison sample.
- Run `npm run verify`, `git diff --check`, and real-session checks for a cache hit and a cache miss.

## Expected Tradeoff

Opening one of the three recent sessions remains immediate. Opening an older session incurs local reparse latency, but not an accuracy loss. The product remains local, read-only, deterministic, and does not persist private trace content outside its source files.
