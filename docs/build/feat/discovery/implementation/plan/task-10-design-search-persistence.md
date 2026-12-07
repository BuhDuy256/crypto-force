# Task 10: Design Search Persistence and Top-K

Read this file to execute one Phase 4 task and record its evidence.

## Goal

Use Task 9 lifecycle as input. Define concrete tables and columns for sessions, candidates, attempts, snapshots, permits, durable dispatch, and terminal notifications. Define PK, FK, unique constraints, status checks, partial indexes, owner scope, atomic write units, snapshot retry references, expiry, and deletion. Provide a Score Top-K query shape and display-sort tie-break mapping. Cover numeric precision, zero trades, candidate identity, out-of-Top-K access, cleanup, and idempotency after expiry. Append ADR-025.

## Inputs

Read [Global Constraints and Task protocol](../README.md).
Read [Phase 4 Execution Design](phase-4-design.md).
Read Discovery requirements and architecture conventions.
Read preceding Phase 4 reports before editing.

## Files

- `docs/architecture/21-database.md`
- `docs/architecture/30-decisions.md`
- This task file.
- `../README.md`.
- `../reports/README.md`.
- `../reports/task-10-design-search-persistence.md`.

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
