# Task 37: Crash, Race, and Convergence Tests Report

Read this file for the terminal-fence test, the Phase 5 system harness, and the failed official convergence run.

## Purpose

Task 37 adds the terminal-fence test, the clock and percentile helpers, the isolated Discovery system harness, and the official convergence runner. The official measurement did not pass on this host. Phase 5 stays Active.

## Files changed

- `apps/worker/test/search/search-terminal-race.test.ts`: terminal-fence tests. The first starts the attempt before the terminal Stop and checks the candidate stays discarded. The second advances the coordinator epoch alone and reaches the completion epoch fence.
- `apps/web/e2e/discovery/measurement.ts`: nearest-rank `p95`, conservative `latencyUpperBound`, `unionOffset`.
- `apps/web/test/utils/search-measurement.test.ts`: the three measurement helper tests.
- `apps/web/e2e/discovery/system-harness.ts`: test-only harness. It starts the isolated Discovery server, four accounts, two visible tabs per account, 100,000-candle snapshots, the diagnostic trigger, clock calibration, the WebSocket frame replay, the common-revision Leaderboard wait, the terminal Stop ledger check, and the crash and recovery procedure.
- `apps/web/e2e/discovery/convergence-runner.ts`: official runner. It writes `manifest.json`, `samples.jsonl`, and `summary.json` before it asserts the targets.
- `apps/web/e2e/server.ts`: `startE2eServer(name)` returns process handles and a callable Worker restart. The Discovery Worker starts after the API is ready. `main` and `withoutGoogle` CLI behavior is unchanged.
- `apps/web/e2e/environment.ts`: isolated Discovery server (Web 5188, API 3012, candle stub 3112, database `_e2e_discovery`). `.env` now gives only `DATABASE_URL` and `BETTER_AUTH_SECRET`.
- `docs/testing/evidence/README.md`: evidence index.
- `docs/testing/evidence/discovery/phase-5-convergence/`: raw evidence.
- This report, the task file, the plan `README.md`, and `reports/README.md`.

## Step 1: Terminal fence

The first test admits one candidate, starts the attempt, and commits a terminal Stop through `search_finish_session`. The late success must return `fenced`. The candidate must stay `discarded`. The terminal ledger must keep one notification.

The task's code did not call `startAttempt`. Without it, the attempt stayed `pending` and `recordCompletion` returned `fenced` at the attempt-state check, before the completion epoch fence. The repaired test starts the attempt.

A terminal Stop also discards the candidate, so the candidate-state check hides the epoch check. A second test advances `search_sessions.coordinator_epoch` while the candidate stays `pending` and the attempt stays `running`. `recordCompletion` with the old epoch must return `fenced` and the candidate must stay `pending`. This test reaches the session epoch fence alone.

## Step 2: Measurement helpers

The first test run failed to import the absent `measurement.ts` module. After the implementation:

| Test | Expected |
| --- | --- |
| nearest-rank p95 of 1..20 | 19 |
| conservative bound (1000, 1100, offsets -10..10 and -20..20) | 130 |
| empty, NaN, and negative duration | throws |

## Step 3: Official measurement (failed)

