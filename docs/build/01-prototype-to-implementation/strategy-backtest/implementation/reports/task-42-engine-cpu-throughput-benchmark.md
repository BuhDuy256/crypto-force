# Task 42 Report: Pure engine CPU throughput benchmark (`QA-18`)

Read this report for the benchmark results, verification evidence, and review outcome of Task 42.

## Scope

This change creates only the six files listed in Task 42 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `apps/api/perf/strategy-backtest/candles-fixture.mjs` (new)
- `apps/api/perf/strategy-backtest/engine-worker.mjs` (new)
- `apps/api/perf/strategy-backtest/engine-benchmark.mjs` (new)
- `apps/api/perf/strategy-backtest/engine-benchmark.test.mjs` (new)
- `docs/testing/evidence/strategy-backtest/engine-throughput-v1/manifest.json` (new)
- `docs/testing/evidence/strategy-backtest/engine-throughput-v1/summary.json` (new)

Zero production files under `apps/*/src/` or `packages/` changed.

## Changes

- `apps/api/perf/strategy-backtest/candles-fixture.mjs`: implement deterministic Mulberry32 PRNG and multi-frequency sine-wave OHLCV candle generation (`BENCHMARK_SEED = 20261202`, `DEFAULT_START_TIME_MS = Date.UTC(2025, 0, 1)`).
- `apps/api/perf/strategy-backtest/engine-worker.mjs`: run `runBacktest` inside a persistent `node:worker_threads` worker, measure duration with `performance.now()`, hash `output.summary` with SHA-256, and compute `accountingMaxDelta`.
- `apps/api/perf/strategy-backtest/engine-benchmark.mjs`: define `BENCHMARK_STRATEGIES` (six single strategies plus `composite_3_block`), export `summarizeSamples` using `percentiles` from `apps/api/perf/market-data/aggregate.mjs`, run 5 warm-up plus 20 measured iterations for 50,000 and 100,000 candles, run 5 cold-spawn executions of compiled `apps/worker/dist/services/backtest-worker-thread.js` at 100,000 candles for `ma_crossover` and `composite_3_block`, and write `manifest.json` and `summary.json`.
- `apps/api/perf/strategy-backtest/engine-benchmark.test.mjs`: verify deterministic OHLCV fixture invariants and `summarizeSamples` percentile, throughput, determinism, and accounting gates with `node:test`.

## Measured results (`engine-throughput-v1`)

Environment: Windows `10.0.26300` (`x64`), 13th Gen Intel Core i7-1355U (12 logical cores), 16 GB RAM, Node.js `v22.23.5`, `ENGINE_VERSION = '1.1.0'`, git SHA `d44141ae08ed256859ac5b830bcb6d48031d1e3d`.

### Persistent worker (100,000 candles, 5 warm-up + 20 measured)

| Strategy | Trades | p50 (ms) | p95 (ms) | Candles/s (p95) | Deterministic | `accountingMaxDelta` | `qa18Passed` |
| --- | ---: | ---: | ---: | ---: | :---: | ---: | :---: |
| `ma_crossover` | 2,520 | 439.03 | 598.93 | 166,965 | `true` | `1.46e-11` | `true` |
| `rsi` | 736 | 368.10 | 415.11 | 240,902 | `true` | `1.46e-10` | `true` |
| `bollinger_bands` | 2,656 | 343.15 | 506.81 | 197,314 | `true` | `1.64e-11` | `true` |
| `support_resistance` | 7,560 | 438.50 | 696.88 | 143,497 | `true` | `3.09e-11` | `true` |
| `macd` | 8,541 | 519.48 | 615.01 | 162,600 | `true` | `2.73e-11` | `true` |
| `rule_set` | 81 | 552.73 | 689.36 | 145,061 | `true` | `2.73e-12` | `true` |
| `composite_3_block` | 4,772 | 602.70 | 861.09 | 116,132 | `true` | `4.37e-11` | `true` |

