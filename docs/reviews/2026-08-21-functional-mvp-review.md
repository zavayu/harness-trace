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

- Status: Pending human review

## Gate E — MVP Acceptance

- Status: Pending human review

## Detector Calibration

| Detector | Version | False positives | Missed patterns | Decision |
|---|---:|---:|---:|---|
