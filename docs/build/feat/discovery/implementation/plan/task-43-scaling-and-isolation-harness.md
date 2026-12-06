# Task 43: Multi-Account Scaling and API Isolation Benchmark Harness

Read this file to build and test the benchmark harness for concurrency scaling (`QA-03`, `QA-22`), API isolation (`QA-21`), loop observability (`QA-08`), and `pg-boss` bottleneck profiling.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/quality-attributes.md` (`QA-03`, `QA-08`, `QA-21`, `QA-22`)
- `docs/architecture/15-search.md`, `docs/architecture/21-database.md`, `docs/architecture/22-api-endpoints.md`
- `docs/architecture/30-decisions.md` (`ADR-018`, `ADR-024`, `ADR-025`, `ADR-029`)
- `apps/web/e2e/discovery/system-harness.ts`, `apps/web/e2e/discovery/measurement.ts`
- `apps/api/perf/strategy-backtest/isolation-run.mjs`, `apps/api/perf/strategy-backtest/api-event-loop-probe.mjs`
- `apps/worker/src/index.ts`, `apps/worker/src/jobs/search-evaluate.handler.ts`, `apps/worker/src/search/search-dispatcher.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/perf/discovery/scaling-harness.mjs`
- Create: `apps/api/perf/discovery/scaling-metrics.mjs`
- Create: `apps/api/perf/discovery/scaling-metrics.test.mjs`

**Interfaces:**

- `apps/api/perf/discovery/scaling-metrics.mjs`:
  - Export pure functions:
    - `nearestRankPercentile(values, p)` (throws on empty or non-finite values).
    - `computeScalingSummary(tiers)` returning for each tier (`concurrency: 1 | 2 | 4 | 8`): `candidatesPerMinute`, `speedupVs1`, `scalingFactorVsIdeal` (`wallMs(N) / (wallMs(1) / N)`), `qa03Within120Percent` (`scalingFactorVsIdeal <= 1.2`), and `efficiencyPercent`.
    - `computeStageBreakdown(samples)` returning median and p95 for `queueDispatchWaitMs`, `permitWaitMs`, `workerThreadMs`, `dbCommitMs`, and `queueAndDbOverheadRatio` (`(turnaroundMs - workerThreadMs) / turnaroundMs`).
    - `evaluateQueueDecision(input)` implementing the pre-committed `pg-boss` vs. Redis rule:
      - Return `'keep_pg_boss'` when `qa21Passed === true`, `zeroIntegrityViolations === true`, and `queueAndDbOverheadRatio < 0.2`.
      - Return `'migrate_redis_bullmq'` otherwise, with explicit trigger reasons.
    - `checkQa08Fields(detail)` checking that all five `QA-08` metrics exist and stay fresh within `10,000 ms` (`status`, `evaluatedCount`, `activeDurationMs`, `failedCount`, and Top-1 candidate when `evaluatedCount > 0`).
- `apps/api/perf/discovery/scaling-harness.mjs`:
  - Run as a CLI script via `node apps/api/perf/discovery/scaling-harness.mjs` with optional `--tiers=1,2,4,8` and `--candidates-per-tier=64` flags.
  - Default batch size is `64` candidates per tier (agent-proposed value). This batch divides evenly across 1, 2, and 4 accounts and finishes all four tiers in under 15 minutes. Running 10,000 real 100k-candle candidates at `N = 1` takes ~2 hours.
  - Configure each session with `stopConditions.candidates = 10000`, `100,000` closed candles from the local kline stub, four strategy blocks, and identical fixed seed (`seed = 20261206`) per `QA-21` and `QA-22`. Stop sessions cleanly once the tier completes its measured candidate batch.
  - Use an isolated `<POSTGRES_DB>_perf_discovery` database, isolated ports (API `3014`, kline stub `3114`), compiled production builds (`apps/api/dist/index.js`, `apps/worker/dist/index.js`, `packages/engine/dist/search-engine-artifact.mjs`), and `api-event-loop-probe.mjs` on API.
  - Tier mapping matching DB permit limits (`2` permits per account, `8` system-wide):
    - `N = 1`: `1` account, `SEARCH_WORKER_CONCURRENCY = 1`
    - `N = 2`: `1` account, `SEARCH_WORKER_CONCURRENCY = 2`
    - `N = 4`: `2` accounts, `SEARCH_WORKER_CONCURRENCY = 4`
    - `N = 8`: `4` accounts, `SEARCH_WORKER_CONCURRENCY = 8`
  - At `N = 8`, run concurrent API load (`QA-21`):
    - Repeated Leaderboard and session detail reads across all 4 accounts. Measure HTTP p50/p95/p99 and failed read count (gate: p95 `< 500 ms`, `0` read errors).
    - Pause and Resume control requests across accounts. Measure HTTP request-to-response p50/p95 (gate: p95 `< 1,000 ms`).
    - Check `QA-08` observability fields on sampled detail responses.
  - Collect PostgreSQL and process telemetry during each tier without changing production code:
    - Query `search_dispatch`, `search_attempts`, `search_candidates`, and `pg_stat_activity` / `pg_locks` wait counts on a 500 ms interval.
    - Sample API, Worker, and driver process CPU and RSS memory. Check that the driver does not saturate.
    - Check `0` duplicate sequences per session and `0` cross-account candidate or Leaderboard leakage across all accounts and tiers.
  - Write `manifest.json`, `samples.jsonl`, and `summary.json` under `docs/testing/evidence/discovery/scaling-and-isolation-v1/` before checking exit status.

**STOP when:**

- The harness needs a production code edit or a new test-only API route.
- Occupied ports or missing compiled `dist/` bundles prevent isolated startup.
- Any unit test fails after two attempts.

**Forbidden:**

- Edit production source files under `apps/api/src/`, `apps/worker/src/`, `packages/engine/src/`, or `apps/web/app/`.
- Disable API rate limits or bypass permit enforcement.
- Replace real Search evaluation with stubbed completions.

- [ ] **Step 1: Write failing unit tests for `scaling-metrics.mjs`**

1. Create `apps/api/perf/discovery/scaling-metrics.test.mjs` using `node:test` and `node:assert/strict`.
2. Test `nearestRankPercentile`, `computeScalingSummary` (both passing `<= 1.2` and failing `> 1.2` cases), `computeStageBreakdown`, `evaluateQueueDecision` (both `keep_pg_boss` and `migrate_redis_bullmq` trigger branches), and `checkQa08Fields`.
3. Run `node --test apps/api/perf/discovery/scaling-metrics.test.mjs`.
   - Expected: FAIL with exit 1 because `scaling-metrics.mjs` does not exist yet. Record the failing output.

- [ ] **Step 2: Implement `scaling-metrics.mjs` and pass unit tests**

1. Create `apps/api/perf/discovery/scaling-metrics.mjs`.
2. Run `node --test apps/api/perf/discovery/scaling-metrics.test.mjs`.
   - Expected: PASS with exit 0.

- [ ] **Step 3: Implement `scaling-harness.mjs` and run a smoke dry-run**

1. Create `apps/api/perf/discovery/scaling-harness.mjs`.
2. Run `pnpm --filter @crypto-force/engine build`, `pnpm --filter @crypto-force/api build`, and `pnpm --filter @crypto-force/worker build`.
3. Run a small smoke check with `--tiers=1,2 --candidates-per-tier=4 --dry-run` outside `docs/testing/evidence/`. Check isolated DB setup, API/Worker startup, telemetry collection, and clean process shutdown.
4. Check that zero orphan Node processes remain after exit.

- [ ] **Step 4: Run scoped checks and independent review**

1. Run `pnpm exec eslint apps/api/perf/discovery/scaling-metrics.mjs apps/api/perf/discovery/scaling-metrics.test.mjs apps/api/perf/discovery/scaling-harness.mjs`.
2. Run `pnpm exec prettier --check` on all changed files.
3. Run an independent read-only review of the harness logic, clock/percentile math, and queue decision rule.

- [ ] **Step 5: Write the report file and stop**

Follow the Task protocol in `README.md`. Record the red test output, the green test output, the smoke dry-run result, and what the smoke run does not prove.
