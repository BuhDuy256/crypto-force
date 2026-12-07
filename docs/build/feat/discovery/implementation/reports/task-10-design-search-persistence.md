# Task 10 Execution Report

Read this file for the Search schema, Top-K decisions, source evidence, and verification limits.

## Purpose and result

Define persistence for the Task 9 lifecycle and preserve owner-scoped Search results.
The database design and ADR-025 are complete.
Runtime implementation remains outside this task.
Task 13 supplies the independent review after the API and security designs.

## Sources consulted

| Source                                     | Evidence                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Phase 4 execution design and Task 9 report | Lifecycle, clock, ordered acceptance, recovery, capacity, verification baseline             |
| Discovery UC                               | Score Top-K, stable ties, zero trades, audit, snapshots, expiry, Retry, account deletion    |
| Documentation and architecture conventions | Vietnamese architecture, citations, accepted ADR protection, document boundaries            |
| Local architecture and review skills       | Drivers, source checks, ADR trade-offs, independent review                                  |
| Global ASD-STE100 skill                    | English and Vietnamese structural checks                                                    |
| LESSONS.md                                 | Evidence limits and actual-source checks                                                    |
| Shared Search schema                       | Configuration contains seed and topK. Candidate has sequence, identity, definition          |
| Canonical identity source                  | Identity uses normalized executable definitions and paired block weights                    |
| Engine exports and run-backtest source     | ENGINE_VERSION exists and currently equals 1.1.0                                            |
| Evaluation source                          | calculateBacktestScore calculates Score. The inspected module has no separate Score version |
| Candle schema and validation source        | Engine uses increasing openTime and millisecond timeframe intervals                         |
| API schema index                           | It exports Auth, Strategy, and Backtest schemas. It exports no Search schema                |

Both Graphify queries ran before the corresponding source exploration.
Graphify truncated its output. Direct reads checked the cited claims.
No inferred graph relation serves as the sole evidence for a decision.

## Files changed

- `docs/architecture/21-database.md`: schema, constraints, indexes, snapshots, transaction units, ranking, cleanup.
- `docs/architecture/30-decisions.md`: appended ADR-025.
- `docs/build/feat/discovery/implementation/README.md`: marked Task 10 Done and linked this report.
- `docs/build/feat/discovery/implementation/plan/task-10-design-search-persistence.md`: completed the task checklist.
- `docs/build/feat/discovery/implementation/reports/README.md`: added the Task 10 report.
- This report.

Accepted ADR content remains unchanged.
Prettier can change table spacing in the changed documents.

## Decisions

| Decision                                                                                                  | Reason and trade-off                                                                                        |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Keep sessions, candidate ledger, attempts, snapshots, candle chunks, dispatch, and notifications separate | Preserve authoritative state without storing full candidate trades                                          |
| Reserve Start before input loading and publish input later                                                | Enforce one active session and include input time in the clock without keeping a DB lock during I/O         |
| Keep configuration immutable from reservation                                                             | Preserve seed and settings even when input loading fails                                                    |
| Make candle input immutable at publication                                                                | Permit complete atomic publication rather than partial replay input                                         |
| Share ready snapshots only within one owner                                                               | Avoid duplicating input on Retry. Keep input while any referencing session remains                          |
| Reload input on Retry after loading failure                                                               | No valid candle snapshot exists in this case. Preserve settings and seed without claiming identical candles |
| Keep candidate identity and hash separately                                                               | Bound the unique index. Compare full identity on a digest collision                                         |
| Keep attempt identity separate from candidate identity                                                    | Retry does not create a new candidate or reserve another result slot                                        |
| Keep physical permits after account deletion                                                              | Quarantined execution still consumes global capacity until stop proof exists                                |
| Keep operation tombstones until account deletion                                                          | A repeated expired Start key cannot silently create another session                                         |
| Derive Top-K from accepted eligible results                                                               | One authoritative ledger avoids maintaining a second ranking table                                          |
| Apply display sort outside the retained Score set                                                         | Preserve the approved Top-K semantics and stable generation-order ties                                      |
| Store finite numeric metrics without extra rounding                                                       | Avoid lexical sorting and ranking changes from display rounding                                             |
| Identify Score by an immutable artifact digest                                                            | The inspected Score module has no independent version. Do not invent a semver                               |
| Store closed candle records with a versioned byte format                                                  | Define exact units, ordering, and hash input independently of JSON formatting                               |
| Transition expired Paused sessions before reading                                                         | Retained results remain available after the automatic Failed transition                                     |
| Keep one durable notification row per terminal session                                                    | Repeated transport delivery cannot create another account notification                                      |

The orchestrator accepted the loading placeholder and the two Retry input paths.
The API task must distinguish retained input from reloaded input.
The snapshot format is an agent decision under delegated Phase 4 authority.
No new product retention or capacity value replaces a UC rule.

## Design scenarios inspected

