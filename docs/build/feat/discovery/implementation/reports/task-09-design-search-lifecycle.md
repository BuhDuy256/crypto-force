# Task 9 Execution Report

Read this file for the Search lifecycle design, source evidence, decisions, and verification limits.

## Purpose and result

Define durable Search lifecycle and recovery before persistence and wire contracts.
The lifecycle design and ADR-024 are complete.
Runtime Search remains unimplemented.
The independent phase review follows Task 12.

## Sources consulted

| Source                                     | Read and finding                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Discovery UC                               | Controls, logical rounds, budgets, retries, failure streaks, retention, and account deletion          |
| Phase 4 execution design                   | Scope, delegated decisions, task order, and acceptance gate                                           |
| Engine Search types                        | StrategyGenerator.next returns SearchCandidate or null. SearchSpace exposes bigint counts and warm-up |
| Worker bootstrap                           | Existing Backtest handler, thread pool, candle source, progress bus, and orphan sweeper               |
| State machine                              | Existing process and Auth lifecycles, plus the missing Search lifecycle                               |
| ADR-022 and ADR-023                        | Finite generation, identity, and seeded prefix replay                                                 |
| Documentation and architecture conventions | Topic boundaries, citations, implementation status, diagrams, and accepted ADR rules                  |
| LESSONS.md                                 | Checked environment claims and evidence limits                                                        |

Graphify located the inspected source paths before source reads.
The source checks covered the named files.
They do not prove production deployment behavior.

## Files changed

- `docs/architecture/20-state-machine.md`: added Search ownership, transitions, clock, result order, capacity, retry, and crash handling.
- `docs/architecture/30-decisions.md`: appended ADR-024.
- `docs/build/feat/discovery/implementation/README.md`: marked Task 9 Done and fixed task-table separation.
- `docs/build/feat/discovery/implementation/plan/task-09-design-search-lifecycle.md`: completed the checklist.
- `docs/build/feat/discovery/implementation/reports/README.md`: added this report.
- This report.

Prettier formatted the changed files with `--ignore-path .gitignore`.
The root ignore file otherwise excludes Markdown.
Formatting can change table padding outside the new sections.
Accepted ADR decisions remain unchanged.

## Decisions and rationale

| Decision                                                            | Reason and trade-off                                                                                              |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Persist session state and serialize writes on its row               | Protect controls and accepted counters across processes. Keep engine work outside the transaction                 |
| Separate command revision from display revision                     | Progress ticks must not invalidate an otherwise current control                                                   |
| Persist completion before ordered acceptance                        | Preserve failure streaks and round semantics. A slow earlier candidate can delay later results                    |
| Keep emitted prefix separate from Evaluated                         | A restart must not skip failed or pending candidate positions                                                     |
| Separate budget reservations from physical permits                  | Prevent successful-result overshoot and duplicate CPU admission                                                   |
| Drain admitted work during Pausing                                  | Preserve valid work and partial rounds. No new candidate admission occurs                                         |
| Use database time                                                   | Include capacity wait and recovery without relying on browser or process clocks                                   |
| Fence expired coordinator ownership                                 | Reject late writes from old owners                                                                                |
| Quarantine uncertain physical permits                               | Lease expiry cannot prove that a thread stopped. Capacity can remain unavailable until supervisor evidence exists |
| Bound unsafe recovery with the existing infrastructure retry policy | Fail the session rather than silently exceed capacity. Quarantined permits still require proof before release     |
| Prefer completion conditions over a simultaneous failure streak     | The orchestrator accepted this resolution under user delegation. Preserve final errors in audit                   |
| Persist terminal notification intent in the terminal transaction    | Recover delivery after crashes without creating another account notification                                      |

The orchestrator accepted unchanged STE findings in existing text.
New or changed text must contain no hard STE finding.
This scope preserves accepted ADR content and avoids unrelated prose changes.

The design proposes a one-second deadline scan.
It proposes a thirty-second coordinator lease with five-second renewal.
The document records delegation and reasons for these operational values.
These values do not replace UC retry schedules or Search budgets.

## Design scenarios inspected

