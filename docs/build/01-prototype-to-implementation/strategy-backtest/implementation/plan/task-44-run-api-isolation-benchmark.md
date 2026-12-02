# Task 44: Run concurrent jobs and API isolation benchmark (`QA-19`, `QA-04`, `QA-07`)

Read this file to check the benchmark harness with fault injection, run three full measured isolation runs, and store evidence.

**Type:** Investigation

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 6 Decisions and Execution](../README.md#phase-6-decisions-and-execution) in `README.md`.
- `docs/UCs/quality-attributes.md` (rows `QA-04`, `QA-07`, `QA-19`).
- `apps/api/perf/strategy-backtest/isolation-run.mjs`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/manifest.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/baseline.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/under-load.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/jobs.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/fault-isolation.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/ws-progress.json`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/api-event-loop.jsonl`.
- Create: `docs/testing/evidence/strategy-backtest/api-isolation-v1/r1/host-monitor.jsonl`.
- Create: the same 8 files under `r2/` and `r3/` in `docs/testing/evidence/strategy-backtest/api-isolation-v1/`.

**Interfaces:**

- Uses `apps/api/perf/strategy-backtest/isolation-run.mjs` subcommands `seed`, `validate`, and `run --runs=3`.
- Uses compiled production builds `apps/api/dist/index.js` and `apps/worker/dist/index.js`.
- Pass criteria from `QA-19`, `QA-04`, and `QA-07` across runs `r1` to `r3`:
  - API HTTP latency under load: `p95 < 500 ms` with `0` unexpected 5xx errors.
  - API event-loop lag under load: `p95 < 50 ms`.
  - All 8 valid 100,800-candle jobs complete with `0` errors and `0` cross-user mismatches.
  - Wall time for all 8 valid concurrent jobs: `<= 15,000 ms`.
  - Fault isolation (`QA-07`): 1 injected failing job causes `0` failures among the 7 valid concurrent jobs.
  - No lingering `LISTENING` socket on ports `3097` or `3098` after exit.

**STOP when:**

- `pnpm db:up` fails or PostgreSQL is unreachable.
- `isolation-run.mjs validate` fails.
- Any measured criterion in `summary.json` fails (`apiHttpP95Ms >= 500`, `apiEventLoopLagP95Ms >= 50`, `wallTimeMs > 15_000`, `failedJobs > 0`, `mismatchedJobs > 0`, or `qa07Passed !== true`). Record the full measured breakdown (`queueWaitMs`, `candleFetchMs`, `workerThreadMs`, `durationMs`, `apiHttpP95Ms`, `apiEventLoopLagP95Ms`, host CPU and RAM) in the report and stop for user direction.
- Any socket remains in `LISTENING` state on port `3097` or `3098` after exit.
- The same step fails two times.

**Forbidden:**

- Edit any production source file under `apps/*/src/` or `packages/`.
- Weaken `QA-19`, `QA-04`, or `QA-07` thresholds, filter out slow runs, or fabricate numbers.
- Commit temporary cache files under `node_modules/.cache/`.

- [x] **Step 1: Build production API and Worker binaries and start PostgreSQL**

Run: `pnpm --filter @crypto-force/api build && pnpm --filter @crypto-force/worker build`.
Expected: PASS with exit 0.

Run: `pnpm db:up`.
Expected: PASS with exit 0.

- [x] **Step 2: Seed the dedicated benchmark database and check the harness**

Run: `node apps/api/perf/strategy-backtest/isolation-run.mjs seed`.
Expected: PASS with exit 0. Output shows 8 backtest job users and 10 API traffic users seeded in `<POSTGRES_DB>_backtest_perf`.

Run: `node apps/api/perf/strategy-backtest/isolation-run.mjs validate`.
Expected: PASS with exit 0. Both the clean smoke run and the fault-injection check pass.

- [x] **Step 3: Execute three measured isolation runs and check ports**

Run: `node apps/api/perf/strategy-backtest/isolation-run.mjs run --runs=3`.
Expected: PASS with exit 0. `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json` and `r1/` to `r3/` artifacts exist.

Run: `netstat -ano | grep -E ":(3097|3098)\b" | grep LISTENING`.
Expected: no line.

- [x] **Step 4: Inspect measured summary and record report**

Read `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json`.
Record tables in the Task 44 report for:
1. Host hardware, OS, Node version, and PostgreSQL version.
2. Baseline vs Under Load API HTTP latency (p50, p95, p99) and API event-loop lag (p50, p95, p99).
3. Eight concurrent 100,800-candle job timings (`wallTimeMs`, `queueWaitMs`, `candleFetchMs`, `workerThreadMs`, `durationMs`), `qa07Passed`, and WebSocket progress delivery lag.
4. Process CPU and RAM summary (`api`, `worker`, `driver`) and any saturation note.

If any `QA-19` or `QA-07` criterion failed, stop and send the report without committing evidence as passed.
If all criteria passed, do the Phase 6 completion step in `README.md`.
