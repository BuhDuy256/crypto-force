# Task 44b: Optimize backtest worker throughput and API isolation hot paths

Read this file to fix the bottlenecks measured in Task 44 `r1` before re-running the three-run `QA-19` isolation benchmark.

**Type:** Feature

**Read first:**

- [Task 44 Report](../reports/task-44-run-api-isolation-benchmark.md).
- `apps/worker/src/services/candle-loader.ts`.
- `apps/worker/src/services/backtest-thread-runner.ts` and `apps/worker/src/services/backtest-worker-thread.ts`.
- `apps/worker/src/jobs/backtest.handler.ts` and `apps/worker/src/index.ts`.
- `apps/api/src/api/middlewares/session.middleware.ts` and `apps/api/src/api/routes/index.ts`.
- `apps/api/perf/strategy-backtest/isolation-run.mjs`.

**Files:**

- Modify: `apps/worker/src/services/candle-loader.ts` and `apps/worker/src/services/candle-loader.test.ts`.
- Modify: `apps/worker/src/services/backtest-worker-thread.ts`, `apps/worker/src/services/backtest-thread-runner.ts`, `apps/worker/src/services/backtest-thread-runner.test.ts`, and `apps/worker/src/index.ts`.
- Modify: `apps/worker/src/jobs/backtest.handler.ts` and create `apps/worker/src/services/chart-series.ts` + `apps/worker/src/services/chart-series.test.ts`.
- Modify: `apps/api/src/api/middlewares/session.middleware.ts`, `apps/api/src/api/routes/index.ts`, `apps/api/src/app.ts`, `apps/api/src/repositories/strategy.repository.ts`, `apps/api/src/services/strategy.service.ts`, and `apps/api/src/services/backtest.service.ts`.
- Modify: `apps/api/perf/strategy-backtest/isolation-run.mjs`.

**Interfaces:**

- `parseKlineBatch` in `candle-loader.ts` preserves all validation checks of `klineSchema` without per-row Zod overhead.
- `downsampleSeries<T>(items: readonly T[], maxPoints?: number): T[]` in `apps/worker/src/services/chart-series.ts` keeps small series unchanged (`length <= 1,000`) and preserves the exact first and last points when downsampling.
- `createBacktestThreadPool({ size, workerEntryUrl })` in `backtest-thread-runner.ts` reuses warm worker threads across jobs, keeps `SharedArrayBuffer` cooperative cancellation, replaces any closed worker, and exposes `run(params)` plus `close()`.
- `requireSession(auth)` stores `res.locals.userId = session.user.id`, and `attachSessionUser` reuses it when present so authenticated Strategy and Backtest routes run one session lookup instead of two.
- `apps/worker/src/index.ts` sets `pg-boss` `pollingIntervalSeconds: 0.5` and lowers background worker OS scheduling priority (`PRIORITY_LOW`).
- `isolation-run.mjs` ends `activeTraffic` in `finally` before ending `api`, catches transient socket errors inside `startApiTrafficClients`, and adds `API_CLIENT_THINK_TIME_MS = 200` per client.

**STOP when:**

- Any existing worker or API unit test fails after the edits.
- Any edit weakens a `QA-19`, `QA-04`, or `QA-07` threshold.

- [x] **Step 1: Add unit tests for chart downsampling and warm worker thread pool**
- [x] **Step 2: Optimize worker candle validation, chart series downsampling, and worker thread pool**
- [x] **Step 3: Eliminate duplicate session lookup in API routes and fix harness teardown**
- [x] **Step 4: Run scoped tests, ESLint, typecheck, production builds, and benchmark verification**