| Scenario                                            | Design response                                                                        |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Duplicate Start after a lost response               | Operation key returns the same session                                                 |
| Pause races Stop                                    | Session lock and command revision choose one transition. A valid Stop can stop Pausing |
| Deadline arrives during drain                       | Deadline prevents acceptance and completes the session before Paused                   |
| Later sequence finishes first                       | Persist completion, keep its budget reservation, and wait for the earlier sequence     |
| Result repeats after queue delivery repeats         | Accepted ledger state prevents a second count                                          |
| Crash before enqueue                                | Durable dispatch intent permits another delivery                                       |
| Crash after completion but before acceptance        | Apply the retained completion without another backtest                                 |
| Crash after acceptance before queue acknowledgement | Re-delivery reads the accepted ledger result                                           |
| Old coordinator returns after lease expiry          | Fencing rejects its writes                                                             |
| Worker becomes unreachable                          | Quarantine its physical permit. Bounded recovery can fail the session                  |
| Stop occurs while results wait                      | Terminal transition discards unapplied work and fences late completion                 |
| Account deletion races delivery                     | Ownership removal and fencing prevent restored results and notifications               |

These outcomes describe document inspection.
No runtime fault injection or integration test ran.

## Verification

Commands ran from `C:/Users/Duy/Desktop/crypto-force`.

| Command                                                                                                                                     | Exit | Result                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------- |
| `graphify query "StrategyGenerator SearchCandidate createBacktestJobHandler createOrphanRunSweeper createBacktestThreadPool" --budget 1000` | 0    | Located source boundaries. The graph truncated its output. Source reads checked the selected claims |
| `pnpm exec prettier --ignore-path .gitignore --write` with changed Markdown paths                                                           | 0    | Formatted changed documents                                                                         |
| `pnpm exec prettier --ignore-path .gitignore --check` with changed Markdown paths                                                           | 0    | All matched files use Prettier style                                                                |
| Vietnamese STE lint on the new Search section through `uv run python -I`                                                                    | 0    | Zero findings                                                                                       |
| Vietnamese STE lint on ADR-024 through `uv run python -I`                                                                                   | 0    | Zero findings                                                                                       |
| English STE lint on the task and report                                                                                                     | 0    | Zero hard findings                                                                                  |
| `pnpm check:docs`                                                                                                                           | 1    | Exactly the accepted 28 existing knowledge-document problems. No new problem                        |
| Whole-file Vietnamese STE comparison against HEAD                                                                                           | 1    | Existing findings remain. Counts and locations follow                                               |

The UTF-8 comparison helper read HEAD with `git show` through Python subprocess bytes.
It passed that input and current file bytes to the linter.
Section checks selected the new Search heading and ADR-024 before References.

| File          | HEAD findings         | Current findings      |
| ------------- | --------------------- | --------------------- |
| State machine | 21 hard, no advisory  | 20 hard, no advisory  |
| Decisions     | 90 hard, one advisory | 90 hard, one advisory |

State-machine HEAD findings occur on lines 34, 55, 89, 179, 180, 206, 212, 213, 214, 218, 233, 234, and 235.
Current locations are 36, 57, 91, 181, 182, 208, 214, 215, 216, 405, 420, and 421.
Some lines contain multiple findings.
Replacing the obsolete Search risk sentence removed one existing semicolon.

Decisions findings remain on these lines:

- 11, 19, 20, 33, 50, 51, 52, 85, 118, 130, 151, 173, 178, 179, 206, 215, 286, 300, 301, 303.
- 307, 312, 316, 317, 326, 339, 340, 341, 345, 350, 355, 364, 377, 378, 379, 394, 402, 416, 434, 452.
- 466, 478, 497, 512, 513, 514, 519, 537, 553, 572, 605, 618, 619, 621, 622, 640, 653, 654, 672, 688.
- 694, 708, 723, 724, 725, 726, 730, 734, 739.

## STOP and retry events

The first whole-file STE run found existing violations.
The orchestrator accepted the unchanged baseline and required clean added text.
The first PowerShell pipeline for HEAD lost Vietnamese text.
The author used Python subprocess bytes for the UTF-8 baseline.
The first section helper used a Vietnamese selector through PowerShell and could not locate the heading.
The author replaced that selector with an ASCII heading search.
An added synonym caused a whole-file finding in an older ADR.
The author changed the new synonym and restored the original finding count.

English report lint found synonym rotation and a long list. The author used consistent verbs and divided the list.

No unresolved STOP condition remains.

## Confidence and handoff

Confidence is high for consistency with the inspected UC and generator boundaries.
Task 10 must define concrete schema and atomic write units.
Task 11 must define HTTP and WS fields.
Task 12 must reconcile adjacent stale Backtest implementation claims.
The independent phase review remains required.

These checks do not prove actual crash recovery, concurrency, fairness, timeout latency, notification delivery, or throughput.
No application code, migration, dependency, benchmark, commit, or push changed.
