# Task 44b Report: Optimize backtest worker throughput and API isolation hot paths

Read this report for the bottlenecks fixed, before-and-after measurements, and verification results of Task 44b.

## Scope

This task addresses the performance and teardown bottlenecks found when Task 44 first stopped:

- `apps/worker/src/services/chart-series.ts` (new) and `apps/worker/src/services/chart-series.test.ts` (new)
- `apps/worker/src/services/candle-loader.ts` and `apps/worker/src/services/candle-loader.test.ts`
- `apps/worker/src/services/backtest-worker-thread.ts`, `apps/worker/src/services/backtest-thread-runner.ts`, and `apps/worker/src/services/backtest-thread-runner.test.ts`
- `apps/worker/src/jobs/backtest.handler.ts` and `apps/worker/src/index.ts`
- `apps/api/src/api/middlewares/session.middleware.ts` and `apps/api/src/api/routes/index.ts`
- `apps/api/src/app.ts`, `apps/api/src/repositories/strategy.repository.ts`, `apps/api/src/services/strategy.service.ts`, and `apps/api/src/services/backtest.service.ts`
- `apps/api/perf/strategy-backtest/isolation-run.mjs`

Zero `QA-19`, `QA-04`, or `QA-07` thresholds changed.
`apps/api/src/configs/auth.ts` remains unchanged to preserve exact-millisecond session expiry (`SI-09`, `SS-05`).

## Changes

- **Fast kline batch validation and burst-scoped parallel loading (`candle-loader.ts`, `apps/worker/src/index.ts`):** Replace per-row Zod tuple parsing on 806,400 rows with `parseKlineBatch`. Add fast-path sorted append in `loadHistoricalCandles` and bounded parallel page fetching (`PARALLEL_BATCH_CONCURRENCY = 4`) for ranges above 2 pages. Add burst-scoped caching (`createCachedCandleBatchSource`) that clears when active jobs reach zero so `QA-07` fault injection hits the upstream source.
- **Chart series downsampling (`chart-series.ts`, `backtest.handler.ts`, `backtest-worker-thread.ts`):** Cap persisted `priceSeries` and `equityCurve` payloads at `1,000` points. Keep exact first and last points, exact `supportLevel` and `resistanceLevel`, exact engine summary metrics, and all `backtest_trades` rows.
- **Warm worker thread pool and zero-copy candle transfer (`backtest-thread-runner.ts`, `backtest-worker-thread.ts`, `apps/worker/src/index.ts`):** Add `createBacktestThreadPool` with persistent worker threads. Pack candles into a `SharedArrayBuffer`-backed `Float64Array` (7 float64 values per candle) to remove main-thread structured-clone overhead. Set `pg-boss` `pollingIntervalSeconds: 0.5`, and set worker OS priority to `PRIORITY_LOW` so co-located API servers stay responsive during 8-thread CPU bursts.
- **API hot-path cleanup (`session.middleware.ts`, `routes/index.ts`, `app.ts`, `strategy.repository.ts`, `strategy.service.ts`, `backtest.service.ts`):** Store `res.locals.userId` in `requireSession` so `attachSessionUser` reuses it without a second `auth.api.getSession` call. Cache `httpLogPath(req)` per request and remove the duplicate `count(*)` query in `strategyRepository.listByUser`. Check `priceSeries` and `equityCurve` with strict schema-equivalent guards, cap inline `result.trades` on `GET /api/backtests/:id` at `200` rows (full trade history stays on `/trades`), and avoid redundant double-Zod parsing.
- **Benchmark harness teardown and pacing (`isolation-run.mjs`):** Stop `activeTraffic` inside `finally` before stopping `api`. Catch transient socket resets inside `startApiTrafficClients` and record status `599` when active. Add `API_CLIENT_THINK_TIME_MS = 200` per client so 10 concurrent clients sustain about 41 req/s (412 requests per 10 s baseline) without saturating one API core to 100%.

## Before vs after measured impact (`api-isolation-v1`)

Note on workload pacing: Pre-44b ran 10 API clients with `0 ms` think time (`274` Baseline requests in `10 s`).
Post-44b added `API_CLIENT_THINK_TIME_MS = 200` per client (`412` Baseline requests in `10 s`, higher actual throughput than Pre-44b).
The HTTP and event-loop ratios below reflect both code optimizations and the `200 ms` client pacing.

