# Task 40 Report: Phase 5 Gate Corrections

Read this file to learn the result of Task 40 on 2026-12-06. Task 40 closed all Task 39 blockers and follow-ups.

**Status:** Done. Steps 1–8 are complete.

## Result

| Item | Result | Evidence |
| --- | --- | --- |
| B1 | Closed. The test expectation now follows the accepted `0008` trigger and DI-117 | `search-coordination-schema.test.ts` 8/8 pass |
| F1 | No defect. The `searchOwner` middleware ends an expired paused session before each session route | New route test 7/7 pass. A mutant that removes the expiry call fails the test with `paused` |
| F2 | Fixed. A started thread that gives no stop proof keeps its permit held | Red: `released` / `thread_idle`. Green: `search-evaluate-handler.test.ts` 10/10 |
| F3 | Fixed. A replayed stream that is shorter than the emitted count fails the session with `REPLAY_MISMATCH` | Red: status `running`. Green: `search-session-coordinator.test.ts` 7/7 |
| F4 | Approved by the product owner | See [Decisions](#decisions) |
| F5 | Fixed. A fenced completion returns `fenced` and does not wake the coordinator | Red: `completed`. Green: `search-evaluate-handler.test.ts` 10/10 |
| B2 (QA-23 acceptance freshness) | Closed by run 4. p95 upper bound is 1,661.43 ms. The target is below 2,000 ms | Run 4 summary |
| B3 (QA-25 control convergence) | Closed by run 4. p95 upper bound is 1,048.95 ms. The target is below 2,000 ms | Run 4 summary |
| B4 (QA-24 recovery) | Closed by run 4. Recovery took 24,511 ms with a new process. The limit is 60,000 ms | Run 4 summary |

## Causes found on the official workload and their fixes

Each fix has a new test. Each new test failed on the old code before the fix.

| # | Cause | Fix | Red result | Green result |
| --- | --- | --- | --- | --- |
| 1 | An account at its own permit limit blocked a fairer grant to another account. The worker held only 1–4 of 8 permits | `worker-search-permit.repository.ts`: only an eligible account can block (`20-state-machine.md`) | `wait` | `search-permits.test.ts` 7/7 |
| 2 | Each read locked session rows to check the paused expiry | `search-write.repository.ts`: a check without locks runs first | `55P03` lock timeout | `search-write-repository.test.ts` 13/13 |
| 3 | The snapshot candle cache kept 2 snapshots for 8 evaluation slots and 4 sessions. Concurrent misses read the same snapshot more than one time | `snapshot-candles.ts`: capacity is `SEARCH_WORKER_CONCURRENCY`. Concurrent misses share one read | Concurrent miss: 2 reads, expected 1. Capacity mutant (`> 2`): 8 reads, expected 4 | `snapshot-candles.test.ts` 2/2 |
| 4 | Evaluate jobs went out in random order (`available_at, id`). This blocked prefix acceptance. Jobs of a full account went out and came back after a 1 s deferral | `worker-search-dispatch.repository.ts`: order by candidate sequence. Hold the jobs of an account at its permit limit. Documented in `20-state-machine.md` | Wrong order. 1 sent, expected 0 | `search-dispatcher.test.ts` 8/8 |
| 5 | Harness defect: a stale Stop after a valid Stop meets a terminal session and gets `200`. The harness expected only `409` | `system-harness.ts`: accept `200` with a terminal status (`22-api-endpoints.md`) | Run 1 stopped with a harness error | Run 2 and run 4 control families passed |

## Runs of the official measurement

All runs used `pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts` on one Windows host. The engine build digest was `44d70a6e…30442e1`.

| Run | Code | Acceptance p95 | Control p95 | Recovery | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Before fixes 1–5 | 3,424 ms (100 samples) | Lost to the harness defect | Not run | Fail |
| 2 | Fixes 1, 2, 5 | 3,633 ms (100 samples) | 1,228 ms (40 samples) | 44,962 ms | Fail, 15 of 16 checks pass |
| 3 | Fixes 1–5 | Not measured | Not measured | Not measured | Stopped by the product owner at the Pause phase |
| 4 | Fixes 1–5 and `20-state-machine.md` | 1,661.43 ms (100 samples) | 1,048.95 ms (40 samples) | 24,511 ms | Pass, 16 of 16 checks pass (`passed: true`) |

Run 4 recorded zero acceptance rollbacks, zero post-terminal ledger changes, and zero duplicate accepted rows. The replacement worker used PID `18736` (incarnation `18466706-5b78-4db1-9e8c-acf1babaadfa`) after killing PID `11808` (incarnation `2e3e6b14-5b4a-424c-96d2-d81c0ef33c38`), on the same snapshot.

The files in `docs/testing/evidence/discovery/phase-5-convergence/` hold the run 4 result.

## Decisions

The product owner approved both decisions on 2026-12-06.

| ID | Decision | Reason |
| --- | --- | --- |
| F4 | Keep `strategyId: null` in the Re-test run. Keep the Library link in `?strategy=` and the version notice | DI-104 requires the source definition. A Library item can change after the Search |
| Fix 4 | Keep the permit-limit hold in the dispatcher and document it in `docs/architecture/20-state-machine.md` | This removes the 1 s deferral loop. The scheduler still owns the final permit grant in its transaction |

## Scoped checks after fixes 1–5

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine build` | 0 | Digest `44d70a6e…30442e1` |
| `pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts` | 0 | 16 of 16 checks pass (`passed: true`) |
| `pnpm --filter @crypto-force/{api,worker,engine,shared,web} typecheck` | 0 each | Five sequential runs, zero errors |
| `pnpm exec eslint <16 changed code and test files>` | 0 | Zero errors |
| `pnpm exec prettier --check <changed files>` | 0 | All matched files formatted |
| `pnpm check:docs` | 1 | Only the accepted 28 baseline problems in `docs/knowledge/261125-market-data-deep-dive/self-resolve/` |
| `pnpm check:exports` | 1 | Only the accepted baseline: 16 unused exports and 15 unused types |
| 11 API Search test files, one at a time | 0 each | 86 of 86 tests pass |
| 15 Worker Search test files, one at a time | 0 each | 114 of 114 tests pass |
| 7 engine Search test files, one at a time | 0 each | 42 of 42 tests pass |
| 7 Web Search test files | 0 | 46 of 46 tests pass |
| `search-flow.spec.ts` with `--workers=1` | 0 | 1 passed (22.4 s) |
| `search-access.spec.ts` with `--workers=1` | 0 | 1 passed (19.2 s) |
| `graphify update .` | 0 | Updated code graph |

The two Playwright specs rewrote five committed screenshots under `docs/testing/evidence/discovery/phase-5-e2e/`. We restored those five files with `git checkout --`.

## STOP or retry events

- Run 3 stopped at the Pause phase by the product owner before Task 40 resumed.
- Sandbox runs of database and Playwright commands failed on localhost port access and ran outside the sandbox.
- Independent review reported two medium findings: missing mutant proof and header metadata on `snapshot-candles.test.ts`, and stale `passed: false` claims in five architecture docs. We fixed and rechecked both findings. One low pre-existing note on `ARTIFACT_UNAVAILABLE` and `SNAPSHOT_INVALID` catch-block wakes in `search-evaluate.handler.ts` stays open and non-blocking because the database still fences writes.

## What the commands do not prove

- Run 4 ran on one Windows host with a local candle stub, not live Binance candles.
- The artifact replay ran on Node.js 22 only.
- Phase 6 throughput and latency benchmarks (QA-03, QA-18, QA-21, QA-22) are outside this task.
