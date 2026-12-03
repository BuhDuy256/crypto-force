# Task 12: Design Search Security and Reconcile Architecture

Read this file to execute one Phase 4 task and record its evidence.

## Goal

Use Tasks 9 through 11 as inputs. Define owner and expiry checks on all reads, commands, downloads, WS, Save, and Re-test. Cover same-origin mutations, socket authentication/revocation, worker payload trust, account deletion fencing, bounded resource use, safe logging, and independent Library copies. Label operational controls as delegated technical decisions with reasons. Reconcile cross-document names and planned status. Update the architecture driver matrix and Phase 3 handoff links. Correct adjacent stale implementation claims only when source proves the correction. Preserve accepted ADR decisions.

## Inputs

Read [Global Constraints and Task protocol](../README.md).
Read [Phase 4 Execution Design](phase-4-design.md).
Read Discovery requirements and architecture conventions.
Read preceding Phase 4 reports before editing.

## Files

- `docs/architecture/23-security.md`
- `docs/architecture/README.md`
- `docs/architecture/15-search.md`
- `docs/architecture/14-evaluation.md`
- `docs/architecture/20-state-machine.md`
- `docs/architecture/21-database.md`
- `docs/architecture/22-api-endpoints.md`
- `docs/architecture/30-decisions.md`
- This task file.
- `../README.md`.
- `../reports/README.md`.
- `../reports/task-12-design-search-security.md`.

The orchestrator may expand this list when a Phase 4 contradiction requires a related document correction.
Record that resolution.
The orchestrator includes 14-evaluation.md to replace its stale future-design claim with links to the Phase 4 ranking design.
Keep the Score formula and existing evaluator decisions unchanged.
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
