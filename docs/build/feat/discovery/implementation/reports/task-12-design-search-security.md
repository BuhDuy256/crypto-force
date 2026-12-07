# Task 12 Execution Report

Read this file for Search security decisions, architecture corrections, sources, and verification limits.

## Purpose and result

The Search security design and architecture reconciliation are complete.
ADR-027 records the security boundary decisions under the product owner's delegation.
Accepted ADR-022 through ADR-026 remain unchanged.
Search runtime, migrations, and deployment remain outside this task.
Task 13 must review the combined Phase 4 design independently.

## Sources consulted

| Source                                                                  | Evidence                                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Task 12 plan, Phase 4 design, implementation plan                       | Scope, delegation, verification gates, and document-only limits                              |
| Task 9, 10, and 11 reports                                              | Lifecycle, storage, wire contracts, and open reconciliation items                            |
| Discovery UC and quality attributes                                     | Owner, expiry, deletion, capacity, retries, result retention, and loop observation           |
| Architecture, documentation, project structure, and diagram conventions | Ownership boundaries, citations, driver matrix, and accepted ADR rules                       |
| AGENTS.md and LESSONS.md                                                | Scoped verification and source evidence rules                                                |
| Local write-architecture-doc and review-change skills                   | Architecture method and independent review requirements                                      |
| Global asd-ste100 skill                                                 | English report lint and Vietnamese architecture lint                                         |
| apps/worker/src/index.ts                                                | Registers the Backtest handler, thread pool, candle source, progress bus, and orphan sweeper |
| apps/worker/src/jobs/backtest.handler.ts                                | Parses payload and loads the running snapshot by runId and userId                            |
| apps/api/src/api/ws/backtest.ws.ts                                      | Existing Backtest gateway and transport limits                                               |
| apps/api/src/api/routes/strategy.route.ts                               | Existing Library router behind requireSession                                                |
| apps/api/src/index.ts and configs/logger.ts                             | Backtest gateway revocation wiring and configured header redaction                           |
| apps/api/drizzle/0001_famous_warstar.sql                                | Existing Strategy and Backtest application tables                                            |
| apps/api/drizzle/0002_early_banshee.sql                                 | Existing Backtest price-series migration                                                     |

Graphify queries preceded source exploration.
The graph truncated broad results. The author checked selected claims against source.
This evidence establishes repository contents, not deployed database state or runtime performance.

## Decisions and rationale

| Decision                                                                    | Reason and trade-off                                                                |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Check authenticated owner and expiry on every Search boundary               | Prevent cross-account reads and access after expiry, including errors and downloads |
| Require same-origin JSON mutations at the Search router                     | Better Auth route protection alone does not protect application routes              |
| Check known download expiry before each chunk                               | A periodic DB scan must not authorize bytes after a known deadline                  |
| Check revocation and deletion separately during streams                     | Long downloads must react to changing account rights                                |
| Use separate Search socket and stream quotas                                | Bound Search resources without consuming Market Data or Backtest connection quotas  |
| Use account-wide counters across API instances                              | Per-process counters cannot enforce an account quota after horizontal scaling       |
| Use REST fallback, focus resync, and one resync flight per tab              | Recover missed WS hints while bounding duplicate reads                              |
| Persist excluded_count, required_warmup_bars, input_mode, and name_snapshot | Historical responses must not depend on a changed registry or a deleted Retry link  |
| Permit activity during Pausing                                              | Drain can still load input, wait for capacity, or recover already admitted work     |
| Read the complete detail bundle in one REPEATABLE READ transaction          | Keep session, Best, Top-K, optional candidate, and revision consistent              |
| Read Re-test Library match with the source snapshot                         | Preserve the source name and definition in the same read                            |
| Page attempt history separately                                             | Infrastructure recovery resets can accumulate many attempts for one candidate       |
| Keep existing retry schedules and consecutive recovery reset                | Pagination corrects response size without changing accepted retry behavior          |
| Fence Worker writes and account deletion                                    | Queue delivery cannot restore results or notifications after deletion               |
| Copy definitions into Library without a Search FK                           | Saved Library items survive Search retention independently                          |