At 50,000 candles, all seven strategies also passed (`p95Ms` between `345.22 ms` and `405.22 ms`, `deterministic: true`, `accountingMaxDelta <= 5.82e-11`).

### Cold-spawn compiled worker (100,000 candles, 5 iterations)

| Strategy | Trades | p50 (ms) | p95 (ms) | Estimated spawn overhead p50 (ms) |
| --- | ---: | ---: | ---: | ---: |
| `ma_crossover` | 2,520 | 1,667.47 | 1,888.66 | 1,228.44 |
| `composite_3_block` | 4,772 | 1,748.49 | 1,851.23 | 1,145.79 |

Note on fixture calibration: the first benchmark run hit a STOP condition on `ma_crossover` (`accountingMaxDelta = 28`) and `macd` (`accountingMaxDelta = 48`) because an initial 8% periodic sine wave caused unrealistic exponential compounding into ~$10^{17}$–$10^{18}$ USD where float64 ULP exceeds `1e-6`. After user approval, `candles-fixture.mjs` was calibrated to realistic 1m wave and noise amplitudes and re-run with all seven strategies passing.

## Pre-implementation and mutant failure evidence

- Pre-implementation failure: `node --test apps/api/perf/strategy-backtest/engine-benchmark.test.mjs` exited 1 (`ERR_MODULE_NOT_FOUND` on `candles-fixture.mjs`).
- Mutant verification: temporarily breaking `high` in `candles-fixture.mjs` (`Math.min(open, close) * 0.9`), setting `candlesPerSecP95 = 0`, and changing `stats.p95 < thresholdMs` to `<=` in `engine-benchmark.mjs` caused all 3 tests to fail (`# pass 0`, `# fail 3`, exit 1). Restoring the implementation returned 3/3 passing.

## Verification

| Check | Result |
| --- | --- |
| `node --test apps/api/perf/strategy-backtest/engine-benchmark.test.mjs` | Exit 0. 3 tests, 3 passed, 0 failed. |
| `pnpm --filter @crypto-force/worker build` | Exit 0. Built `apps/worker/dist/services/backtest-worker-thread.js`. |
| `node --import tsx apps/api/perf/strategy-backtest/engine-benchmark.mjs` | Exit 0. `qa18All100kPassed: true` across all 7 strategies. |
| `pnpm exec eslint apps/api/perf/strategy-backtest/*.mjs` | Exit 0. |
| `pnpm exec prettier --check <changed/new files>` | Exit 0. |
| `pnpm check:docs` | Exit 1. Only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review findings

An independent `review-change` subagent reviewed the six new files and reported 1 high, 1 medium, and 1 low finding:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | None of the 3 unit tests had post-import mutant failure evidence (`ERR_MODULE_NOT_FOUND` occurred before assertions ran). | Fixed. Verified all 3 tests fail on targeted mutants in `candles-fixture.mjs` and `engine-benchmark.mjs`, restored both files, and re-ran tests, ESLint, and Prettier (all exit 0). |
| 2 | Header comment in `engine-benchmark.test.mjs` attributed determinism and accounting tolerance to `docs/UCs/quality-attributes.md` instead of Task 42's plan file. | Fixed. Updated the header comment to attribute `p95 < 1000 ms` (`>= 100,000 candles/s`) to `quality-attributes.md` (row `QA-18`) and determinism + `accountingMaxDelta <= 1e-6` to `task-42-engine-cpu-throughput-benchmark.md`. |
| 3 | `summarizeSamples` (and `BENCHMARK_STRATEGIES`) are exported without a non-test importer. | Kept. Task 42 `Interfaces` explicitly requires exporting both symbols from `engine-benchmark.mjs`. |

## What the checks do not prove

- Multi-job concurrent backtest throughput, API HTTP latency, API event-loop lag, and worker fault isolation (`QA-19`, `QA-04`, `QA-07`) remain pending in Tasks 43 and 44.
- Cold-spawn worker latency (~1.67–1.89 s at 100,000 candles) includes Node.js worker startup and structured-clone transfer overhead; `QA-18` measures pure engine execution time inside a worker thread.
