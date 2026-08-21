# Harness Trace Product Specification

## Product Definition

Harness Trace is a local observability and diagnostics application for agentic development workflows. It reconstructs Codex sessions, shows how work unfolded across model turns, tools, and subagents, explains where time, tokens, and context were spent, and identifies inefficient patterns with deterministic, inspectable evidence.

The first product is for a solo developer investigating local Codex sessions. It is not a hosted analytics service, team platform, or general-purpose agent framework.

## Product Promise

A developer should be able to open a suspicious Codex session and understand what went wrong in under one minute.

Harness Trace supports that promise through a single investigation path:

1. Find a session worth inspecting.
2. See the session's important time, token, context, and tool signals.
3. Locate suspicious behavior on the execution timeline.
4. Inspect the exact events that support a finding.
5. Understand a concrete remediation and its likely impact.

## Product Principles

- **Local and read-only by default.** Harness Trace reads local Codex traces and never modifies source repositories or Codex history.
- **Evidence before interpretation.** Every diagnostic points to exact events, timestamps, and observed values.
- **Deterministic first.** The initial diagnostic system uses explicit rules rather than model-generated analysis.
- **Codex first.** The early product models Codex accurately instead of prematurely creating a universal agent abstraction.
- **One investigation workflow.** New features must strengthen session discovery, reconstruction, diagnosis, or comparison.
- **Progressive disclosure.** The default UI shows the useful summary; raw trace payloads remain available in the inspector.
- **Simple implementation.** A feature is deferred when its value does not justify a new subsystem, dependency, or permanent abstraction.
- **Original implementation.** Other repositories may inform product thinking, but their code is never copied.

## Initial Technical Direction

The pre-MVP is a local browser application launched from the command line. It uses one TypeScript codebase with a React interface and one small Node.js process. The Node.js process serves both the built interface and a local read-only API. During development, Vite mounts the same API handlers used by the production process. Browser code never imports filesystem modules. Desktop packaging is intentionally deferred.

The data pipeline has five clear boundaries:

1. **Discovery** locates Codex session files and records their path, modification time, and size.
2. **Reader** reads JSONL without changing it, drops an incomplete trailing line, preserves valid rows, and records non-fatal parse warnings.
3. **Normalizer** is a pure deterministic transformation from raw Codex records to the internal trace model.
4. **Application service** groups normalized traces by session and exposes stable read-only response objects to the interface.
5. **Interface** renders session lists, summaries, event streams, timelines, findings, and evidence without knowledge of the filesystem.

The pre-MVP uses an in-memory cache keyed by source path, modification time, and size. A version fingerprint over the served session set lets the interface ignore unchanged polls. Polling is the only live-update mechanism; hooks, background daemons, and push infrastructure are excluded.

Persistent indexing is not required for the pre-MVP. The MVP may add SQLite only when measurements from real local histories show that discovery and normalization are too slow. Raw records remain the source of truth; normalized traces and diagnostics are derived data.

No network service, authentication system, cloud synchronization, plugin platform, background daemon, or telemetry pipeline is part of the early architecture.

## Trace Reconstruction Invariants

- **Structural links determine causality.** Turn identifiers, call identifiers, parent identifiers, and JSONL append order determine grouping and pairing. Timestamp proximity never determines identity or parentage.
- **Timestamps describe observed time.** They may determine display position and the duration of an already-paired call and result.
- **Inferences and tool calls are distinct.** An inference is a model round trip. A tool call is work initiated by an inference and completed by a structurally linked result.
- **User-visible identifiers are deterministic.** Session, turn, inference, tool-span, and raw-record identifiers derive from Codex identifiers and source row positions. Polling the same unchanged file produces the same identifiers.
- **Every normalized entity retains provenance.** Source file, source row start, and source row end remain available for inspection and evidence linking.
- **Normalization is repeatable.** The same complete raw records produce the same hierarchy and metrics without filesystem, wall-clock, UI, or database dependencies.
- **Unsupported input remains inspectable.** An unknown Codex record is represented as an unknown raw record instead of being silently converted into a different semantic event.

## Core Data Concepts

### Session

- Stable local identifier
- Codex source file
- Start and end timestamps
- Repository or working directory when available
- User-visible title derived from the opening request
- Token, tool-call, and duration totals when available
- Parse status and non-fatal warnings

### Raw Record

- Deterministic identifier based on session and source row
- Source file and zero-based row position
- Original timestamp, type, and payload
- Parse or support status
- Original payload retained without executing or interpreting embedded commands

### Turn

