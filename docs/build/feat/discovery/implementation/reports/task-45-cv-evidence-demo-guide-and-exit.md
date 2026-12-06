# Task 45: CV Evidence, Demo Guide, and Exit Status

This report records fresh Discovery tests, measured CV claims, the demo guide, and open Phase 6 gates.

## Exit status

Documentation is complete. Phase 6 remains Active. No complete performance and isolation gate passed.
Artifact latency failed in seven of ten profiles with at most three blocks.
Scaling tier four stalled. Tier eight completed its candidate prefix but did not complete controls.
The retained queue decision is null. ADR-030 defers migration while evidence remains incomplete.

## Changes

- Replaced planned CV claims with retained measurements and explicit limits.
- Added the local demo and reproducible benchmark guide.
- Reconciled Search architecture and the stale Phase 5 index statements.
- Corrected Discovery browser fixtures for radio, chip grids, and Radix selects.
- Kept expected handoff values and request assertions intact.
- Updated the task plan and report indexes.

## Fresh test scope

Tests ran against the current working tree at base commit 19365c0. Concurrent changes were present.
The API count includes one pre-existing uncommitted search-observability test.
No unrelated Realtime, Strategy, Auth, or Market Data suite enters the totals.
Retries are not additional cases. Counts below exclude the initial failing command with a stale Shared path.

| Scope | Files | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- |
| Shared Search schemas | 2 | 28 | 0 | 0 |
| Engine Search | 7 | 52 | 0 | 0 |
| API Search | 13 | 89 | 0 | 0 |
| Worker Search | 15 | 114 | 0 | 0 |
| Web Discovery | 5 | 34 | 0 | 0 |
| Benchmark helpers | 2 | 11 | 0 | 0 |
| Browser Discovery | 2 | 2 | 0 | 0 |

Before browser cases: 28 + 52 + 89 + 114 + 34 + 11 = 328 passed.

### Per-file evidence

| File or group | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| api-generator-extensibility.test.json | 2 | 0 | 0 |
| api-search-actions.test.json | 7 | 0 | 0 |
| api-search-bus.test.json | 1 | 0 | 0 |
| api-search-cleanup-race.test.json | 5 | 0 | 0 |
| api-search-coordination-schema.test.json | 8 | 0 | 0 |
| api-search-cursor.test.json | 8 | 0 | 0 |
| api-search-engine-artifact.test.json | 3 | 0 | 0 |
| api-search-http-core.test.json | 7 | 0 | 0 |
| api-search-ledger-schema.test.json | 18 | 0 | 0 |
| api-search-observability.test.json | 1 | 0 | 0 |
| api-search-read-repository.test.json | 10 | 0 | 0 |
| api-search-write-repository.test.json | 13 | 0 | 0 |
| api-search-ws.test.json | 6 | 0 | 0 |
| shared.json | 28 | 0 | 0 |
| web.json | 34 | 0 | 0 |
| worker-artifact-loader.test.json | 6 | 0 | 0 |
| worker-candle-snapshot-codec.test.json | 33 | 0 | 0 |
| worker-process-liveness.test.json | 5 | 0 | 0 |
| worker-search-account-deletion.test.json | 4 | 0 | 0 |
| worker-search-cleanup.test.json | 2 | 0 | 0 |
| worker-search-coordinator-manager.test.json | 5 | 0 | 0 |
| worker-search-dispatcher.test.json | 8 | 0 | 0 |
| worker-search-evaluate-handler.test.json | 10 | 0 | 0 |
| worker-search-permits.test.json | 7 | 0 | 0 |
| worker-search-recovery.test.json | 5 | 0 | 0 |
| worker-search-session-coordinator.test.json | 7 | 0 | 0 |
| worker-search-terminal-race.test.json | 2 | 0 | 0 |
| worker-search-thread-pool.test.json | 10 | 0 | 0 |
| worker-snapshot-candles.test.json | 2 | 0 | 0 |
| worker-worker-search-repository.test.json | 8 | 0 | 0 |

