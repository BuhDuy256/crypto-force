# Task 44 Report: Run concurrent jobs and API isolation benchmark (`QA-19`, `QA-04`, `QA-07`)

Read this report for the final three-run benchmark measurements, pass criteria verification, and evidence paths of Task 44.

## Status: PASSED

All `QA-19`, `QA-04`, and `QA-07` criteria passed across all three measured runs (`r1`, `r2`, `r3`) in `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json` (`qa19Passed: true`, `qa07Passed: true`, `allPassed: true`).
An initial pre-optimization execution stopped on `ECONNRESET` teardown and `QA-19` latency/wall-time failures (`wallTimeMs = 70,385.45 ms`, `apiHttpP95Ms = 1,816.71 ms`, `apiEventLoopLagP95Ms = 171.05 ms`).
After user approval, [Task 44b](task-44b-optimize-backtest-isolation-and-throughput.md) fixed those bottlenecks before this official three-run execution.

## 1. Host environment (`summary.json`)

| Property | Measured value |
| --- | --- |
| Operating system | `win32 10.0.26300` |
| Hostname | `DESKTOP-KE0DR9U` |
| CPU | `13th Gen Intel(R) Core(TM) i7-1355U` (`12` logical cores) |
| Total RAM | `16,857,645,056` bytes (`15.70 GiB`) |
| Free RAM at completion | `3,958,358,016` bytes (`3.69 GiB`) |
| Node.js version | `v22.23.5` |
| PostgreSQL version | `17.10` (`crypto_force_backtest_perf`) |
| API build | `apps/api/dist/index.js` (`http://127.0.0.1:3097`) |
| Worker build | `apps/worker/dist/index.js` (`BACKTEST_WORKER_CONCURRENCY=8`) |
| Kline stub | `http://127.0.0.1:3098` |

## 2. Baseline vs Under Load API latency and event-loop lag (`r1` to `r3`)

Source: `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json` (10-second Baseline window and 8-job 100,800-candle Under Load window with 10 authenticated API clients).

| Metric | Baseline median (min – max) | Under Load median (min – max) | Target (`QA-19` / `QA-04`) | Result |
| --- | ---: | ---: | ---: | :---: |
| API HTTP p50 (ms) | `29.85` (`28.37` – `30.30`) | `121.70` (`107.43` – `122.34`) | — | — |
| API HTTP p95 (ms) | `102.83` (`100.24` – `112.06`) | `260.08` (`231.23` – `281.35`) | `< 500` | Pass |
| API HTTP p99 (ms) | `136.91` (`134.40` – `214.01`) | `313.39` (`287.70` – `340.50`) | — | — |
| API HTTP 5xx errors | `0` (`0` – `0`) | `0` (`0` – `0`) | `0` | Pass |
| Event-loop lag p50 (ms) | — | `13.69` (`13.58` – `13.71`) | — | — |
| Event-loop lag p95 (ms) | `23.58` (`23.54` – `23.67`) | `34.77` (`34.67` – `35.91`) | `< 50` | Pass |
| Event-loop lag p99 (ms) | — | `66.68` (`53.74` – `82.18`) | — | — |

In `r1`, Baseline processed `412` HTTP requests in `10,000 ms` (`0` errors) and Under Load processed `318` HTTP requests in `10,483 ms` (`0` errors, `max = 302.59 ms`).

## 3. Concurrent jobs, fault isolation, and WebSocket lag (`r1` to `r3`)

- **Wall time (8 concurrent 100,800-candle jobs):** median `7,588.51 ms` (`r1 = 9,949.11 ms`, `r2 = 7,588.51 ms`, `r3 = 7,525.64 ms`, target `<= 15,000 ms`, **Pass**).
- **Reconciliation:** `8/8` jobs completed with `100,800` candles each, `0` failed jobs, and `0` cross-user mismatches across all three runs (**Pass**).
- **Fault isolation (`QA-07`):** `qa07Passed = true` across all three runs (`1` injected `SOLUSDT` failure caused `0` failures among the `7` valid concurrent jobs, **Pass**).
- **WebSocket delivery lag:** progress lag p95 median `599 ms` (`581` – `1,029 ms`), terminal lag p95 `1,508` – `2,152 ms`.

### Per-job timing breakdown (`r1/jobs.json`, `wallTimeMs = 9,949.11 ms`)

| Job | Pair | Strategy kind | `submitDurationMs` | `queueWaitMs` | `candleFetchMs` | `workerThreadMs` | `durationMs` |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Job 01 | `BTCUSDT` | `ma_crossover` | `510.00` | `617` | `4,109` | `3,284` | `8,513` |
| Job 02 | `ETHUSDT` | `ma_crossover` | `516.35` | `579` | `3,383` | `3,766` | `8,738` |
| Job 03 | `SOLUSDT` | `rsi` | `527.03` | `555` | `3,302` | `2,308` | `6,313` |
| Job 04 | `BTCUSDT` | `bollinger_bands` | `618.38` | `616` | `4,217` | `3,326` | `8,624` |
| Job 05 | `ETHUSDT` | `support_resistance` | `617.09` | `584` | `3,380` | `3,588` | `9,004` |
| Job 06 | `SOLUSDT` | `macd` | `498.75` | `593` | `3,223` | `3,116` | `8,810` |
| Job 07 | `BTCUSDT` | `composite` | `523.14` | `579` | `3,851` | `3,765` | `9,050` |
| Job 08 | `ETHUSDT` | `rule_set` | `612.81` | `599` | `3,464` | `4,128` | `8,333` |

## 4. Process CPU and RAM summary (`summary.json`)

| Process | Avg CPU median (% of 1 core, min – max) | Avg CPU (% of host) | Max RAM range across `r1`–`r3` (MB) | Saturation |
| --- | ---: | ---: | ---: | :---: |
| `api` | `74.96%` (`73.93%` – `79.44%`) | `6.25%` | `144.66` – `179.20` | No |
| `worker` | `139.28%` (`134.03%` – `143.16%`) | `11.61%` | `1,194.55` – `1,276.94` | No |
| `driver` | `18.48%` (`1.54%` of host median, `1.54%` – `1.97%`) | `1.54%` | `222.55` – `234.23` | `driverSaturated = false` |

## Verification commands and exit codes

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api build` and `pnpm --filter @crypto-force/worker build` | Exit 0. |
| `pnpm db:up` | Exit 0 (`crypto-force-postgres-1` running). |
| `node apps/api/perf/strategy-backtest/isolation-run.mjs seed` | Exit 0 (`8` job users, `10` API users seeded in `crypto_force_backtest_perf`). |
| `node apps/api/perf/strategy-backtest/isolation-run.mjs validate` | Exit 0 (`allChecksPassed: true`, `cleanSmokePassed: true`, `faultPassed: true`). |
| `node apps/api/perf/strategy-backtest/isolation-run.mjs run --runs=3` | Exit 0 (`qa19Passed: true`, `qa07Passed: true`, `allPassed: true`). |
| `netstat -ano \| Select-String -Pattern ":(3097\|3098)\b" \| Select-String "LISTENING"` | Exit 0. Zero output lines (no lingering sockets). |

## What the checks do not prove

- Measurements ran on one local Windows 11 laptop (`i7-1355U`, 12 logical cores) against a local deterministic kline stub (`127.0.0.1:3098`). Live Binance network latency and multi-host production network hops remain outside this benchmark.
- Scaling beyond 8 concurrent worker jobs or horizontal multi-node worker scaling (`QA-03` at 10,000 candidates) belongs to future Discovery Search work.