Operational values and their reasons appear only in 23-security.md.
The orchestrator accepted the storage additions, Pausing activity, atomic bundle, attempt pagination, and ADR-027.
The orchestrator rejected a new lifetime infrastructure retry cap because that cap would change accepted behavior.
The final design preserves the existing retry policy.

## Architecture reconciliation

The author corrected stale Backtest and Library implementation claims only after source inspection.
The corrections cover the registered Worker handler, existing gateway, application tables, and migrations.
The author replaced the future ranking-design claim in 14-evaluation.md with Phase 4 storage and API links.
The Score formula and evaluator decisions remain unchanged.
The architecture driver matrix and 15-search handoff now link to the completed Phase 4 designs.

The atomic bundle includes the optional candidate and checks all IDs before returning data.
Retry input modes now have a durable session source.
Audit attempt pages use the existing candidate/attempt primary key, signed cursor, page bounds, and event revision.
No historical DB snapshot remains open between HTTP requests.

## Files changed

- docs/architecture/23-security.md: Search trust boundaries, resource controls, and deletion races.
- docs/architecture/21-database.md: durable response fields, atomic reads, attempt paging, and stale migration claims.
- docs/architecture/22-api-endpoints.md: Pausing activity, durable field mapping, attempt endpoint, and body-bound errors.
- docs/architecture/20-state-machine.md: Pausing activity, loading drain, and stale implementation claims.
- docs/architecture/14-evaluation.md: ranking design links.
- docs/architecture/15-search.md: Phase 5 handoff links.
- docs/architecture/README.md: driver matrix and implementation summary.
- docs/architecture/30-decisions.md: appended ADR-027.
- docs/build/feat/discovery/implementation/plan/task-12-design-search-security.md: completed checklist.
- docs/build/feat/discovery/implementation/README.md: Task 12 row and report link.
- docs/build/feat/discovery/implementation/reports/README.md: report index row.
- This report.

The root orchestrator separately updated phase-4-design.md to include ADR-027.

## Verification

Commands ran from C:/Users/Duy/Desktop/crypto-force.

| Command                                                                     | Exit | Result                                                                             |
| --------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------- |
| graphify query for Worker, migration, and gateway questions                 | 0    | Located source boundaries. Broad output truncated                                  |
| pnpm exec prettier --ignore-path .gitignore --write with all task documents | 0    | Formatted documents, including the task file                                       |
| pnpm exec prettier --ignore-path .gitignore --check with the same scope     | 0    | All matched files pass                                                             |
| uv run python -I task12-lint.py                                             | 0    | No new whole-file hard finding and zero hard findings in changed architecture text |
| English ste-lint.py through the same isolated helper                        | 0    | Task, report, and indexes have zero hard findings                                  |
| pnpm check:docs                                                             | 1    | Only the accepted 28 existing Knowledge problems                                   |

The temporary helper calls the global ste-lint.py and ste-lint-vi.py scripts through uv run python -I.
It compares rule, matched text, and message against the task-start snapshot.
It also checks added or changed lines separately.
The task-start snapshot already contains Tasks 9 through 11.
Whole-file baseline failures remain in unchanged text.
The plan index retains one existing passive-voice advisory.

| Architecture document | Task-start hard findings | Final hard findings |
| --------------------- | ------------------------ | ------------------- |
| Evaluation            | 3                        | 3                   |
| Search                | 0                        | 0                   |
| State machine         | 20                       | 19                  |
| Database              | 21                       | 17                  |
| API                   | 33                       | 33                  |
| Security              | 9                        | 9                   |
| Decisions             | 90                       | 90                  |
| Architecture index    | 0                        | 0                   |

The architecture baseline retains existing advisories, including the Decisions advisory.
The author rewrote adjacent changed prose to resolve old findings on those changed lines.
No new hard finding remains.
Application tests, typecheck, ESLint, graph updates, and pnpm check did not run for document changes.

## Retry events and review

