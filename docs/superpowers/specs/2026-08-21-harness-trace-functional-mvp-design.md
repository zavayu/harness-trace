# Harness Trace Functional MVP Design

**Status:** Approved for implementation planning  
**Phase:** Phase 1 — Functional MVP  
**Product shape:** Local, read-only, Codex-only session investigator for a solo developer

## Objective

The Functional MVP turns the completed Pre-MVP trace viewer into a session investigator. It should help a developer find a Codex session worth investigating, understand the most important suspicious behavior, and reach the exact supporting trace evidence in under one minute.

The phase adds deterministic diagnostics to the existing session viewer. It does not attempt to become a general analytics platform, an AI diagnosis system, or a universal coding-harness abstraction.

## Product Workflow

The primary investigation path is:

1. Open **Needs Attention**.
2. Choose a suspicious session ranked by deterministic findings.
3. Review the session's highest-severity findings.
4. Select a finding to jump to its exact transcript or chart evidence.
5. Expand normalized details or raw source rows when deeper inspection is necessary.
6. Read a plain-language explanation and remediation.

Chronological repository and session browsing remains available. Diagnostics augment the trace viewer rather than replacing it.

When a session produces no findings, the interface says **No diagnostic findings**. It must not claim that the session is healthy, efficient, or problem-free because detector coverage is deliberately limited.

## Scope

### Included

- A deterministic detector engine operating on normalized Codex sessions
- Versioned detector thresholds and detector coverage reporting
- Six initial diagnostic categories
- Evidence-backed findings with severity, confidence, observed measurements, thresholds, and remediation
- An attention score and suspicious-session ranking
- A Needs Attention landing view and compact sidebar section
- A session findings panel integrated with the existing metrics, charts, and transcript
- Finding-to-evidence navigation across transcript pagination, filters, and collapsed Inner Work
- A smaller session-detail payload and server-side transcript pagination, filtering, and search
- Lightweight background polling that refreshes an open session only when its version changes
- Human calibration and acceptance review using real local Codex sessions

### Explicitly excluded

- Multi-lane primary/subagent timeline; this is deferred to a later phase
- AI-generated diagnoses or remediation
- Cross-session baselines, repository trends, and regression detection
- Cost catalogs or estimated dollar savings
- Recommendation status tracking
- User-configurable thresholds or rule authoring
- Report export
- Hosted accounts, sharing, or telemetry
- Non-Codex harnesses
- Automatic changes to source repositories or Codex history
- SQLite unless performance measurements demonstrate that the in-memory design is insufficient

## Diagnostic Architecture

Diagnostics are a pure derived stage after trace normalization:

```text
Codex JSONL
  -> discovery and tolerant reader
  -> normalized TraceSession
  -> detector registry
  -> DiagnosticReport
  -> summary and detail APIs
  -> Needs Attention and session investigation UI
```

The diagnostic layer never reads the filesystem directly and never writes to source traces. Given the same normalized session and detector versions, it must produce the same report.

Each detector is an isolated unit with one clear purpose. It receives a normalized session plus fixed threshold configuration and returns its coverage and findings. The registry combines detector results into one report and calculates the attention score.

Diagnostic reports are cached against a session fingerprint that includes the normalized session version and detector versions. A report is recalculated only when its session or a detector version changes.

## Diagnostic Contract

Every detector result contains:

- Stable detector identifier and version
- Coverage: `supported`, `limited`, or `unavailable`
- A concise coverage explanation when limited or unavailable
- Zero or more findings

Every finding contains:

- Stable finding identifier derived from detector, session, and evidence identity
- Detector identifier and version
- Severity: `information`, `warning`, or `critical`
- Confidence: `low`, `medium`, or `high`
- Short title
- Plain-language explanation
- Observed measurement and unit
- Trigger threshold and comparison
- One or more exact evidence references
- Plain-language remediation

Each evidence reference contains:

- Normalized session, turn, inference, and tool-span identifiers when applicable
- Source file and exact raw row or row range
- Evidence kind
- Human-readable evidence summary
- The measured values used by the detector
- Optional inference index for chart navigation

Severity and confidence are independent. Severity describes the potential impact of the observed behavior; confidence describes how strongly the available trace evidence supports the interpretation. A high-severity, low-confidence finding must remain visibly low confidence.

## Initial Detectors

Thresholds are named, versioned constants in the detector layer. They are visible in finding details but are not user-configurable in this phase. The values below are the initial calibration values. Changing one requires a detector-version increment and corresponding focused verification updates.

### 1. Repeated Tool Failure or Retry

The detector compares structurally paired tool calls using normalized tool name, canonicalized input, completion status, and an output fingerprint. It identifies repeated failures of the same operation and repeated calls with materially identical inputs and results.

Evidence points to every participating tool span and raw call/result row. A retry sequence with changed inputs can still be reported when repeated failure is clear, but receives lower confidence than exact repeated calls.

- Warning: three consecutive matching failures or exact repeated calls
- Critical: five consecutive matching failures or exact repeated calls
- High confidence requires matching canonical inputs and output fingerprints; changed inputs reduce confidence to medium or low

