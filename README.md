# Harness Trace

Harness Trace is a local, read-only viewer for Codex session history. It reconstructs session, turn, inference, and tool-call structure from local JSONL files without uploading, modifying, or transmitting trace data.

## Run locally

```powershell
npm install
npm run dev
npm run verify
npm run build
npm run start
```

Development and production both listen on `http://127.0.0.1:4173` by default. Set `HARNESS_TRACE_PORT` to use a different production port.

## Session source

Harness Trace resolves the Codex sessions directory in this order:

1. `HARNESS_TRACE_SESSIONS_DIR`
2. `CODEX_HOME/sessions`
3. `~/.codex/sessions`

It reads only `rollout-*.jsonl` files and never writes to the source directory. Set `HARNESS_TRACE_SESSIONS_DIR` to point at a separate directory when testing empty or fixture history.

## Current capabilities

- Codex-only local session discovery
- Tolerant JSONL parsing, including malformed-row warnings and incomplete live writes
- Deterministic turn, inference, and call-ID-based tool reconstruction
- Searchable recent-session list with five-second polling
- Hierarchical session inspection and raw source-row evidence
- Deterministic diagnostics with paged findings and trace-backed evidence navigation
- Session attention ranking and full-history context visualization
- Bounded in-memory trace retention

## Memory behavior

Harness Trace retains compact indexes for discovered sessions and at most three full traces in memory. Opening an older session can briefly reparse its local JSONL source; it never changes the trace, detector rules, or recorded findings.

## Not included yet

Recommendations, repository analytics, persistence, desktop packaging, non-Codex sources, authentication, and telemetry are intentionally deferred.
