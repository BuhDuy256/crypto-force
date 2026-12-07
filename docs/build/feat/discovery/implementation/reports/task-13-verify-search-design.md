# Task 13 Execution Report

Read this file for the independent Phase 4 review, findings, corrections, and verification limits.

## Result and scope

The independent document review is complete.
Two medium findings and one low finding required corrections.
The reviewer reported each finding before the authors changed the design.
The orchestrator resolved the decisions and assigned the corrections.
The reviewer then checked the corrections. No unresolved finding remains.
The reviewer left Phase 4 Active for the orchestrator's final decision.

The review covers the complete Phase 4 diff and new execution files.
The staged diff was empty. All changed tracked files were Markdown documents.
No application code, migration, dependency, commit, or push changed.
No runtime test ran.

## Sources and method

The reviewer read AGENTS.md, the review-change skill, and the global asd-ste100 skill.
The reviewer applied docs.md, architecture.md, mermaid.md, and applicable active lessons.
The applicable lessons covered proposed values, actual source evidence, and limits on verification claims.

Requirement sources were Discovery and Quality Attributes.
Design sources were architecture files 14, 15, 20, 21, 22, 23, 30, and the architecture index.
Execution sources were the implementation plan, Phase 4 design, Tasks 9 through 13, and preceding Phase 4 reports.
The reviewer inspected git diff, git diff --cached, and git status --short.

Graphify queries preceded source exploration.
Broad graph results were truncated, so source reads checked the selected claims.
No inferred graph relation served as the sole evidence.

| Source                                                        | Checked claim                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| packages/shared/src/schemas/search.schema.ts                  | Configuration, seed, method, stop conditions, topK, and candidate fields |
| packages/engine/src/search/types.ts                           | Generator next, version, indexed size, and warm-up boundaries            |
| packages/engine/src/index.ts and backtesting/run-backtest.ts  | ENGINE_VERSION export and millisecond candle timestamps                  |
| packages/engine/src/evaluation/evaluate-backtest.ts           | Existing Score rounding and absence of a separate Score version          |
| packages/shared/src/schemas/backtest.schema.ts                | Evaluation field names and existing Backtest validation                  |
| apps/worker/src/index.ts                                      | Backtest handler, pool, candle source, progress bus, and orphan sweeper  |
| apps/api/src/database/schema/index.ts and api/routes/index.ts | Existing application wiring has no Search schema or route                |
| apps/web/app/api/discovery.ts                                 | Current stub paths and local UI schema boundary                          |

## Findings and corrections

Line numbers in the first column identify the reviewed draft before correction.
The correction evidence describes the final inspected design.

| File and line                                                            | Finding                                                                | Evidence and correction                                                                                                                                                                                                                                                                                                 | Severity         |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| architecture/20-state-machine.md:423                                     | The Backtest risk still described its WebSocket gateway as future work | The updated ownership table names the existing gateway. API bootstrap instantiates it. The author limited the delayed-session risk to screens without an open socket and identified both implemented gateways                                                                                                           | Low, resolved    |
| architecture/README.md:51                                                | The driver matrix omitted Search quality scenarios QA-21 through QA-25 | The matrix had no explicit Search latency, throughput, freshness, recovery, or convergence mapping. Five new rows now identify design owners and Phase 5/6 measurements. Lifecycle and API explain the corresponding paths                                                                                              | Medium, resolved |
| architecture/21-database.md:268 and architecture/22-api-endpoints.md:284 | Versions could remain unresolved after Start acceptance                | The Discovery rule for immutable settings and strategy versions requires pinning at Start. Nullable version fields and publication-time resolution did not enforce that boundary. Reserve Start now stores the complete checked manifest. Publish and thread start check it. Reload Retry preserves the source manifest | Medium, resolved |

The recovery correction preserves the approved retry schedules and durable counters.
Probes do not consume retries. Remaining lease and pending retry delay run concurrently.
With proof ready, the design allows 31 seconds for eligibility and allocates 29 seconds to takeover and admission.
These values allocate the recovery target. They are not measurements.
Late proof or dispatch means the recovery target is unmet. It does not permit unsafe permit release.