### 2. Unusually Large Tool Output

The detector uses the paired tool result's recorded or measured output byte size. It reports outputs that cross warning or critical byte thresholds and explains that large outputs may increase context pressure.

It does not claim that a large output was unnecessary. Evidence points to the exact tool span and result row.

- Warning: at least 10 KiB
- Critical: at least 50 KiB

### 3. Context Pressure

The detector uses exact recorded Codex context/token values and the known model context window when both are available. Findings are based on utilization percentage or remaining capacity.

If the context window cannot be established reliably, coverage is limited or unavailable rather than inferred from a hard-coded model guess. Evidence points to the relevant inference and may also place a marker on the context chart.

- Warning: at least 75% utilization
- Critical: at least 90% utilization

### 4. Slow or Incomplete Tool Operation

The detector uses structurally paired call/result timestamps to measure duration. A missing result is considered incomplete only when the enclosing turn or session is complete or aborted. It is not flagged merely because the currently active trace has not yet recorded the result.

Evidence points to the paired tool rows or the unmatched call row and its enclosing completed boundary.

- Warning: paired duration of at least 30 seconds
- Critical: paired duration of at least 120 seconds
- An unmatched call in a completed or aborted turn is a warning; it becomes critical when its observed duration to the enclosing boundary is at least 120 seconds

### 5. Repeated Waits Without Observable Progress

The detector identifies consecutive wait-like operations with no observable intervening state change. Comparable outputs, statuses, or progress values strengthen confidence. When the trace does not expose a reliable progress signal, coverage is limited and any finding uses lower confidence.

The wording must describe the observable pattern rather than asserting that no external progress occurred.

- Warning: three consecutive wait-like operations
- Critical: five consecutive wait-like operations
- Matching output or progress fingerprints produce high confidence; absent or incomparable progress signals limit coverage and reduce confidence

### 6. Repeated Unchanged Read

The detector identifies repeated reads of the same normalized target whose paired outputs have the same fingerprint. The finding is phrased as a **repeated unchanged read**, not an unnecessary read, because intent cannot be inferred deterministically.

Evidence points to the read spans, canonical target, and identical-output fingerprints.

- Warning: three reads of the same target with the same output fingerprint within one turn
- Critical: five such reads within one turn

## Attention Score and Ranking

The attention score prioritizes investigation; it is not a health score.

- Each detector contributes at most once using its highest-severity finding.
- Base weights are 1 for information, 4 for warning, and 9 for critical.
- Confidence multipliers are 0.4 for low, 0.75 for medium, and 1.0 for high.
- Contributions are summed, capped at 20, and rounded upward to the nearest integer so any finding contributes at least one point.
- User-facing levels are `watch` for scores 1–4, `elevated` for 5–9, `high` for 10–14, and `urgent` for 15–20.
- A score of zero means only that no enabled detector contributed a finding; the UI displays **No diagnostic findings** instead of an attention level.
- Ranking is deterministic. Ties are resolved by highest finding severity, most recent activity, then stable session identifier.

The UI emphasizes the actual findings more strongly than the numeric score. The score must not imply scientific precision or appear as a percentage of health.

## Interface Design

### Needs Attention Landing

The generic no-selection state becomes a Needs Attention landing view. It ranks sessions with findings and shows:

- Session title and repository
- Attention level
- Highest finding severity
- Finding count
- Leading finding title
- Last activity time

The view provides repository, severity, and time-range filters. Selecting a row opens the existing session detail view. Sessions without findings remain accessible through chronological repository browsing but are not mixed into the suspicious ranking.

### Sidebar

A compact **Needs Attention** group appears above repository groups. It shows a small number of the highest-ranked sessions and a **View all** action. The existing repository/session browser remains intact below it.

### Session Findings Panel

A findings panel appears between the session summary metrics and charts. Findings are ordered by severity, then confidence, then magnitude relative to their threshold.

Each compact finding row shows:

- Severity and title
- Observed measurement compared with its threshold
- Confidence
- Concise remediation

Expanded details show the complete explanation, detector version, coverage caveat, and evidence references.

### Evidence Navigation

Selecting a finding must:

1. Clear transcript filters that would hide the target evidence.
2. Preserve the user's configured turns-per-page value.
3. Calculate and open the page containing the target turn.
4. Scroll to the target after the page renders.
5. Expand the containing Inner Work section and exact event when necessary.
6. Briefly highlight the target without permanently changing transcript styling.

User and Codex bookends remain visible when they are part of the target turn. Normalized details and raw source rows remain available through the existing progressive-disclosure behavior.

The context chart marks only findings with an exact inference reference. Other findings remain transcript-only rather than receiving approximate chart positions.

## API and Performance Boundary

The current application can return a very large session payload because the complete transcript is sent with session detail and repeatedly parsed in the browser. The Functional MVP separates the API by use case:

### Session Summaries

The session-list response contains stable identifiers, versions, titles, repository data, basic counts, and compact attention summaries. It does not contain transcript messages or raw evidence.

### Session Detail

The detail response contains session metadata, aggregate metrics, chart series, tool summaries, diagnostic coverage, and complete findings. It does not contain the complete transcript.