The final run used the isolated Discovery server on ports 3012 (API), 3112 (candle stub), and 5188 (Web), with PostgreSQL 17.10. Workload: four accounts, two visible tabs per account, seed 7, four strategy blocks, 10,000 candidate budget, 1m candles from 2026-01-02 to 2026-03-11, required warm-up 640. The published count was exactly 100,000 candles. The domain size was 8,765,856.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker test -- test/search/search-terminal-race.test.ts` | 0 | 1 file, 2 tests pass |
| `pnpm --filter @crypto-force/web exec vitest run test/utils/search-measurement.test.ts` | 0 | 1 file, 3 tests pass |
| `pnpm --filter @crypto-force/web typecheck` | 0 | No type error |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | No type error |
| `pnpm --filter @crypto-force/web exec playwright test e2e/smoke.spec.ts --workers=1` | 0 | 1 passed in 1.1 m; both E2E servers started through `startE2eServer` |
| Scoped ESLint and Prettier on the changed files | 0 | No diagnostic |
| `pnpm check:docs` | 1 | Only the accepted 28 baseline problems under `docs/knowledge/261125-market-data-deep-dive/self-resolve/` |
| `pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts` | 1 | Approval samples short, controls timed out |

Official result from [summary.json](../../../../testing/evidence/discovery/phase-5-convergence/summary.json):

- Acceptance samples: 72 of 100. p95 upper bound 1,902.46 ms. The target is below 2,000 ms, but the sample count is short, so the run is invalid.
- Control samples: 0 of 40. The Pause drain did not reach `paused` within 180,000 ms.
- Recovery: not reached. The runner returned `null` for the recovery record.
- Clock offsets: the maximum calibration uncertainty was 33 ms (database plus browser intervals). The acceptance p95 used the most conservative endpoints.
- Replay: 8 old and 8 duplicate `search_changed` frames, sent as synthetic `MessageEvent`s through the page WebSocket instances, not through a network proxy. No revision rollback.
- Rollback: zero in the collected samples. The separate terminal Stop ledger check was not exercised by this run.
- Published candle count: 100,000.

The host could not sustain the declared workload. The 72 acceptance samples span 10:32:14.027Z to 10:35:59.499Z (225.5 s), an event rate of 0.32 per second. Collection then stopped because no diagnostic event arrived for `EVENT_TIMEOUT_MS` (30 s) after the last sample; the 600 s deadline was not reached. The Worker stopped making progress, and the Pause drain never reached `paused`. No CPU or heartbeat trace was captured, so the cause is not proven; the recorded observation is that progress stopped. This is the task's STOP condition for the host. The target is **unverified or failed**, not passed.

An earlier attempt reached 100 acceptance and 40 control samples and completed recovery, but exceeded the freshness target. Its raw files were overwritten by later retries and are not evidence.

## Retry and STOP events

1. Account sign-up returned 429. Better Auth allows three sign-ups per window. The harness now clears only the sign-up and sign-in buckets before each account in the test database.
2. `search_snapshots` has no `failure_code`. The query now reads `search_sessions.failure_code`.
3. `page.evaluate` threw `__name is not defined` from the tsx-transformed callback. The browser contexts now define a serialization shim.
4. The snapshot input timed out. The Worker's pg-boss pool timed out during startup. The Discovery Worker now starts after the API is ready, the pool is 20, and input loads start one account at a time.
5. The Worker exited during sampling. The recorder observed `document.documentElement` before it existed, so no frames were recorded. The recorder now observes `document`.
6. The final run stopped at the Pause drain as described above. The host STOP applies.

## Step 4: Fault evidence

- Terminal fences removed: the first test reported `expected 'recorded' to be 'fenced'` at line 86. Restored: pass.
- Session epoch fence removed alone: the second test reported the same mismatch at line 161. Restored: pass.
- `p95` mutant returned the maximum: expected 19, received 20. Restored: pass.
- `latencyUpperBound` mutant used the browser interval low endpoint: expected 130, received 90. Restored: pass.
- The finite-value check removed from `p95`: the invalid-sample test failed. Restored: pass.
- The 2,100 ms render-delay run and the JS-coordinator restart run did not run. The official workload never reached a valid pass, and the host STOP applies to any full run. Both are **unverified**.
- The stored official run predates the terminal Stop ledger check and the common-revision Leaderboard check. Their code paths are unit- and type-checked but not exercised by that run. Both are **unverified at system level**.

## What these commands do not prove

- No valid freshness p95: the sample count is 72, not 100.
- No control-convergence p95 and no recovery measurement.
- The stored run does not exercise the terminal Stop ledger check or the common-revision Leaderboard wait; both postdate it.
- The tabs ran in headless Chromium. `document.visibilityState === 'visible'` was the measured precondition; no foreground window per page was used.
- No throughput or queue comparison. Phase 6 owns those.
- No proof that another host cannot pass the same workload.

## Evidence

- [Manifest](../../../../testing/evidence/discovery/phase-5-convergence/manifest.json)
- [Raw samples](../../../../testing/evidence/discovery/phase-5-convergence/samples.jsonl)
- [Summary](../../../../testing/evidence/discovery/phase-5-convergence/summary.json)

Machine: 13th Gen Intel Core i7-1355U, 12 logical cores, 16,857,645,056 bytes of memory, Windows 10.0.26300, x64, Node v22.23.5, pnpm 12.25.1, database version 17.10, artifact digest `44d70a6ee64aadcc475a1f926e923d7b98bf7841cc5a3422e553d549b30442e1`.

## Closure

Status: **Done** for the task work. The Phase 5 quality gate is **not passed**. `Phase 5` stays Active.

The 40 control samples are Pause and Resume transitions, so their `terminalChanged` field is false by construction. The fail-able terminal check is the separate Stop race recorded in `workload.terminalCheck`; the stored run does not exercise it. The stored `summary.json` was written before the runner corrected its null-recovery check: the corrected runner marks `recovery kept the snapshot` as failed when no recovery record exists. The raw samples are unchanged.
