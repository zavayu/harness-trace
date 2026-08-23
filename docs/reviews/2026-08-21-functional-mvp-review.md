# Functional MVP Review

This record contains measurements and decisions only. Do not add prompts, model output, raw JSONL, sensitive paths, or other trace payloads.

## Gate A — Performance

- Status: Accepted
- Sessions reviewed: Human review of the Slice A local application
- Measurements: Automated local API check on 2026-08-22 returned a 357,205-byte session-detail response with no transcript field; the corresponding transcript request returned 10 of 240 turns on page 1.
- Required revisions: None

## Gate B — Diagnostic Foundation

- Status: Accepted
- Sessions reviewed: Human review of the Slice B local diagnostic results
- Measurements: Automated local API check on 2026-08-22 returned supported coverage for both initial detectors and three warning/high-confidence slow-operation findings in one real session.
- Required revisions: None

## Gate C — Initial Detector Set

- Status: Accepted
- Sessions reviewed: Human review of Slice C detector calibration
- Measurements: Initial detector coverage and threshold behavior reviewed in the local application.
- Required revisions: None

## Gate D — Investigation Interface

- Status: Accepted
- Sessions reviewed: Human review of the Slice D investigation workflow and subsequent navigation refinements.
- Measurements: Needs Attention ranking, compact session diagnostics, paged Diagnostics results, evidence-to-transcript navigation, raw source inspection, and context-chart inference navigation were reviewed in the local application.
- Required revisions: Implemented compact diagnostics summary, paged diagnostics browser, full-history context bins, numbered findings, and one-shot evidence focus.

## Gate E — MVP Acceptance

- Status: Pending human review

## Detector Calibration

| Detector | Version | False positives | Missed patterns | Decision |
|---|---:|---:|---:|---|
| All initial detectors | Current | Pending manual calibration | Pending manual calibration | Automated inventory prepared: 10 varied sessions selected; no active session was available in this local history. |

## Slice E Preparation

- Automated inventory: 44 locally discovered sessions (43 complete, 1 aborted); 10 sessions currently have no diagnostic findings.
- Calibration sample: 10 varied sessions selected across small and large histories, no-finding sessions, sessions with warnings/critical findings, and the aborted session. All six detectors report supported coverage in the sampled diagnostic responses.
- Remaining human review: Confirm representative findings against raw provenance, review a newly active session when available, and time three end-to-end investigations from Needs Attention to evidence-backed explanation.

## Slice E — Memory calibration

- Corpus: 44 logical sessions from 164 discovered rollout files; no trace content recorded here.
- Fresh production server after compact indexing: 654,249,984-byte working set and 682,868,736-byte private memory.
- After opening four session-detail views, then transcript and diagnostics for one selected session: 1,358,303,232-byte working set and 1,404,145,664-byte private memory.
- Route checks: all four detail requests returned 200; transcript paging returned 286 turns for the selected session; diagnostics paging returned 151 findings. No content was copied into this review record.
- Remaining human review: Confirm cache-miss responsiveness, raw evidence parity, and acceptable memory tradeoff in the local UI.
