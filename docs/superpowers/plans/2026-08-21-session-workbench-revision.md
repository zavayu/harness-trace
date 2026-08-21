# Pre-MVP Session Workbench Revision

**Status:** Approved design direction, implementation in progress  
**Scope:** Codex-only pre-MVP viewer revision  
**Testing approach:** Focused checks after implementation; no TDD methodology.

## Goal

Replace the vertically growing trace hierarchy with a fixed-height workbench that makes a Codex session understandable at a glance and inspectable in full:

- A scrollable, project-grouped session sidebar.
- A fixed session landing area with trustworthy metrics and lightweight context/tool charts.
- A chronological transcript whose compact rows explicitly identify operator input, model output, thinking, tool calls, and final responses.
- Expandable rows for the full human-readable content, including exact tool input and output when Codex recorded it.
- Raw JSONL evidence retained as a secondary, contextual drawer rather than the primary reading path.

## Implementation sequence

1. Extend the shared normalized session contract with transcript entries and derived dashboard metrics.
2. Build transcript entries from preserved Codex records without changing the read-only ingestion path or source-row provenance.
3. Replace the session list with project groups and keep its existing polling/selection behavior.
4. Replace the detail hierarchy with a fixed dashboard and scrollable transcript; keep raw evidence available from transcript rows.
5. Add focused post-implementation normalization coverage for transcript categorization and tool input/output pairing.
6. Run the full verification/build and pause for revised Human Review Gate C.

## Deliberate limits

This revision does not add detectors, findings, repository analytics, persistence, external harnesses, or a graphical timeline. It improves only the pre-MVP session-viewing experience.
