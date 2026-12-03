# Task 13: Review Phase 4 Search Design

Read this file to execute one Phase 4 task and record its evidence.

## Goal

Perform independent review and scoped document checks. Read the complete Phase 4 diff and new files. Apply review-change with a fresh context. Use the scenario list in phase-4-design.md. Report findings with file, line, evidence, and severity before changing any design. Do not edit architecture. Record scenario outcomes as design inspection, never runtime test results. Include Phase 4 exit mapping and Phase 5 handoff risks. Mark this task done only after the orchestrator resolves findings and the reviewer checks the corrections.

## Inputs

Read [Global Constraints and Task protocol](../README.md).
Read [Phase 4 Execution Design](phase-4-design.md).
Read Discovery requirements and architecture conventions.
Read preceding Phase 4 reports before editing.

## Files

- This task file.
- `../README.md`.
- `../reports/README.md`.
- `../reports/task-13-verify-search-design.md`.

The orchestrator may expand this list when a Phase 4 contradiction requires a related document correction.
Record that resolution.
Do not change application code, migrations, dependencies, or global configuration.

## Steps

- [x] Read inputs and check current source claims.
- [x] Complete the scoped design or review.
- [x] Run scoped verification and resolve local findings.
- [x] Write the report file and stop.

## Verification

Use the Phase 4 verification gate.
Run Prettier and the appropriate STE linter on every changed document.
Run `pnpm check:docs`.
Compare failures with the accepted 28-problem baseline.
Report commands, exits, retry events, sources, confidence, and limits.
Do not claim runtime behavior from document inspection.
Do not commit or push.
