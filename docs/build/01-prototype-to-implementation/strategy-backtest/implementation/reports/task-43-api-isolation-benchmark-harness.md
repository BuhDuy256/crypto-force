# Task 43 Report: Concurrent jobs and API isolation benchmark harness (`QA-19`)

Read this report for the harness files, verification results, and review findings of Task 43.

## Scope

This change creates only the four files listed in Task 43 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs` (new)
- `apps/api/perf/strategy-backtest/kline-stub.mjs` (new)
- `apps/api/perf/strategy-backtest/isolation-run.mjs` (new)
- `apps/api/perf/strategy-backtest/isolation-run.test.mjs` (new)

Zero production files under `apps/api/src/`, `apps/worker/src/`, `apps/web/`, `packages/`, `eslint.config.js`, or `apps/api/perf/market-data/` changed.

## Changes

- `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs`: load via `--import` into `apps/api/dist/index.js`; when `PERF_EVENT_LOOP_LOG_PATH` is set, enable `monitorEventLoopDelay({ resolution: 10 })`, append `{ utc, tsMs, p50Ms, p95Ms, p99Ms, maxMs, heapUsedMb, rssMb }` every 250 ms, reset the histogram, and unref the timer.
- `apps/api/perf/strategy-backtest/kline-stub.mjs`: export `startKlineStub` (pre-generated deterministic `1m` kline tuples for `BTCUSDT`, `ETHUSDT`, and `SOLUSDT` covering `2024-12-31` through `2025-03-12`, binary-search range slicing on `GET /api/v3/klines`, and `POST /__perf/fault` for pair-specific HTTP 500 injection) and `buildWorkerFetchPreloadUrl` (redirects Binance kline requests to the stub and blocks all other external URLs).
- `apps/api/perf/strategy-backtest/isolation-run.mjs`: implement `seed`, `validate`, and `run --runs=3` against `<POSTGRES_DB>_backtest_perf`, API port `127.0.0.1:3097`, and kline stub port `127.0.0.1:3098`; spawn production API and Worker binaries; monitor `api`, `worker`, and `driver` PIDs with `monitor.ps1`; execute Baseline, Under Load (8 concurrent 100,800-candle jobs across all 8 strategy kinds plus `/api/backtests/ws` progress lag), and Fault Isolation (`QA-07`) windows; export `summarizeEventLoopWindow`, `reconcileConcurrentJobs`, and `aggregateIsolationRuns`.
- `apps/api/perf/strategy-backtest/isolation-run.test.mjs`: verify `startKlineStub`, `summarizeEventLoopWindow`, `reconcileConcurrentJobs`, and `aggregateIsolationRuns` with `node:test`.

## Pre-implementation and mutant failure evidence

- Pre-implementation failure: `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs` exited with code 1 (`ERR_MODULE_NOT_FOUND` on `kline-stub.mjs`).
- Mutant verification: temporarily disabling `endTime` filtering in `kline-stub.mjs` (`hi = rows.length`), dropping the `sample.tsMs <= endMs` check in `summarizeEventLoopWindow`, disabling `wrongCandles` in `reconcileConcurrentJobs`, and changing `<` to `<=` for `QA19_MAX_HTTP_P95_MS` in `aggregateIsolationRuns` caused all 4 tests to fail (`# tests 4`, `# pass 0`, `# fail 4`, exit 1). Restoring both files returned 4/4 passing.

## Verification

| Check | Result |
| --- | --- |
| `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs` | Exit 0. 4 tests, 4 passed, 0 failed. |
| `pnpm exec eslint apps/api/perf/strategy-backtest/api-event-loop-probe.mjs apps/api/perf/strategy-backtest/kline-stub.mjs apps/api/perf/strategy-backtest/isolation-run.mjs apps/api/perf/strategy-backtest/isolation-run.test.mjs` | Exit 0. |
| `pnpm exec prettier --check <changed/new files>` | Exit 0. |
| `pnpm check:docs` | Exit 1. Only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review findings

An independent `review-change` subagent reviewed the four new files and reported 1 high, 3 medium, and 4 low findings:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | No post-implementation mutant failure was recorded for the 4 unit tests (`high`). | Fixed. Verified all 4 tests fail on targeted mutants (`# pass 0`, `# fail 4`, exit 1), restored the modules, and re-ran tests, ESLint, and Prettier. |
| 2 | `startKlineStub` test never tested `endTime` clamping with `limit > windowSize` (`medium`). | Fixed. Added a `limit=100` request over a 40-candle `[windowStart, windowEnd]` range asserting 40 rows ending at `windowEnd`. |
| 3 | Top-of-file comment in `isolation-run.test.mjs` omitted the fault tested against `startKlineStub` (`medium`). | Fixed. Recorded the tested stub fault in the header comment. |
| 4 | Omitting `endTime` or `limit` on `GET /api/v3/klines` coerced `null` to `0` (`medium`). | Fixed. Check `param !== null && param !== ''` before `Number(...)` so omitted params fall back to `Number.MAX_SAFE_INTEGER` and `MAX_KLINE_LIMIT`. |
| 5 | `reconcileConcurrentJobs` test mutated only `strategyName`, not `userId` (`low`). | Fixed. Added a separate `userId` mismatch assertion. |
| 6 | `aggregateIsolationRuns` `failCases` omitted `apiHttpError5xxCount > 0` (`low`). | Fixed. Added `{ name: 'apiHttpError5xxCount > 0', patch: { apiHttpError5xxCount: 1 } }`. |
| 7 | `DEFAULT_KLINE_START_TIME_MS` was exported without any importer (`low`). | Fixed. Removed the `export` keyword. |
| 8 | `summarizeEventLoopWindow`, `reconcileConcurrentJobs`, and `aggregateIsolationRuns` are exported only for unit tests (`low`). | Kept. Task 43 `Interfaces` explicitly requires exporting these three pure helpers for unit tests. |

## What the checks do not prove

- Live end-to-end execution of `seed`, `validate`, and `run --runs=3` against compiled `apps/api/dist/index.js`, `apps/worker/dist/index.js`, and PostgreSQL (`QA-19`, `QA-04`, `QA-07`) belongs to Task 44.
- Real runtime event-loop lag, HTTP latency under 8-job load, and WebSocket delivery lag are not measured in this task.
