# Task 42: Pure engine CPU throughput benchmark (`QA-18`)

Read this file to build and run the reproducible 50,000-candle and 100,000-candle CPU throughput benchmark in a worker thread.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 6 Decisions and Execution](../README.md#phase-6-decisions-and-execution) in `README.md`.
- `docs/UCs/quality-attributes.md` (row `QA-18`).
- `apps/api/perf/market-data/aggregate.mjs` (`percentiles`).
- `apps/worker/src/services/backtest-worker-thread.ts`.
- `packages/engine/src/backtesting/run-backtest.ts` (`runBacktest`, `ENGINE_VERSION`).
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/perf/strategy-backtest/candles-fixture.mjs`.
- Create: `apps/api/perf/strategy-backtest/engine-worker.mjs`.
- Create: `apps/api/perf/strategy-backtest/engine-benchmark.mjs`.
- Create: `apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`.
- Create: `docs/testing/evidence/strategy-backtest/engine-throughput-v1/manifest.json`.
- Create: `docs/testing/evidence/strategy-backtest/engine-throughput-v1/summary.json`.

**Interfaces:**

- `apps/api/perf/strategy-backtest/candles-fixture.mjs`:
  - Export `BENCHMARK_SEED = 20261202` and `DEFAULT_START_TIME_MS = Date.UTC(2025, 0, 1)`.
  - Export `generateSeededCandles({ count, timeframeMs = 60_000, startTimeMs = DEFAULT_START_TIME_MS, basePrice = 50_000, seed = BENCHMARK_SEED })`.
  - Use a deterministic Mulberry32 PRNG plus multi-frequency sine waves to produce positive OHLCV candles with `high >= max(open, close)`, `low <= min(open, close)`, `low > 0`, and strictly increasing `openTime`.
- `apps/api/perf/strategy-backtest/engine-worker.mjs`:
  - Run inside `node:worker_threads`.
  - Listen for `{ id, candles, strategy, config }` on `parentPort`.
  - Time `runBacktest({ candles, strategy, config })` with `performance.now()`.
  - Compute SHA-256 hash of `JSON.stringify(output.summary)` and `accountingMaxDelta = Math.max(Math.abs(s.grossPnlUsd - s.totalFeeUsd - s.totalSlippageUsd - s.netPnlUsd), Math.abs(config.capitalUsd + sumTradeNetPnl - finalEquity))`.
  - Post `{ id, durationMs, candleCount, tradeCount, summaryHash, accountingMaxDelta, engineVersion }`.
- `apps/api/perf/strategy-backtest/engine-benchmark.mjs`:
  - Export `BENCHMARK_STRATEGIES`:
    1. `ma_crossover` (`sma`, `fastPeriod: 20`, `slowPeriod: 50`, `signalMode: 'crossover'`, `allowShort: true`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    2. `rsi` (`period: 14`, `oversold: 30`, `overbought: 70`, `allowShort: true`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    3. `bollinger_bands` (`period: 20`, `stdDevMultiplier: 2`, `mode: 'reversion'`, `allowShort: true`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    4. `support_resistance` (`lookback: 20`, `tolerancePercent: 0.5`, `mode: 'reversion'`, `allowShort: true`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    5. `macd` (`fastPeriod: 12`, `slowPeriod: 26`, `signalPeriod: 9`, `signalMode: 'crossover'`, `allowShort: true`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    6. `rule_set` (depth-2 AND/OR on `rsi_threshold` + `bollinger_band` + `price_ma`, dedicated `exitLong`, `allowShort: false`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
    7. `composite_3_block` (`weighted`, weights `[0.4, 0.3, 0.3]`, blocks `ma_crossover`, `rsi`, `bollinger_bands`, `stopLossPercent: 2`, `takeProfitPercent: 4`).
  - Export `summarizeSamples({ durationsMs, candleCount, summaryHashes, accountingDeltas, thresholdMs = 1000 })` returning `p50Ms`, `p95Ms`, `p99Ms`, `minMs`, `maxMs`, `candlesPerSecP50`, `candlesPerSecP95`, `deterministic`, `accountingMaxDelta`, `accountingPassed` (`<= 1e-6`), and `qa18Passed` (`p95Ms < thresholdMs && deterministic && accountingPassed`).
  - CLI runs 5 warm-up + 20 measured iterations inside one persistent worker thread (`engine-worker.mjs`) for both `50_000` and `100_000` candles per strategy.
  - CLI also runs 5 cold-spawn executions of compiled `apps/worker/dist/services/backtest-worker-thread.js` at `100_000` candles for `ma_crossover` and `composite_3_block` to record thread spawn overhead separately.
  - Write `manifest.json` (OS, CPU, logical cores, RAM, Node version, git SHA, seed, iterations) and `summary.json` under `docs/testing/evidence/strategy-backtest/engine-throughput-v1/`.

**STOP when:**

- Any 100,000-candle strategy fails `qa18Passed` (`p95Ms >= 1000`, `deterministic === false`, or `accountingMaxDelta > 1e-6`). Record the exact measured values in the report and stop for user direction.
- Any edit touches a production source file under `apps/*/src/` or `packages/`.
- The same step fails two times.

**Forbidden:**

- Edit any production file in `apps/api/src/`, `apps/worker/src/`, `apps/web/`, `packages/shared/`, or `packages/engine/`.
- Fabricate, smooth, or omit outlier durations from measured iterations.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing unit tests for fixture generation and sample summarization**

Create `apps/api/perf/strategy-backtest/engine-benchmark.test.mjs` using `node:test` and `node:assert/strict` checking:
1. `generateSeededCandles({ count: 500 })` is deterministic across two calls and obeys `high >= max(open, close)`, `low <= min(open, close)`, `low > 0`, and strictly increasing `openTime`.
2. `summarizeSamples` computes exact `p50Ms`, `p95Ms`, `candlesPerSecP95`, and sets `qa18Passed: true` when `p95Ms < 1000`, hashes match, and `accountingMaxDelta <= 1e-6`.
3. `summarizeSamples` sets `qa18Passed: false` when `p95Ms >= 1000`, when two hashes differ, or when `accountingMaxDelta > 1e-6`.

Run: `node --test apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`.
Expected: FAIL with exit 1 on missing modules.

- [x] **Step 2: Implement fixture, worker runner, and benchmark CLI**

Create `apps/api/perf/strategy-backtest/candles-fixture.mjs`, `engine-worker.mjs`, and `engine-benchmark.mjs`.

Run: `node --test apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`.
Expected: PASS with exit 0 (`# fail 0`).

- [x] **Step 3: Build worker bundle and run the CPU throughput benchmark**

Run: `pnpm --filter @crypto-force/worker build`.
Expected: PASS with exit 0.

Run: `node --import tsx apps/api/perf/strategy-backtest/engine-benchmark.mjs`.
Expected: PASS with exit 0. `docs/testing/evidence/strategy-backtest/engine-throughput-v1/manifest.json` and `summary.json` exist, and every 100,000-candle strategy reports `qa18Passed: true`.

Run: `pnpm exec eslint apps/api/perf/strategy-backtest/candles-fixture.mjs apps/api/perf/strategy-backtest/engine-worker.mjs apps/api/perf/strategy-backtest/engine-benchmark.mjs apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 6 completion step in `README.md`.