Connected freshness uses post-commit WS hints and immediate REST bundle reads.
It does not wait for the five-second safety fallback.
Future measurements include REST, network, and UI rendering.

## Review-change checklist

| Item                          | Finding                                 | Evidence                                                                                                                | Severity |
| ----------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| Tests that cannot fail        | No finding. Not applicable              | No test file changed and no new runtime assertion was introduced                                                        | None     |
| Simulations                   | No finding. Not applicable              | No stub, mock, or driver changed                                                                                        | None     |
| Expected values               | No finding. Not applicable              | No test expected value changed. Design inspection used UC rules as its reference                                        | None     |
| Real time and order           | No finding. Not applicable to test code | No test timer or shared mutable fixture changed. Design clock and ordering scenarios follow below                       | None     |
| Test names and comments       | No finding. Not applicable              | No test name or comment changed                                                                                         | None     |
| Exports for tests             | No finding. Not applicable              | No product export changed                                                                                               | None     |
| Documents: layer and boundary | No finding after correction             | Architecture owns mechanisms. UC rules remain the source of observable behavior. Handoff tables link to contract owners | None     |
| Documents: rules              | No finding after correction             | Scenario drivers, values, clock boundaries, and measurement endpoints use named sources                                 | None     |
| Claims                        | Three findings resolved                 | Source checks support existing implementation claims. Reports distinguish design inspection from runtime evidence       | None     |

ADR-001 through ADR-023 remain unchanged after normalization of whitespace and Markdown table separator padding.
This comparison includes the accepted indexed-space and pure-generator decisions.
The new ADRs append Phase 4 decisions.

## Scenario inspection

Every outcome below is design inspection. None is a runtime test result.

| Scenario                                | Inspected mechanism and outcome                                                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lost Start response or repeated request | Owner-scoped operation key returns the same session. Different request digests conflict. Expired tombstones do not create another session                         |
| Stale controls and concurrent tabs      | Session lock and command revision serialize accepted transitions. Terminal Stop returns the current state without another notification                            |
| Pause drain and partial rounds          | No new admission during Pausing. Existing input load and admitted work drain. Resume retains the unfinished round                                                 |
| Stop or deadline races acceptance       | Both paths lock the session. Terminal fencing discards unapplied work. Acceptance checks the deadline before counters change                                      |
| Later sequence completes first          | Durable completion waits for ordered acceptance. Its budget reservation remains held                                                                              |
| Candidate failures and stagnant rounds  | Generation order controls failure streaks. Round closure controls stagnation. Only a higher eligible Score counts as improvement                                  |
| Finite exhaustion and budget limits     | Admission respects reserved capacity and successful-result limits. Exhaustion waits for pending acceptance. Terminal transitions do not wait for a complete round |
| Crash before enqueue                    | Durable dispatch intent permits later delivery without another admission                                                                                          |
| Crash during evaluation                 | Fencing rejects stale writes. A replacement needs proof that the old thread or process stopped                                                                    |
| Crash after completion or acceptance    | Durable completion avoids another backtest. Accepted ledger state prevents another counter increment                                                              |
| Recovery and clocks                     | Database time includes loading, capacity wait, Pausing, and recovery. Paused time is excluded. Retry deadlines and counters survive restart                       |
| Capacity and fairness                   | Durable global/account permits and account turns bound Search. Quarantined permits remain occupied until proof arrives                                            |
| Snapshot publication and deploy change  | Start pins versions and domain metadata. Candle publication is atomic. A new deploy cannot replace pinned artifacts                                               |
| Retry and shared snapshot retention     | Ready input remains shared within one owner. Reload Retry keeps the pinned manifest and loads candles again. Missing artifacts return an explicit error           |
| Ranking and candidate access            | Numeric Score selects Top-K first. Display sorting applies inside that set. Stable ties use sequence. Zero-trade success counts but does not rank                 |
| Expiry, Save, and Library copies        | Reads and actions check owner and expiry. Save creates an independent definition. Cleanup preserves snapshots referenced by another live session                  |
| API reads and pagination                | Detail bundle uses one snapshot. Revision checks prevent mixed pages. Attempt history has separate bounded pagination                                             |
| Reconnect and notifications             | WS carries hints. REST restores authoritative state. Terminal notification identity remains unique through repeated delivery                                      |
| Security and account deletion           | Same-origin mutations, strict schemas, quotas, masked errors, download checks, and deletion fencing cover the defined boundaries                                  |

