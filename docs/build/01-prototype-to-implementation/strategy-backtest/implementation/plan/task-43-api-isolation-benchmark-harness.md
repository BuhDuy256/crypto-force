# Task 43: Concurrent jobs and API isolation benchmark harness (`QA-19`)

Read this file to build and unit-test the benchmark harness for 8 concurrent 100,000-candle backtest jobs and API isolation.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 6 Decisions and Execution](../README.md#phase-6-decisions-and-execution) in `README.md`.
- `docs/UCs/quality-attributes.md` (rows `QA-04`, `QA-07`, `QA-19`).
- `apps/api/perf/market-data/ws-k6/run.mjs` (functions `seed`, `apiEnvironment`, `startMonitor`, `summarizeMonitor`, `stopChild`).
- `apps/api/perf/market-data/aggregate.mjs` (`percentiles`) and `monitor.ps1`.
- `apps/api/perf/strategy-backtest/candles-fixture.mjs`.
- `apps/web/e2e/server.ts` (`buildWorkerPreloadUrl`).
- `apps/api/src/api/routes/strategy.route.ts` and `backtest.route.ts`.
- `apps/worker/src/jobs/backtest.handler.ts` (log fields in `logTerminal`).
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs`.
- Create: `apps/api/perf/strategy-backtest/kline-stub.mjs`.
- Create: `apps/api/perf/strategy-backtest/isolation-run.mjs`.
- Create: `apps/api/perf/strategy-backtest/isolation-run.test.mjs`.

**Interfaces:**

- `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs`:
  - Loaded into `node apps/api/dist/index.js` via `--import`.
  - When `process.env.PERF_EVENT_LOOP_LOG_PATH` has a value, enable `monitorEventLoopDelay({ resolution: 10 })`.
  - Every `250` ms, append one JSON line `{ utc, tsMs, p50Ms, p95Ms, p99Ms, maxMs, heapUsedMb, rssMb }` to `PERF_EVENT_LOOP_LOG_PATH`, then call `histogram.reset()`.
  - Unref the timer so normal API shutdown exits without delay.
- `apps/api/perf/strategy-backtest/kline-stub.mjs`:
  - Export `startKlineStub({ port = 3098, candleCount = 101_000 })` returning `{ server, origin, close }`.
  - Pre-generate deterministic `1m` Binance kline tuples covering `2024-12-31` through `2025-03-12` for `BTCUSDT`, `ETHUSDT`, and `SOLUSDT` using `generateSeededCandles`.
  - Serve `GET /api/v3/klines` with binary search slice by `startTime`, `endTime`, and `limit` (max 1,000 rows).
  - Serve `POST /__perf/fault` accepting `{ failPair: 'SOLUSDT' | null }` to return HTTP `500` for that pair during `QA-07` fault isolation.
  - Export `buildWorkerFetchPreloadUrl(stubOrigin)` returning a `data:text/javascript;base64,...` URL that redirects `https://api.binance.com/api/v3/klines` to `stubOrigin` and rejects any other external URL.
- `apps/api/perf/strategy-backtest/isolation-run.mjs`:
  - Use dedicated DB `<POSTGRES_DB>_backtest_perf`, API port `127.0.0.1:3097`, and kline stub port `127.0.0.1:3098`.
  - Support CLI subcommands: `seed`, `validate`, and `run --runs=3`.
  - `seed`: create DB if absent, apply Drizzle migrations from `apps/api/drizzle/`, upsert 8 backtest users (`bt-perf-job-01`..`08`) and 10 API load users (`bt-perf-api-01`..`10`) with `better-auth/crypto` `hashPassword`, and save credentials to `node_modules/.cache/strategy-backtest-perf/credentials.json`.
  - Spawn untouched production binaries `node --import <probe> apps/api/dist/index.js` (`NODE_ENV=production`, `API_PORT=3097`, `DATABASE_POOL_MAX=20`, dummy `RESEND_API_KEY`, `EMAIL_FROM`, `RIVER_API_KEY`) and `node --import <preload> apps/worker/dist/index.js` (`NODE_ENV=production`, `BACKTEST_WORKER_CONCURRENCY=8`, `DATABASE_POOL_MAX=20`).
  - Monitor `api`, `worker`, and `driver` PIDs with `apps/api/perf/market-data/monitor.ps1`.
  - Execute three windows per run:
    1. **Baseline (10 s):** 10 authenticated API clients send concurrent read and write requests (`GET /api/strategies`, `GET /api/backtests`, `GET /api/backtests/active`, plus `POST` / `PATCH :id/rename` / `DELETE` on `/api/strategies`) with 0 backtests running.
    2. **Under Load (8 concurrent 100,800-candle jobs):** Connect `/api/backtests/ws` for the 8 job users to record WS progress and terminal delivery lag (`recvMs - Date.parse(updatedAt)`). Submit 8 concurrent `POST /api/backtests` (`1m`, `2025-01-01` to `2025-03-11`, `100,800` candles each). Cover MA SMA, MA EMA, RSI, Bollinger, S/R, MACD, Composite 3-block, and Rule-set. Keep the 10 API clients sending concurrent reads and writes until all 8 jobs finish.
    3. **Fault Isolation (`QA-07`):** Arm `POST /__perf/fault` with `{ failPair: 'SOLUSDT' }`, submit 8 concurrent 10-day `1m` jobs (1 on `SOLUSDT`, 7 on `BTCUSDT`/`ETHUSDT`), and check 1 `failed` and 7 `completed`.
  - Export pure helpers for unit tests:
    - `summarizeEventLoopWindow(samples, startMs, endMs)`
    - `reconcileConcurrentJobs({ submitted, completed, expectedCandleCount })`
    - `aggregateIsolationRuns(runSummaries)`

**STOP when:**

- Any file under `apps/api/src/`, `apps/worker/src/`, `apps/web/`, `packages/`, `eslint.config.js`, or `apps/api/perf/market-data/` needs an edit.
- The same step fails two times.

**Forbidden:**

- Edit any production file or existing Market Data perf script.
- Call live Binance or live River AI endpoints.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Write failing unit tests for kline stub and reconciliation helpers**

Create `apps/api/perf/strategy-backtest/isolation-run.test.mjs` using `node:test` and `node:assert/strict` checking:
1. `startKlineStub` returns deterministic sorted kline tuples within `[startTime, endTime]` capped at `limit`, and returns HTTP `500` only for the armed `failPair`.
2. `summarizeEventLoopWindow` filters samples to `[startMs, endMs]` and computes exact `p50Ms`, `p95Ms`, `p99Ms`, and `maxMs`.
3. `reconcileConcurrentJobs` passes on 8 completed jobs with exact `candleCount` and matching owner `strategyName`, and fails on a failed job, wrong `candleCount`, or cross-user mismatch.
4. `aggregateIsolationRuns` computes median/min/max across 3 runs and flags `qa19Passed` false when any single criterion fails (`apiHttpP95Ms >= 500`, `apiEventLoopLagP95Ms >= 50`, `wallTimeMs > 15_000`, `failedJobs > 0`, or `mismatchedJobs > 0`).

Run: `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs`.
Expected: FAIL with exit 1 on missing modules.

- [ ] **Step 2: Implement event-loop probe, kline stub, and isolation orchestrator**

Create `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs`, `kline-stub.mjs`, and `isolation-run.mjs`.

- [ ] **Step 3: Run unit tests and ESLint**

Run: `node --test apps/api/perf/strategy-backtest/isolation-run.test.mjs`.
Expected: PASS with exit 0 (`# fail 0`).

Run: `pnpm exec eslint apps/api/perf/strategy-backtest/api-event-loop-probe.mjs apps/api/perf/strategy-backtest/kline-stub.mjs apps/api/perf/strategy-backtest/isolation-run.mjs apps/api/perf/strategy-backtest/isolation-run.test.mjs`.
Expected: exit 0.

- [ ] **Step 4: Review, report, commit, and stop**

Do the Phase 6 completion step in `README.md`.
