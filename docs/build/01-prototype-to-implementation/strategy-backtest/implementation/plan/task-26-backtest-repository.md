# Task 26: Backtest runs, trades, and series repository

Read this file to implement the Drizzle repository for Backtest runs, immutable snapshots, drift detection, trade pagination, and cancellation flags.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/21-database.md` (section `Thiết kế schema Strategy Library và Backtest (Phase 4)`).
- `docs/architecture/20-state-machine.md` (section `Vòng đời Backtest Run`).
- `docs/architecture/30-decisions.md` (`ADR-017`).
- `apps/api/src/database/schema/backtest.ts`.
- `apps/api/src/database/schema/strategy.ts`.
- `apps/api/src/database/client.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/repositories/backtest.repository.ts`.
- Create: `apps/api/test/strategy-backtest/backtest-repository.test.ts`.

**Interfaces:**

- Export `BacktestRepositoryError` with `code: 'RUN_NOT_FOUND' | 'BACKTEST_ALREADY_RUNNING'` (carries `activeRun?: BacktestRunRow` when conflict occurs).
- Export `createBacktestRepository(db: Database, options?: { now?: () => Date })` returning `BacktestRepository`:
  - `createRunningRun(userId: string, input: CreateRunningBacktestRowInput): Promise<BacktestRunRow>` (allocates next `run_number` for `userId`, inserts `status: 'running'`, stores immutable snapshot fields and `strategyOrigin`, maps `uq_backtest_runs_active_manual` violation `23505` to `BACKTEST_ALREADY_RUNNING` with the current active run).
  - `findActiveByUser(userId: string): Promise<BacktestRunRow | null>`.
  - `listByUser(userId: string, filters?: { strategyId?: string; limit?: number }): Promise<BacktestRunRow[]>` (sorted `started_at DESC`, does not join `backtest_trades` or `backtest_run_series`).
  - `findDetailByIdForUser(userId: string, runId: string): Promise<BacktestRunDetailRow | null>` (joins `backtest_run_series` and `LEFT JOIN strategies` where `strategies.deleted_at IS NULL` to compute `drift`: `deletedFromLibrary` is `true` only when `strategyOrigin === 'library'` and joined strategy is `null`).
  - `listTradesPage(userId: string, runId: string, page: number, pageSize: number): Promise<{ items: BacktestTradeRow[]; total: number } | null>` (returns `null` when run does not belong to `userId`. Orders by `trade_index ASC`).
  - `requestCancel(userId: string, runId: string): Promise<BacktestRunRow | null>` (updates `cancel_requested_at = now` only where `status = 'running'`, then returns current row).
  - `clearCancelRequest(userId: string, runId: string): Promise<void>` (sets `cancel_requested_at = NULL` where `status = 'running'`).
  - `markEnqueueFailed(runId: string, failureCode: string, failureReason: string): Promise<void>` (updates `status = 'failed'` only where `status = 'running'`).
  - `findByIdForUser(userId: string, runId: string): Promise<BacktestRunRow | null>`.

**STOP when:**

- PostgreSQL test database is unavailable.
- A terminal status update omits `WHERE id = $1 AND status = 'running'`.
- The same step fails twice.

**Forbidden:**

- Add a delete method for `backtest_runs` (`BT-87`).
- Put HTTP routing or queue publishing inside the repository.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Write failing repository integration tests**

Create `apps/api/test/strategy-backtest/backtest-repository.test.ts` testing:
1. Active-run guard: two concurrent `createRunningRun` calls for one user yield one created run and one `BACKTEST_ALREADY_RUNNING` carrying `activeRun`.
2. Snapshot isolation and drift: after editing, renaming, and soft-deleting a library strategy, `findDetailByIdForUser` keeps original snapshot fields and sets `drift.deletedFromLibrary = true`. For `strategyOrigin = 'unsaved'` and `'builtin'`, `drift.deletedFromLibrary` stays `false`.
3. Trade pagination: inserting 30 trades and reading `page = 2, pageSize = 10` returns trades 11 to 20 and `total = 30`.
4. Ownership isolation: User B receives `null` from `findDetailByIdForUser`, `listTradesPage`, and `requestCancel` for User A's run.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-repository.test.ts`.
Expected: FAIL with exit 1 on missing repository module.

- [ ] **Step 2: Implement `BacktestRepository`**

Create `apps/api/src/repositories/backtest.repository.ts`.

- [ ] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-repository.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/repositories/backtest.repository.ts apps/api/test/strategy-backtest/backtest-repository.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
