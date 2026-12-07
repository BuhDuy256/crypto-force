# Task 32: Worker job consumer, persistence writer, and orphan sweeper

Read this file to wire the `apps/worker` job handler, Backtest result writer, PostgreSQL progress bus, and 30-second orphan-run sweeper.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/20-state-machine.md` (sections `Vòng đời Backtest Run` and `Luồng thực thi và đồng bộ tiến độ`).
- `docs/architecture/22-api-endpoints.md` (sections `Cổng hàng đợi và bus tiến độ` and `Trường log observability cho Backtest`).
- `docs/architecture/23-security.md` (section `Tài sản và trust boundary`, row `Worker → PostgreSQL`).
- `apps/worker/src/index.ts`.
- `apps/worker/src/services/candle-loader.ts`.
- `apps/worker/src/services/backtest-thread-runner.ts`.
- `packages/shared/src/types/backtest-ports.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/worker/src/repositories/worker-backtest.repository.ts`.
- Create: `apps/worker/src/services/worker-progress-bus.ts`.
- Create: `apps/worker/src/services/orphan-run-sweeper.ts`.
- Create: `apps/worker/src/jobs/backtest.handler.ts`.
- Change: `apps/worker/src/index.ts`.
- Create: `apps/worker/test/backtest-worker.test.ts`.
- Change: `apps/worker/tsconfig.json` (user-approved test directory).
- Change: `apps/api/src/database/schema/backtest.ts` (user-approved price series storage).
- Create: `apps/api/drizzle/0002_early_banshee.sql` and its generated Drizzle metadata.

**Interfaces:**

- `apps/worker/src/repositories/worker-backtest.repository.ts`:
  - Strictly accesses `backtest_runs`, `backtest_trades`, and `backtest_run_series` via `pg.Pool`. Never queries `account`, `session`, or `verification`.
  - Methods: `loadRunningSnapshot(runId, userId)` (returns `null` if not `running` or `user_id` mismatches), `updateProgressAndHeartbeat(runId, progressPercent, now)` (monotonic `GREATEST(progress_percent, $2)` while `status = 'running'`), `isCancelRequested(runId)`, `commitCompleted(runId, output, endedAt)` (single transaction inserting `backtest_trades` + `backtest_run_series` and updating `backtest_runs` `WHERE id = $1 AND status = 'running'`, returning `false` if already terminal), `commitFailed(runId, failureCode, failureReason, endedAt)` (`WHERE id = $1 AND status = 'running'`), `commitCancelled(runId, endedAt)` (`WHERE id = $1 AND status = 'running'`), `findOrphanedRunningRuns(staleBefore, maxStartedBefore)`.
- `apps/worker/src/jobs/backtest.handler.ts`:
  - Export `createBacktestJobHandler({ repository, candleSource, progressBus, threadRunner, logger, now })` returning `handleJob(payload: BacktestJobPayload): Promise<void>`.
  - Load snapshot, fetch historical candles via `loadHistoricalCandles`, and start `startBacktestThread`. Throttle DB progress and `NOTIFY` updates to at most once per second. Listen on `progressBus` for `cancel_requested` plus a 1-second fallback poll on `isCancelRequested`. Commit terminal state atomically, publish terminal bus event, and log structured `pino` timing fields (`queueWaitMs`, `candleFetchMs`, `workerThreadMs`, `durationMs`).
- `apps/worker/src/services/orphan-run-sweeper.ts`:
  - Export `createOrphanRunSweeper({ repository, hasActiveQueueJob, progressBus, logger, now, intervalMs = 30_000, staleHeartbeatMs = 60_000, maxRunMs = 600_000 })` with `sweepOnce(): Promise<number>`, `start()`, and `stop()`.
  - Marks orphaned `running` rows `failed` (`WORKER_CRASHED`) and publishes `backtest_failed` to free `uq_backtest_runs_active_manual` (`QA-07`).

**STOP when:**

- A terminal commit omits `WHERE id = $1 AND status = 'running'` (`BT-112`).
- `apps/worker` imports source from `apps/api`.
- The same step fails twice.

**Forbidden:**

- Query `user`, `account`, `session`, `verification`, or `strategies` from `apps/worker`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing worker integration tests**

Create `apps/worker/test/backtest-worker.test.ts` testing:
1. Full job execution: inserts a `running` snapshot into test DB, runs `handleJob` with a synthetic `CandleBatchSource`, and verifies `status = 'completed'`, `backtest_trades` rows, `backtest_run_series` row, and `backtest_completed` bus event.
2. Snapshot isolation: editing or deleting the strategy row in `strategies` while the job runs does not change the executed rules or output.
3. Cancellation race: cancelling mid-run transitions once to `cancelled`. Sending a late cancel after `commitCompleted` never flips `completed` to `cancelled` (`BT-85`, `BT-112`).
4. Orphan recovery: `sweepOnce()` marks a stale `running` row with no active `pg-boss` job as `failed` (`WORKER_CRASHED`) and unblocks a subsequent manual run (`QA-07`).

Run: `pnpm --filter @crypto-force/worker test -- test/backtest-worker.test.ts`.
Expected: FAIL with exit 1 on missing worker handler modules.

- [x] **Step 2: Implement repository, progress bus, sweeper, job handler, and worker bootstrap**

Create the four worker modules and wire them into `apps/worker/src/index.ts` (register `boss.work('backtest.manual', { localConcurrency: env.BACKTEST_WORKER_CONCURRENCY }, ...)`, run startup sweep, start 30 s interval, and close all resources on `SIGINT`/`SIGTERM`).

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/worker test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/worker typecheck` and `pnpm --filter @crypto-force/worker build`.
Expected: exit 0.

Run: `pnpm exec eslint apps/worker/src/repositories/worker-backtest.repository.ts apps/worker/src/services/worker-progress-bus.ts apps/worker/src/services/orphan-run-sweeper.ts apps/worker/src/jobs/backtest.handler.ts apps/worker/src/index.ts apps/worker/test/backtest-worker.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
