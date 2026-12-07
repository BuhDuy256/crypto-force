# Task 9: Design Search Lifecycle and Recovery

Read this file to execute one Phase 4 task and record its evidence.

## Goal

Define a transition table and state diagram. Define command revisions, ordered result acceptance, candidate reservations, partial rounds, active time, retries, fair durable permits, fencing, crash recovery, and terminal notification intent. Cover DI-03, DI-15–DI-31, DI-63, DI-70–DI-90, DI-100, DI-109–DI-114, and DI-117. Append ADR-024. Keep database field design with Task 10 and wire contracts with Task 11.

## Inputs

Read [Global Constraints and Task protocol](../README.md).
Read [Phase 4 Execution Design](phase-4-design.md).
Read Discovery requirements and architecture conventions.
Read preceding Phase 4 reports before editing.

## Files

- `docs/architecture/20-state-machine.md`
- `docs/architecture/30-decisions.md`
- This task file.
- `../README.md`.
- `../reports/README.md`.
- `../reports/task-09-design-search-lifecycle.md`.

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