An initial PowerShell search used shell brace expansion that PowerShell does not support.
The author repeated the search with explicit paths.
Two guessed source paths did not exist. The author used paths from the inspected bootstrap and migration listing.
The first lint helper expected the Vietnamese JSON field name for English output. The corrected helper reads each format separately.
One patch failed because table padding differed. A checked replacement completed the edit.
Architecture lint found one new synonym rotation. The author changed the new term and repeated lint.
Report lint found three synonym rotations across successive runs. The author used consistent terms and repeated lint.
The author split adjacent changed database prose after changed-line lint found a long sentence.
Root review required an expiry check before every download chunk. The author added that rule.
Root review also required contiguous driver rows. The author deleted the separating blank line.

Task 13 found stale Backtest WS risk text in 20-state-machine.md during independent review.
The risk still described the implemented Backtest gateway as future Phase 5 work.
The author checked API bootstrap and the Backtest gateway source again.
API bootstrap creates backtestWsGateway and connects revokeRef to both gateways.
The Backtest gateway closes revoked sessions with code 4401 and checks expiry and DB session state periodically.
The corrected risk limits the delayed-session warning to screens without an open WebSocket.
It identifies Realtime and Backtest as implemented gateways and links to Security for revocation limits.
The author preserved the other risk bullets.
Graphify query exited 0. Source inspection checked the selected graph results.
Scoped Prettier, changed-text Vietnamese STE, and report English STE exited 0 after the correction.
The repeated pnpm check:docs exited 1 with only the same 28 Knowledge problems.
Task 13 must check this correction before Phase 4 acceptance.
The task does not claim the Phase 4 acceptance gate is complete.

## Independent review corrections for QA and pinned versions

Task 13 found missing explicit mappings for QA-21 through QA-25.
The author read each exact quality scenario before changing the mappings.
The architecture matrix now has one row for each scenario.
Lifecycle, Database, API, and Security drivers link their mechanisms and future verification to those scenarios.
The documents do not claim measured latency, throughput, freshness, or recovery results.
The API separates healthy WS freshness from the slower safety fallback.
Future measurements must include the full commit-to-UI path and the published workload.
Four-block candidates require separate reporting from the three-block engine workload.

The initial recovery analysis added lease waiting to all retry delays, which could exceed the recovery target.
The orchestrator accepted concurrent lease, pending retry deadline, and supervisor-proof gates.
Probe checks do not consume or reset executed retry counters.
With proof ready, the remaining lease and retry deadline each require at most 30 seconds.
The one-second scan gives a design eligibility bound of 31 seconds.
The design allocates 29 seconds to takeover, DB, dispatch, and admission.
No measurement supports this allocation yet. The authoritative target remains QA-24.
Late proof or dispatch means an unmet target. It never permits unsafe quarantine release.
The approved retry schedules, counters, and fencing remain unchanged.

Task 13 also found that versions could remain unresolved after Start acceptance.
Reserve Start now stores the checked generator, engine, Score, strategy, and build manifest with domain metadata.
Only candle metadata and ready_at remain pending until publication.
Publish and thread execution check the pinned manifest and cannot substitute the current deploy.
Loading-failure Retry preserves the source manifest, settings, seed, and domain metadata.
It reloads candles only. Missing source artifacts return REPLAY_UNAVAILABLE and require a separately configured search.
The API no longer describes accepted-session versions as null until input publication.
The orchestrator accepted this Retry interpretation.

The author repeated scoped Prettier, English and Vietnamese STE, and check:docs after these corrections.
The report records their final results in Verification above.
The first QA helper stopped because the proposed API reference number already existed.
The author used the next reference number and completed the remaining changes.
A resume command failed because PowerShell changed its quotes. A temporary Python script completed that command.

## Confidence and gaps

Confidence is high for consistency with the inspected requirements, source boundaries, and Phase 4 contracts.
The checks do not prove concurrency safety, DB isolation behavior, throughput, fair capacity, revocation latency, or cleanup latency in runtime.
Phase 5 must implement shared quota accounting before multiple API instances serve Search.
Phase 5 must test owner masking, expiry races, deletion fencing, attempt pagination, and retry recovery.
Load measurements must check the proposed fallback and rate limits before production scaling.
No runtime code, migration, dependency, commit, or push changed.