- Deterministic identifier derived from the Codex turn identifier or source-row boundary
- User request and turn context
- Start, end, completion, aborted, and running state
- Token and duration totals derived from child inferences
- Ordered inference children
- Source-row start and end

### Inference

- Deterministic identifier within its turn
- Model and available token usage
- Reasoning or message summary when present
- Start and end timestamps when recoverable
- Ordered tool-span children
- Source-row start and end

### Tool Span

- Deterministic identifier derived from the Codex call identifier or source row
- Tool name, normalized input summary, and normalized output summary
- Structurally paired call and result references
- Start, end, duration, status, and output size when recoverable
- Source-row start and end

### Evidence Reference

- Normalized entity identifier
- Source file and exact row or row range
- Optional timeline range
- Measured values used by a detector
- Human-readable evidence summary

### Finding

Introduced in the MVP:

- Detector identifier and version
- Severity: information, warning, or critical
- Human-readable title and explanation
- Measured values that triggered the rule
- One or more evidence references to exact normalized entities and raw rows
- Suggested remediation
- Optional estimated impact, clearly labeled as an estimate

The internal model remains typed and Codex-oriented until another harness is intentionally added in the complete-product phase. The pre-MVP does not introduce an adapter registry, generic event schema, or OpenTelemetry-compatible attribute bag merely for possible future sources.

## Delivery Phases

### Phase 0: Pre-MVP — Trace Viewer

**Purpose:** Prove that Harness Trace can reliably turn real Codex history into a useful session-viewing experience.

**Included:**

- Local development launch with one command
- Read-only discovery of local Codex sessions from an explicitly configured path
- Session list ordered by most recent activity
- Basic search by title or repository path
- Session detail view with title, repository, timestamps, duration, and available token totals
- Chronological trace stream grouped by turns, inferences, and tool spans
- Expandable source payload and row provenance for every normalized entity
- Five-second polling with stable selection across unchanged refreshes
- In-memory fingerprint cache with no persistent database
- Clear rendering for partial, malformed, or still-running sessions
- Basic dark interface derived from the approved Figma direction

**Excluded:**

- Suspicion scoring
- Findings or recommendations
- Repository analytics
- Persistent database
- Multi-lane graphical timeline
- Subagent tree visualization
- Desktop packaging
- Non-Codex sources

**Human review gate:**

- Review at least five real sessions of different sizes.
- Confirm that session ordering and metadata are trustworthy.
- Compare the event stream against source JSONL records.
- Verify that malformed records degrade locally instead of hiding an entire session.
- Verify that an incomplete trailing JSONL line does not corrupt earlier records.
- Poll an unchanged and then an appended session; confirm stable identifiers and correct incremental refresh behavior.
- Decide whether the basic session viewer is useful enough to continue.

The phase is complete only after the reviewer records **accept**, **revise**, or **stop**. MVP work does not begin without an explicit **accept**.

### Phase 1: Functional MVP — Session Investigator

**Purpose:** Deliver the core product promise for a solo Codex user.

**Included:**

- Automatic discovery across local Codex session locations
- Repository grouping
- Suspicious Sessions home ranked by deterministic signals
- Session summary metrics for duration, tokens, context pressure, tool calls, and findings
- Multi-lane execution timeline for primary and subagent activity
- Initial detector set:
  - repeated waits without observable progress
  - repeated tool failures or retries
  - unchanged file rereads
  - unusually large tool output
  - high context utilization
  - long-running or timed-out tools
- Finding cards with severity, measured evidence, and exact normalized-entity and raw-row links
- Event inspector with normalized details and raw payload
- Plain-language remediation for each detector
- Filters for repository, severity, and time range
- SQLite index only if pre-MVP measurements show that direct scanning is too slow
- Diagnostics derived from normalized traces rather than persisted inside source or session records

**Excluded:**

- AI-generated diagnoses
- Cross-session baselines and regression alerts
- Team sharing
- Hosted accounts
- Non-Codex harnesses
- Automatic source-code changes

**Human review gate:**

- Investigate at least ten real sessions, including known good and known inefficient runs.
- Confirm each finding against its raw evidence.
- Record false positives and missed obvious problems.
- Time three investigations; the target is a credible explanation within one minute.
- Review readability at the approved desktop sizes.
- Approve, revise, or stop before additional feature work.

### Phase 2: Repository Intelligence

**Purpose:** Move from isolated session debugging to understanding recurring repository-level behavior.

**Included:**

- Repository dashboard
- Session history and metric trends
- Baselines calculated from comparable sessions in the same repository
- Before-and-after session comparison
- Recurring finding aggregation
- Frequently reread files and context-churn views
- Detector threshold controls where a fixed global threshold proves inadequate
- Exportable local report containing summaries and evidence references