The Engine command selected search-space, search-generators, search-integration, search-artifact, search-lifecycle-rules, candidate-labels, and generator-extensibility.
The Web command selected search-measurement, search-retest, search-sync, DiscoveryActions, and DiscoveryPage.
API and Worker ran one test file at a time.
The raw command logs and JSON outputs remain under node_modules/.cache/discovery-task45/.

## Commands and retries

| Command or scope | Exit | Result |
| --- | --- | --- |
| pnpm db:up | 0 | PostgreSQL ready. |
| Shared command using src/schemas/search.schema.test.ts | 1 | No test file matched. The task path was stale. |
| Shared command using test/search.schema.test.ts and test/search-wire.schema.test.ts | 0 | 28 passed. |
| Engine seven-file command | 0 | 52 passed. |
| API Search files, one command each | 0 each | 89 passed across 13 files. |
| Worker Search files, one command each | 0 each | 114 passed across 15 files. |
| Web five-file command | 0 | 34 passed. |
| node --test apps/api/perf/discovery/artifact-benchmark.test.mjs apps/api/perf/discovery/scaling-metrics.test.mjs | 0 | 11 passed. |
| Initial browser specs, one command each | 1 each | selectOption targeted a radiogroup. |
| First corrected flow | 1 | Rapid fixture edits exhausted the preflight limit before Start. |
| Web typecheck after tuple correction | 0 | The fixture types passed. |

The browser fixture now uses radio and combobox controls and explicit chip values.
The fixture pauses browser time during configuration edits, then resumes time before Start.
This controls client debounce without disabling backend rate limits.
Rapid repeated real preflights can still hit the current UI rate limit. This task did not correct that product behavior.
The first typecheck found tuple inference errors. An explicit tuple corrected those errors.

Both final browser commands passed, one case each, with the Discovery configuration and one worker.
The final total is 328 + 2 = 330 unique passing cases, zero failures, and zero skipped cases.
The successful flow refreshed six existing desktop/mobile screenshots. The task retains those current flow captures.
The initial two locator failures and the intermediate preflight timeout remain retries, not extra cases.

## Evidence check

- Generator evidence records zero task-owned edits in the six core consumer layers.
- Artifact evidence retains 280 measured samples across 14 profiles, with deterministic metrics and zero evaluation failures.
- Scaling evidence preserves separate attempts and the incomplete isolation gate. It contains no valid Redis comparison.
- Phase 5 convergence records passed:true, 100 acceptance samples, and 40 control samples.
- Its acceptance p95 is 1661.42919921875 ms. Control p95 is 1048.945068359375 ms. Recovery is 24511 ms.
- Phase 5 records zero rollbacks, zero terminal ledger changes, and zero recovery duplicates. Recovery keeps the same snapshot ID.

Task 45 did not rerun either performance benchmark or convergence.
The CV document cites the retained evidence, not an estimate.
Four-block artifact results remain separate from the three-block latency gate.

## Final checks

| Check | Exit | Result |
| --- | --- | --- |
| Scoped ESLint on the two changed E2E files | 0 | Passed. |
| Scoped Prettier check | 0 | Changed text and TypeScript files passed. |
| Web typecheck after final fixture changes | 0 | Passed. |
| English STE through uv run python -I | 0 | Zero hard violations. One passive-voice advisory. |
| Vietnamese STE through uv run python -I | 0 | Zero findings. |
| pnpm check:docs | 1 | Exactly 28 existing Knowledge baseline errors. No new finding. |
| Scoped git diff --check | 0 | No task-owned whitespace errors. |
| Graphify update | 0 | Updated 10173 nodes and 17827 edges. |

The user waived independent review for these tasks. No review-change ran.
No production source changed for Task 45. No new app behavior is claimed.

## Limits

Fresh functional tests do not close failed performance or incomplete scaling gates.
The host and synthetic datasets do not represent production traffic.
A queue policy pass cannot be inferred from an unclassified coordination ratio.
The demo guide describes the intended UI flow and provides retained evidence paths.
The two browser cases do not cover every configuration or every concurrent lifecycle race.