| Scenario                                         | Design response                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Start response is lost                           | Operation key returns the existing session                                                   |
| Start crashes during input loading               | Session and immutable settings remain. Recovery can complete publication or fail the session |
| Input publication fails                          | Retry creates a new placeholder and reloads input with the same settings and seed            |
| Retry commits while source cleanup starts        | Session references and the snapshot FK prevent premature input deletion                      |
| Source expires before a later Retry session      | The later session retains the shared input                                                   |
| Repeated queue delivery                          | Attempt token, dispatch key, and accepted ledger prevent duplicate acceptance                |
| Later candidate completes first                  | Durable completion waits for the contiguous accepted prefix                                  |
| Candidate has zero trades                        | Evaluated increases. Best and Top-K exclude the candidate                                    |
| Score ties                                       | Max DD, Return, and generation sequence determine membership                                 |
| Display sort changes                             | Only the retained Score set changes order                                                    |
| Candidate leaves Top-K                           | Detail reads preserve its ID until expiry                                                    |
| Paused expires                                   | Lifecycle first creates Failed with terminal retention. Results remain readable              |
| Expired Start key repeats                        | The tombstone returns unavailable without a new session                                      |
| Account deletion finds an unreachable worker     | The transaction deletes product data. Anonymous quarantined permit waits for stop proof      |
| Transport delivers a terminal notification twice | Both deliveries use the same durable event identity                                          |

These checks inspect the design. They do not prove runtime outcomes.

## Architecture checklist

- [x] Drivers come from the Discovery UC and existing lifecycle.
- [x] The persistence view opens session, ledger, snapshot, dispatch, and capacity boundaries.
- [x] Transaction units define internal write boundaries for key flows.
- [x] ADR-025 records alternatives, risks, and reconsideration conditions.
- [x] Current-code claims use direct source reads.
- [x] The design links to UC limits instead of copying their values.
- [x] The architecture matrix already maps Discovery to persistence. Task 12 owns reconciliation.
- [ ] Task 13 must complete independent review after all Phase 4 task designs.

## Verification

Commands ran from `C:/Users/Duy/Desktop/crypto-force`.

| Command                                                                                                     | Exit | Result                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------ |
| `graphify query "SearchConfiguration SearchCandidate calculateBacktestScore database schema" --budget 1000` | 0    | Located contracts, evaluator, and schema exports                         |
| `graphify query "engine version generator version SearchCandidate identity" --budget 1200`                  | 0    | Located engine version, generator, canonical identity, and candle schema |
| `pnpm exec prettier --ignore-path .gitignore --write` with the six changed document paths                   | 0    | Formatted the changed documents                                          |
| `pnpm exec prettier --ignore-path .gitignore --check` with the same paths                                   | 0    | All matched files use Prettier style                                     |
| `uv run python -I` helper with `ste-lint-vi.py` on the new database section and ADR-025                     | 0    | Each section has zero findings                                           |
| `uv run python -I` helper with `ste-lint.py` on the task, report, plan index, and report index              | 0    | Zero hard findings. The plan index keeps one old passive-voice advisory  |
| `uv run python -I` baseline helper using UTF-8 bytes from `git show HEAD:<path>`                            | 0    | Findings match the old baseline by rule, match, and message              |
| Whole-file `ste-lint-vi.py --json` through the helper                                                       | 1    | Existing architecture findings remain. Counts follow                     |
| `pnpm check:docs`                                                                                           | 1    | Exactly 28 accepted old Knowledge problems. No new problem               |

The helpers call the global scripts under `C:/Users/Duy/.agents/skills/asd-ste100/scripts`.
They call each script with Python isolated mode and inspect each subprocess exit.
Section checks select the Search database heading and ADR-025 before References.
The database check includes the revised cleanup section.

| File                      | HEAD baseline           | Current                 |
| ------------------------- | ----------------------- | ----------------------- |
| Database                  | 21 hard, zero advisory  | 21 hard, zero advisory  |
| Decisions                 | 90 hard, one advisory   | 90 hard, one advisory   |
| Implementation plan index | Zero hard, one advisory | Zero hard, one advisory |
| Reports index             | Zero findings           | Zero findings           |

The Task 9 report records the older architecture baseline.
Whole-file failures come from unchanged text, not the new Search design.
No application test, typecheck, ESLint, graph update, or full `pnpm check` ran for these document changes.

## STOP and retry events

Patch retries corrected unrelated context and table spacing that did not match.
The first metadata script used `python`, which is not on PATH.
The corrected command used `uv run python -I` and succeeded.
The first English report lint found one hard synonym rotation and five passive-voice advisories.
The author changed the report text. The next report lint returned zero findings.
The orchestrator resolved input publication and loading-failure Retry within delegated scope.
No unresolved scope contradiction remains.

## Confidence and gaps

Confidence is high for consistency with the inspected UC and Task 9 lifecycle.
Concurrency, crash recovery, SQL execution plans, throughput, and deletion latency remain unmeasured.
Phase 5 must implement and test the constraints and transaction units.
Task 11 must define the wire distinction for a reloaded Retry input.
Task 12 must reconcile the driver matrix and adjacent stale implementation claims.
Task 13 must review this design independently.
No runtime code, migration, dependency, application test, commit, or push changed.