**Review focus:** whether trends reveal recurring behavior that individual sessions do not, whether comparisons are fair, and whether aggregation remains understandable without statistical jargon.

### Phase 3: Optimization Loop

**Purpose:** Help the developer verify that workflow changes improve later sessions.

**Included:**

- Recommendation tracking without modifying the user's repository
- Mark a recommendation as tried, dismissed, or resolved
- Compare subsequent sessions against the relevant baseline
- Regression indicators for time, tokens, context, and repeated findings
- Additional detectors selected from observed user sessions, not a speculative detector backlog
- Performance work needed for large local histories
- Packaged desktop application if review shows that command-line launch and browser delivery are a meaningful usability barrier

**Review focus:** whether recommendations lead to measurable improvements and whether the application remains calm and comprehensible as history accumulates.

### Phase 4: Complete Product

**Purpose:** Deliver a polished local observability product after the Codex workflow has proven durable.

**Included:**

- Stable local indexing and migrations
- Fast search across large histories
- Complete accessibility and keyboard navigation pass
- Robust import, backup, reset, and recovery workflows
- User-authored deterministic rules with a constrained rule format
- Documented data model and detector contract
- Additional coding harnesses added one at a time through explicit adapters
- Optional shareable sanitized report files; raw local payloads are excluded by default
- Installer, updates, diagnostics, and release documentation

Team accounts, hosted storage, remote ingestion, and model-generated diagnoses remain separate product decisions. They are not implied by the definition of a complete local product.

## Phase-Gate Process

Every phase follows the same sequence:

1. Write and review that phase's implementation plan.
2. Build the smallest complete vertical slice.
3. Run automated verification appropriate to the risk.
4. Demonstrate the phase using real Codex sessions.
5. Record human review findings and requested revisions.
6. Resolve required revisions.
7. Receive explicit approval before planning the next phase.

Human review is a release requirement, not an informal checkpoint. A phase can be stopped when its value does not justify the next level of complexity.

## Verification Strategy

The project does **not** use a TDD workflow.

Implementation proceeds in small vertical slices, followed by focused verification:

- Parser fixtures verify representative Codex records, malformed lines, missing fields, and evolving event shapes.
- Normalizer verification confirms that repeated transformation of the same records produces the same hierarchy and identifiers.
- Structural-pairing fixtures verify call/result and parent/child relationships independently of timestamp proximity.
- Detector fixtures verify that known event sequences produce stable findings and evidence references.
- Type checking and production builds run before every review gate.
- A small set of interface checks covers navigation and critical rendering paths after those paths exist.
- Manual review uses real local sessions and compares normalized output with source records.
- Snapshot-heavy testing, broad mocking, and coverage targets are avoided unless a demonstrated regression risk justifies them.

Automated tests protect parsing, evidence, and migrations because errors there would undermine trust. Human review evaluates usefulness, clarity, and investigation speed.

## Error and Privacy Behavior

- Session files are opened read-only.
- One malformed record produces an event-level warning rather than invalidating all usable records.
- An incomplete final JSONL line is treated as an in-progress write and excluded until it becomes complete.
- An unreadable file remains visible with a concise error and source path.
- Unsupported event shapes retain their raw payload and render as unknown events.
- No trace content leaves the machine in the initial product.
- Reports require an explicit export action and show exactly what will be included.
- Harness Trace never runs commands found inside trace data.

## Success Measures

### Pre-MVP

- Five varied real sessions render without losing usable events.
- A reviewer can locate a specific tool call and inspect its raw payload.
- Direct comparison with source records finds no unexplained reordering.
- Repeated polling of an unchanged file preserves all user-visible identifiers.
- Appending a complete record refreshes the affected session without rebuilding unrelated sessions.

### MVP

- Three timed investigations reach a credible explanation within one minute.
- Every finding links to exact supporting evidence.
- Reviewers consider the suspicious-session ranking more useful than chronological browsing alone.
- False positives are understandable and correctable through detector refinement.

### Later Phases

- Repository trends reveal recurring patterns not obvious in individual sessions.
- Before-and-after comparisons support or reject optimization claims with measured values.
- Large histories remain responsive on the reviewer's actual machine.

## Deliberately Deferred Decisions

The following decisions are made only at the review gate where they become necessary:

- SQLite versus direct filesystem scanning
- Desktop packaging technology
- Second coding harness
- User-authored rule syntax
- Sanitized report format
- Hosted or collaborative features

Deferring these choices is intentional. None is required to prove the core investigation workflow.
