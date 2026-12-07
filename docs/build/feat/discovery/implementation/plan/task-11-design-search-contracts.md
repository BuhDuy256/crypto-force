# Task 11: Design Search HTTP and WebSocket Contracts

Read this file to execute one Phase 4 task and record its evidence.

## Goal

Use Tasks 9 and 10 as inputs. Define exact future requests and responses for Start, active session, history, detail, Pause, Resume, Stop, and Retry. Define leaderboard and candidate responses. Define Re-test, Save, notifications, audit export, and candle download. Define bounded pagination and error envelopes. Define command revision and operation-key behavior, stale responses, owner masking, expiry, WS event revision and resync, durable notification access, and queue/bus ports. Map existing MSW paths to Phase 5 contracts. Append ADR-026. Do not implement endpoints.

## Inputs

Read [Global Constraints and Task protocol](../README.md).
Read [Phase 4 Execution Design](phase-4-design.md).
Read Discovery requirements and architecture conventions.
Read preceding Phase 4 reports before editing.

## Files

- `docs/architecture/22-api-endpoints.md`
- `docs/architecture/30-decisions.md`
- This task file.
- `../README.md`.
- `../reports/README.md`.
- `../reports/task-11-design-search-contracts.md`.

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