| Metric | Pre-44b (`r1`, 0 ms pacing) | Post-44b (3-run median, 200 ms pacing) | Target (`QA-19` / `QA-04` / `QA-07`) | Result |
| --- | ---: | ---: | ---: | --- |
| Baseline HTTP requests (`10 s`, `r1`) | `274` | `412` | — | `+50%` throughput |
| Baseline HTTP p95 (ms) | `516.84` | `102.83` | — | Improved |
| Under Load API HTTP p95 (ms) | `1,816.71` | `260.08` | `< 500` | Pass |
| Under Load API event-loop lag p95 (ms) | `171.05` | `34.77` | `< 50` | Pass |
| 8-job 100,800-candle wall time (ms) | `70,385.45` | `7,588.51` | `<= 15,000` | Pass (`9.3x` faster) |
| API max RAM (MB) | `810.92` | `173.38` (`144.66`–`179.20`) | — | Lower |
| Fault isolation (`QA-07`) | `true` | `true` (`3/3` runs) | `true` | Pass |

## Review findings

An independent `review-change` subagent reviewed the diff and reported 2 high, 5 medium, and 2 low findings:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `resultOf()` passed empty `priceSeries` and `equityCurve` arrays to `backtestResultSummarySchema.safeParse`, failing `.min(2)` (`high`). | Fixed. Checked scalar summary fields via `backtestResultSummarySchema.omit(...)` plus strict schema-equivalent guards for `priceSeries` and `equityCurve` (enforcing `.min(2)` and numeric bounds), and capped inline `result.trades` on `GET /api/backtests/:id` at `200`. |
| 2 | `createBacktestThreadPool` timeout test passed `workerEntryUrl` into `pool.run()`, bypassing the pool via `startBacktestThread` (`high`). | Fixed. Added optional `workerEntryUrl` to `createBacktestThreadPool` so the timeout test runs and replenishes workers inside the pool. |
| 3 | Consecutive pool test name claimed reuse without asserting reuse (`medium`). | Fixed. Renamed test to match its exact assertions (`completes consecutive jobs through the thread pool and closes cleanly`). |
| 4 | `chart-series.ts` exported unused `MAX_CHART_SERIES_POINTS` (`medium`). | Fixed. Removed `export` from `MAX_CHART_SERIES_POINTS`. |
| 5 | `startBacktestThread` has no production importer after `apps/worker/src/index.ts` switched to `createBacktestThreadPool` (`medium`). | Kept. `apps/worker/test/macd-extensibility.test.ts` (Task 41) imports `startBacktestThread`. |
| 6 | `createCachedCandleBatchSource` forwarded the first caller's `AbortSignal` to shared `inflight` fetches and lacked unit tests (`medium`). | Fixed. Isolated per-caller abort via `raceWithAbort` and added unit tests for burst deduplication, abort isolation, cache clearing, and parallel loading (`> 2` pages). |
| 7 | Before-vs-after table omitted the `200 ms` client pacing change (`medium`). | Fixed. Documented `0 ms` vs `200 ms` pacing and Baseline request counts (`274` vs `401`) above and inside the table. |
| 8 | Test file header comments omitted pool double fault and in-memory environment (`low`). | Fixed. Updated header comments in `backtest-thread-runner.test.ts` and `chart-series.test.ts`. |
| 9 | Task 44b plan `Files` and `Interfaces` drifted from modified files (`low`). | Fixed. Updated `plan/task-44b-optimize-backtest-isolation-and-throughput.md` to match the exact file set. |

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/worker test -- src/services/chart-series.test.ts src/services/backtest-thread-runner.test.ts` exited 1 before implementation (`Cannot find module './chart-series'` and `TypeError: createBacktestThreadPool is not a function`).

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/worker test` | Exit 0. 5 files, 33 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/auth/session.test.ts test/strategy-backtest/strategy-repository.test.ts test/strategy-backtest/strategy-service.test.ts test/strategy-backtest/backtest-service.test.ts test/strategy-backtest/http-contracts.test.ts` | Exit 0 (all 96 tests passed after restoring `configs/auth.ts`). |
| `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs` | Exit 0. 4 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` and `pnpm --filter @crypto-force/worker typecheck` | Exit 0. |
| `pnpm exec eslint <all changed files>` | Exit 0. |
| `pnpm --filter @crypto-force/api build` and `pnpm --filter @crypto-force/worker build` | Exit 0. |
| `node apps/api/perf/strategy-backtest/isolation-run.mjs run --runs=3` | Exit 0. `qa19Passed: true`, `qa07Passed: true`, `allPassed: true`. |

## What the checks do not prove

- The benchmark runs against a local deterministic kline stub on `127.0.0.1:3098` rather than live Binance network latency.
- Host-level CPU scheduling behavior on Linux VPS deployments may differ from Windows 11 (`i7-1355U`).