## Verification

Commands ran from C:/Users/Duy/Desktop/crypto-force.

| Command or check                                                             | Exit             | Result                                                                      |
| ---------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------- |
| git diff, git diff --cached, git status --short                              | 0                | Read complete change scope. Staged diff was empty                           |
| Graphify source queries                                                      | 0                | Located source boundaries. Direct source reads checked selected claims      |
| pnpm exec prettier --check --ignore-path .gitignore with exact Phase 4 paths | 0                | All matched files use Prettier style                                        |
| English STE through uv run python -I                                         | 0                | Zero hard findings in Phase 4 plans, reports, and indexes                   |
| Vietnamese STE comparison with HEAD through uv run python -I                 | 0 for comparison | Zero hard findings on added or changed text. Whole-file old findings remain |
| Accepted ADR normalized comparison                                           | 0                | ADR-001 through ADR-023 unchanged                                           |
| pnpm check:docs                                                              | 1                | Exactly 28 existing Knowledge problems. No new document problem             |
| git diff --check                                                             | 0                | No whitespace error                                                         |

The default Prettier ignore excludes Markdown.
The explicit ignore-path option ensures these checks inspect the documents.

| Architecture file   | HEAD hard STE findings | Final hard STE findings |
| ------------------- | ---------------------- | ----------------------- |
| 14-evaluation.md    | 3                      | 3                       |
| 15-search.md        | 0                      | 0                       |
| 20-state-machine.md | 21                     | 19                      |
| 21-database.md      | 21                     | 17                      |
| 22-api-endpoints.md | 33                     | 33                      |
| 23-security.md      | 9                      | 9                       |
| 30-decisions.md     | 90                     | 90                      |
| README.md           | 0                      | 0                       |

## Retry events and limits

The first Prettier command used wildcards that also selected old Phase 1 through 3 documents.
It exited 1 with 14 formatting warnings outside this task.
The reviewer reran the command with the exact Phase 4 paths. It exited 0.
No old document changed because of that command.

A source search included a nonexistent score.ts path and exited 1.
The reviewer read the graph-located evaluate-backtest.ts source instead.
A helper stopped when Windows could not print Vietnamese through its default encoding.
The reviewer forced UTF-8 output.
A later helper used English JSON keys for the Vietnamese linter and stopped.
The reviewer read the Vietnamese JSON schema and reran the comparison with its actual keys.
The final comparison exited 0.
Two report lint runs found synonym inconsistencies. The reviewer used consistent words and repeated the check.

No unresolved STOP condition remains.
The reviewer did not run pnpm check, application tests, typecheck, ESLint, benchmarks, or graph updates.
These commands do not establish runtime behavior for a document-only change.

## Exit mapping and handoff

| Phase 4 exit item                     | Evidence and remaining work                                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Durable lifecycle and recovery design | Lifecycle, schema transactions, fencing, reservations, permits, clock, and crash scenarios inspected                    |
| Persistence and ranking design        | Concrete tables, constraints, indexes, snapshots, Top-K SQL, expiry, and Library ownership inspected                    |
| HTTP and WebSocket contract           | Input/output mapping, atomic bundles, pagination, operation keys, notification store, and MSW replacement map inspected |
| Security boundaries                   | Ownership, origin, expiry, revocation, quotas, safe logging, and deletion races inspected                               |
| Independent gate                      | All checklist items applied. All three findings resolved and checked. Scoped document checks meet the accepted baseline |

Confidence is high for document consistency within the inspected scope.
Confidence in runtime behavior remains unmeasured because Search runtime is not implemented.
Phase 5 must test crashes, races, SQL constraints, owner masking, expiry, deletion, and notification delivery.
It must also test the pinned manifest through a deploy change during candle loading.
Phase 5 must measure full UI convergence and recovery, including proof timing.
Phase 5/6 must measure the defined load and candidate throughput on published hardware.
The presence of indexes, permits, and timing allocations does not prove those targets.
No Phase 5 task was created.