### Transcript Query

A transcript endpoint accepts session identifier, search query, active event-kind filters, page, and turns-per-page. It searches and filters the complete normalized session on the server, then returns only the requested turn page plus total matching turns and entries.

Search semantics remain session-wide. Pagination is applied after search and filtering so page counts and direct page navigation remain correct.

### Evidence Query

Normalized details and raw rows are loaded only when the user expands evidence. Raw payloads remain excluded from list, detail, and transcript-summary responses.

### Refresh Behavior

Background polling fetches lightweight summary versions. The selected detail and transcript are refreshed only when the selected session version changes. Existing content remains visible while a refresh occurs; routine polling must not replace the screen with a loading state.

The implementation remains in memory. Incremental file reading or SQLite is a later optimization that requires measured evidence from the reviewer's machine.

## Error and Coverage Behavior

- A detector failure is isolated to that detector and recorded as unavailable coverage; it must not prevent the session from rendering.
- Missing fields lower confidence or mark coverage limited/unavailable rather than being silently substituted with guesses.
- Findings always retain source provenance.
- Unsupported or malformed raw records remain inspectable through the existing tolerant-reader behavior.
- Active sessions do not produce false incomplete-operation findings merely because writes are still arriving.
- Empty diagnostics states distinguish no findings from unavailable detector coverage.
- Harness Trace continues to read all source data locally and read-only.

## Delivery Slices and Human Review Gates

### Slice A: Performance Foundation

- Separate summary, detail, transcript, and evidence payloads.
- Add server-side transcript search, filtering, and pagination.
- Change polling to lightweight version checks and conditional detail refresh.
- Preserve current transcript behavior and live-session updates.

**Human gate:** Review interaction latency, session switching, transcript expansion, search, filters, pagination, direct page entry, and active-session refresh. Proceed only after explicit acceptance.

### Slice B: Diagnostic Foundation

- Add the diagnostic contract, detector registry, report cache, and attention calculation.
- Implement repeated failure/retry and slow/incomplete-operation detectors.
- Expose compact and full diagnostic responses through the APIs.

**Human gate:** Inspect findings in representative real sessions, verify exact raw evidence, and review severity, confidence, and wording. Proceed only after explicit acceptance.

### Slice C: Initial Detector Set

- Implement large-output, context-pressure, repeated-wait, and unchanged-read detectors.
- Add focused verification fixtures after detector implementation.
- Record coverage limitations explicitly.

**Human gate:** Review known normal and inefficient sessions. Record false positives, false negatives, threshold concerns, and confusing language. Proceed only after explicit acceptance.

### Slice D: Investigation Interface

- Add the Needs Attention landing and sidebar group.
- Add the session findings panel.
- Add finding-to-transcript and finding-to-chart navigation.

**Human gate:** Investigate several suspicious sessions from ranking to raw evidence. Confirm that the path is understandable and substantially faster than manually scanning the transcript. Proceed only after explicit acceptance.

### Slice E: Calibration and MVP Acceptance

- Review at least ten real sessions, including known normal and inefficient sessions.
- Adjust thresholds and descriptions based on recorded evidence.
- Document remaining coverage limitations.
- Perform production build, focused automated verification, and real-session comparison.

**Human gate:** Time at least three investigations. The target is a credible, evidence-backed explanation within one minute. The reviewer records accept, revise, or stop before Phase 2 planning begins.

## Verification Strategy

The project does not use a test-driven-development workflow. Each vertical slice is implemented first and then verified in proportion to its risk.

- Detector fixtures cover triggering and near-threshold non-triggering sequences after detector behavior exists.
- Pairing-sensitive detectors include malformed, missing-result, active-session, and completed-session cases.
- API checks verify server-side filtering, search, pagination totals, and payload boundaries.
- Production builds and TypeScript checks run at every human gate.
- Real-session review compares findings and navigation targets with normalized and raw evidence.
- Performance review measures response size and latency before and after the API split on the reviewer's actual history.

Broad snapshot suites, coverage targets, and speculative abstractions are excluded unless a demonstrated regression risk justifies them.

## Functional MVP Acceptance Criteria

The phase is complete when:

- Suspicious sessions are ranked deterministically in Needs Attention.
- Every visible finding includes severity, confidence, measurement, threshold, remediation, and exact evidence.
- Selecting a finding reliably reaches the correct transcript or chart evidence across active filters and pagination.
- A detector with insufficient data reports limited or unavailable coverage instead of inventing certainty.
- Routine background refresh does not introduce noticeable interaction latency or frequent loading screens.
- Session detail no longer sends the complete transcript, and transcript queries return only the requested page.
- At least ten varied real sessions have completed the calibration review.
- Three timed investigations reach a credible explanation within one minute.
- The final human gate records explicit acceptance.

## Inspiration Boundary

Agent-profiler and AgentTrace inform product and architectural decisions: agent-profiler demonstrates effective visual trace inspection, while AgentTrace demonstrates deterministic diagnostics and evidence-backed recommendations. Harness Trace may learn from their public behavior and architecture, but it does not copy their code. The implementation remains original and no reference-code folder is created.
