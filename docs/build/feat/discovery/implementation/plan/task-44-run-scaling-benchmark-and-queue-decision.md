# Task 44: Run Scaling Benchmark and Record `pg-boss` vs. Redis Decision

Read this file to run the official multi-account scaling and API isolation benchmark (`QA-03`, `QA-08`, `QA-21`, `QA-22`) and record the measured `pg-boss` vs. Redis decision (`ADR-030`).

**Type:** Code

**Execution:** Executed with open gates. [Report](../reports/task-44-run-scaling-benchmark-and-queue-decision.md). The user authorized scope decisions and omitted independent review. The four-tier measurement completes at HEAD `eef8e9d`; QA-21 and QA-03 fail. No queue policy pass applies.

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/quality-attributes.md` (`QA-03`, `QA-08`, `QA-21`, `QA-22`)
- `docs/architecture/30-decisions.md` (`ADR-018` revisit criteria, `ADR-024`, `ADR-025`, `ADR-029`)
- `docs/conventions/docs.md` (Vietnamese prose rules and citation format for `docs/architecture/`)
- `apps/api/perf/discovery/scaling-harness.mjs`, `apps/api/perf/discovery/scaling-metrics.mjs`
- `docs/testing/evidence/discovery/artifact-throughput-v1/summary.json`

**Files:**

- Create: `docs/testing/evidence/discovery/scaling-and-isolation-v1/manifest.json`
- Create: `docs/testing/evidence/discovery/scaling-and-isolation-v1/samples.jsonl`
- Create: `docs/testing/evidence/discovery/scaling-and-isolation-v1/summary.json`
- Change: `docs/testing/evidence/README.md` (link `scaling-and-isolation-v1/`)
- Change: `docs/architecture/30-decisions.md` (add `ADR-030` with measured `pg-boss` vs. Redis evidence)

**Interfaces:**

- Official benchmark command:
  - Run `pnpm db:up`, `pnpm --filter @crypto-force/engine build`, `pnpm --filter @crypto-force/api build`, `pnpm --filter @crypto-force/worker build`.
  - Run `node apps/api/perf/discovery/scaling-harness.mjs --tiers=1,2,4,8 --candidates-per-tier=64`.
- Evidence outputs in `docs/testing/evidence/discovery/scaling-and-isolation-v1/`:
  - `manifest.json`: OS, CPU model, logical core count, RAM, Node version, pnpm version, PostgreSQL version, git HEAD, and dirty paths. Also record artifact digest, tier configurations, candidate batch size, candle count (`100,000`), and seed (`20261206`).
  - `samples.jsonl`: raw per-candidate timing samples, API read/control HTTP latencies, event-loop lag samples, and PostgreSQL/process telemetry snapshots.
  - `summary.json`: per-tier throughput (`candidates/min`), speedup, `QA-03` scaling factor (`T(N) / (T(1) / N)`), and `QA-22` duplicate/leakage counts (`0`). Also record `QA-21` API read p95 (`< 500 ms`), control ack p95 (`< 1,000 ms`), failed reads (`0`), `QA-08` 5-field observability result, stage breakdown, and `queueDecision` (`keep_pg_boss` or `migrate_redis_bullmq`).
- `docs/architecture/30-decisions.md` (`ADR-030`, Vietnamese per `docs/conventions/docs.md`):
  - State the measured decision (`keep_pg_boss` or `migrate_redis_bullmq`) strictly from `scaling-and-isolation-v1/summary.json`.
  - Include the measured table for `N = 1, 2, 4, 8` (throughput, speedup, scaling factor, API read p95, control p95, queue/DB overhead ratio, lock wait observations, and CPU/RAM).
  - State explicit hardware limits (single Windows laptop host, 12 logical cores, local kline stub, 64-candidate bounded batch per tier) and concrete revisit triggers.

**STOP when:**

- `QA-21` fails (Leaderboard read p95 `>= 500 ms`, control ack p95 `>= 1,000 ms`, or any failed read) or any duplicate/cross-account leakage occurs. Keep raw evidence and report the root cause before choosing an optimization task (`Task 44b`) or a Redis/BullMQ migration.
- `queueDecision` returns `migrate_redis_bullmq`. Keep raw evidence, record `ADR-030` with the measured bottleneck, and STOP for product owner approval before introducing Redis infrastructure.
- Note on `QA-03` scaling factor on a laptop host: `QA-21` and `QA-22` integrity may pass while `N = 8` scaling exceeds `1.2` due to CPU thermal throttling or hyperthreading saturation. Keep raw evidence, report the measured `QA-03` result honestly as hardware-bounded on this host, and record the CPU vs. queue breakdown in `ADR-030`.

**Forbidden:**

- Edit production code during an official measurement run.
- Cherry-pick a tier or hide a failed `QA-03`, `QA-21`, or `QA-22` check.
- Fabricate Redis numbers or claim Redis is faster without measuring it.

- [x] **Step 1: Check clean build and database readiness**

1. Run `pnpm db:up`.
2. Run `pnpm --filter @crypto-force/engine build`, `pnpm --filter @crypto-force/api build`, and `pnpm --filter @crypto-force/worker build`.
3. Check that no stale API or Worker processes occupy ports `3014` or `3114`.

- [x] **Step 2: Run the official 4-tier scaling and API isolation benchmark**

1. Run `node apps/api/perf/discovery/scaling-harness.mjs --tiers=1,2,4,8 --candidates-per-tier=64`.
2. Check that the harness wrote `manifest.json`, `samples.jsonl`, and `summary.json` under `docs/testing/evidence/discovery/scaling-and-isolation-v1/`.
3. Inspect `summary.json` for `QA-03`, `QA-08`, `QA-21`, `QA-22`, stage breakdown, and `queueDecision`.
4. If a STOP condition triggers (`QA-21` failure, integrity failure, or `migrate_redis_bullmq`), stop here, keep raw evidence, and report findings.

- [x] **Step 3: Record `ADR-030` and link evidence**

1. Add `## ADR-030` to `docs/architecture/30-decisions.md` in Vietnamese with exact numbers from `scaling-and-isolation-v1/summary.json`, controlled-benchmark limitations, and revisit triggers.
2. Link `scaling-and-isolation-v1/` in `docs/testing/evidence/README.md`.

- [x] **Step 4: Run scoped checks and independent review**

1. Run `pnpm exec prettier --check docs/architecture/30-decisions.md docs/testing/evidence/README.md docs/testing/evidence/discovery/scaling-and-isolation-v1/manifest.json docs/testing/evidence/discovery/scaling-and-isolation-v1/summary.json`.
2. Run `pnpm check:docs` and check that only the accepted 28 baseline problems appear.
3. Run an independent read-only review checking that every number in `ADR-030` matches `summary.json` verbatim.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol in `README.md`. Record exact metrics per tier (`N = 1, 2, 4, 8`), the `pg-boss` vs. Redis verdict, and what the benchmark does not prove.
