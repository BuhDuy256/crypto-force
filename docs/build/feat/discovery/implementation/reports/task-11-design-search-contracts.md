# Task 11 Execution Report

Read this file for the Search wire contracts, decisions, source evidence, and verification limits.

## Result

The Search HTTP and WebSocket design and ADR-026 are complete.
These documents define future contracts. They do not implement endpoints.
Task 13 supplies the independent review after Task 12.

## Sources

| Source                                                                  | Evidence                                                                                    |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Phase 4 execution design and implementation plan                        | Scope, delegated decisions, task order, verification gate                                   |
| Task 9 report and lifecycle document                                    | Commands, separate revisions, ordered acceptance, fencing, clock, recovery                  |
| Task 10 report and database document                                    | Snapshot publication, two Retry input modes, ledger, tombstones, durable notifications      |
| Discovery UC                                                            | Pre-Start sizing and seed, controls, ranking, retention, audit, ownership, Re-test matching |
| Documentation, architecture, Mermaid, and project structure conventions | Document boundaries, references, language, shared contracts                                 |
| LESSONS.md                                                              | Current-source evidence and report limits                                                   |
| write-architecture-doc and review-change skills                         | Drivers, decisions, source checks, independent review requirements                          |
| Global asd-ste100 skill                                                 | English and Vietnamese structural checks                                                    |
| apps/web/app/api/discovery.ts                                           | Current client paths and response parsing                                                   |
| apps/web/mocks/discovery.handlers.ts                                    | Existing MSW paths and timer simulation                                                     |
| apps/web/app/utils/discovery.ts                                         | UI-local method, idle state, counters, and candidate fields                                 |
| packages/shared/src/schemas/search.schema.ts                            | Configuration, concrete seed, methods, candidate identity and sequence                      |
| packages/shared/src/schemas/backtest.schema.ts                          | Evaluation fields and validation                                                            |
| packages/engine/src/search/types.ts                                     | Bigint domain size, excluded count, and warm-up                                             |

Graphify queries preceded source exploration for Discovery/MSW and Backtest configuration.
Direct source reads checked the relevant graph results.
The graph truncated both responses. No inferred relation serves as sole evidence.

## Decisions

| Decision                                                                  | Reason and cost                                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Use /api/search as the canonical prefix                                   | Explicit session identity replaces implicit MSW state. Phase 5 must migrate consumers together    |
| Add preflight with a concrete seed, exact counts, warm-up, and digest     | The user sees the actual domain before Start. Start must check the digest again                   |
| Reserve Start before input loading                                        | Reuse the Task 10 durable reservation and preserve settings if loading fails                      |
| Expose retained_snapshot and reload_input Retry modes                     | Retain ready input. Reload only when the source failed before input publication                   |
| Use operation keys for Start and Retry                                    | A lost response cannot create another session. Tombstones consume metadata until account deletion |
| Use command revision for controls and event revision for reads            | Progress does not invalidate a valid command. Separate reads must reject mismatched snapshots     |
| Return session, first Leaderboard page, and optional candidate atomically | Clients can recover from revision conflicts without an endless pair of stale reads                |
| Keep Score membership separate from display sort                          | Preserve the approved Top-K and tie rules                                                         |
| Match Library by name and canonical definition for Re-test                | Preserve Library identity only for an exact match. Otherwise return an unsaved draft              |
| Copy immutable definitions on Save                                        | Library data survives Search expiry without a Search FK                                           |
| Use bounded keyset pages and signed cursors                               | Bound response size and prevent cross-owner or changed-filter cursor use                          |
| Return bounded attempt history in audit                                   | Display candidate retries without storing full trades                                             |
| Use owner-scoped WS hints and durable notification reads                  | REST recovers state after missed events. WS does not need an event replay log                     |
| Keep queue and bus payloads small                                         | Durable records own input, results, fencing, and state                                            |
| Mask missing, foreign, and expired resources with the same 404            | Do not disclose ownership or retention details                                                    |

The orchestrator accepted /api/search and requested the atomic read, exact Re-test match, and bounded attempt history.
The API design includes the existing MSW replacement map.
Accepted ADRs remain unchanged. ADR-026 records the new contract trade-offs.

## Files changed

- docs/architecture/22-api-endpoints.md: Search endpoints, types, errors, pages, WS, ports, MSW map, and driver row.
- docs/architecture/30-decisions.md: appended ADR-026.
- docs/build/feat/discovery/implementation/README.md: Task 11 status and report link.
- docs/build/feat/discovery/implementation/plan/task-11-design-search-contracts.md: completed checklist.
- docs/build/feat/discovery/implementation/reports/README.md: added the report row.
- This report.

## Verification

Commands ran from C:/Users/Duy/Desktop/crypto-force.

| Command                                                                                 | Exit | Result                                                                    |
| --------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------- |
| graphify query for Discovery clients and MSW handlers                                   | 0    | Located client, handlers, and UI schema                                   |
| graphify query for Backtest configuration                                               | 0    | Located the shared Backtest schema                                        |
| pnpm exec prettier --ignore-path .gitignore --write with the six changed document paths | 0    | Formatted all changed documents                                           |
| pnpm exec prettier --ignore-path .gitignore --check with the same paths                 | 0    | All changed documents pass                                                |
| uv run python -I helper calling ste-lint-vi.py on the added Search section and ADR-026  | 0    | Zero hard findings and zero advisory findings                             |
| uv run python -I helper calling ste-lint.py on the task, report, and indexes            | 0    | Zero hard findings                                                        |
| uv run python -I baseline helper using HEAD blob bytes                                  | 0    | Existing architecture findings remain unchanged                           |
| Whole-file ste-lint-vi.py through the helper                                            | 1    | Existing findings remain: API 33 hard, decisions 90 hard and one advisory |
| pnpm check:docs                                                                         | 1    | The same 28 old Knowledge problems. No new problem                        |

The helpers call scripts under C:/Users/Duy/.agents/skills/asd-ste100/scripts with Python isolated mode.
The API check includes the added driver and reference entries.
Baseline comparison uses rule, matched text, and message rather than shifted line numbers.
Application tests, typecheck, ESLint, graph updates, and pnpm check did not run for document changes.

## Retry events

The first PowerShell stdin write lost Vietnamese characters because its encoding was not UTF-8.
The author removed the damaged ADR and rewrote the Search section and ADR with apply_patch.
The first section-lint helper could not find the damaged heading. The corrected helper succeeded.
One baseline helper could not print Unicode findings. ASCII JSON output exposed the new finding.
Whole-file lint found one new synonym rotation across ADR sections.
The author changed the added verb to match the existing term. The next comparison matched the baseline.
Report lint found two synonym rotations. The author changed the added words and repeated lint.
The author corrected a separated driver row and a report-link update before final formatting.

Root review found raw union pipes in Markdown table cells and an incomplete Re-test response row.
The author escaped the pipes and added the missing fields. A row-width check found no extra columns.

## Confidence and handoffs

Confidence is high for consistency with the inspected UC, lifecycle, and persistence design.
Source inspection does not prove runtime behavior, transaction isolation, throughput, or replay availability.
Task 12 must reconcile the driver matrix and define fallback revalidation cadence and Search connection quotas.
Task 12 must reconcile excludedCount in the API with the snapshot storage catalog, which currently lacks excluded_count.
The orchestrator received that storage handoff. Task 11 did not change the Task 10 schema or accepted ADR.
Task 13 must complete independent review before Phase 4 acceptance.
Phase 5 must implement the contracts and test concurrency, expiry, duplicate delivery, and reconnect races.
No runtime code, migration, dependency, commit, or push changed.
