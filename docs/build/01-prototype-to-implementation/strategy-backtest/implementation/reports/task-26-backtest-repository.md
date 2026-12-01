# Task 26 Report: Backtest runs, trades, and series repository

Adds the Drizzle repository for Backtest run snapshots, the single manual-run guard, Library drift detection, trade pagination, and cancellation flags.

## Scope

- `apps/api/src/repositories/backtest.repository.ts` (new).
- `apps/api/test/strategy-backtest/backtest-repository.test.ts` (new).
- `CHANGELOG.md`, this report, the task file, and the two tracking tables.

No service, route, or worker calls the repository yet. Tasks 29 and 32 consume it.

## Changes

- `createRunningRun` takes `pg_advisory_xact_lock(hashtext(userId))`, allocates `max(run_number) + 1` for the account, and inserts the run with `origin = 'manual'`, `status = 'running'`, `progress_percent = 0`, the injected `started_at`, and every immutable snapshot field. A `23505` on `uq_backtest_runs_active_manual` becomes `BACKTEST_ALREADY_RUNNING` and carries the current active run.
- If the conflicting run reaches a terminal state between the unique violation and the active-run lookup, the repository makes one more insert attempt. This keeps the conflict response's `activeRun` non-null, as `backtestConflictErrorSchema` requires.
- `findActiveByUser` returns the newest `running` manual run for the account or `null`.
- `listByUser` filters by `user_id` and optional `strategyId`, sorts `started_at DESC` with `id ASC` as a tie-breaker, and applies `limit` only when given. It reads `backtest_runs` alone.
- `findDetailByIdForUser` joins `backtest_run_series` and `LEFT JOIN strategies` on the same owner with `deleted_at IS NULL`. `drift.deletedFromLibrary` is `true` only when `strategyOrigin = 'library'` and no active Library row joins. The snapshot columns always come from `backtest_runs`.
- `listTradesPage` first checks that the run belongs to the user, then counts all `backtest_trades` rows and reads one page ordered by `trade_index ASC`.
- `requestCancel` sets `cancel_requested_at = now()` only where the run is `running`, then returns the current row. `clearCancelRequest` sets it to `NULL` only while the run is `running`.
- `markEnqueueFailed` sets `status = 'failed'`, the failure code and reason, and `ended_at` only where `status = 'running'`, so a late failure cannot replace a terminal state (BT-112).
- `findByIdForUser` reads one run for the owner or returns `null`.
- PostgreSQL `23505` detection walks the `cause` chain, as in the Strategy Library repository.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-repository.test.ts` exited 1 with `Cannot find module '../../src/repositories/backtest.repository'`.

That run proves only that the import was absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to the product file, ran the named test, and restored the file. Each mutation made the test exit 1.

| Mutation | Failing test |
| --- | --- |
| Drop the run-number advisory lock. | `waits for the account lock before allocating a run number` |
| Always allocate run number 1. | `numbers runs per account and frees the guard when a run fails to enqueue` |
| Allow the strategy join to see soft-deleted rows. | `keeps the run snapshot and reports drift after an edit and a soft delete` |
| Report drift from the join alone and ignore `strategyOrigin`. | `never reports Library drift for unsaved and builtin runs` |
| Ignore the page offset. | `returns the requested page in trade index order with the total count` |
| Drop the `status = 'running'` guard from both cancellation updates. | `sets cancel_requested_at only while running and clears it on request` |
| Sort every list oldest first. | `lists newest first, filters by strategy, and applies the limit` |
| Drop the owner filter from the single-run select. | `returns null for another user run and leaves it unchanged` |
| Drop the `status = 'running'` guard from `markEnqueueFailed`. | `numbers runs per account and frees the guard when a run fails to enqueue` |
| Stop mapping the active-run unique violation. | `creates one run and reports the active run when two calls race` |
| Throw the conflict without `activeRun`. | `creates one run and reports the active run when two calls race` |
| Ignore the injected clock and call `new Date()`. | `sets cancel_requested_at only while running and clears it on request` |

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-repository.test.ts` | Exit 0. 9 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint apps/api/src/repositories/backtest.repository.ts apps/api/test/strategy-backtest/backtest-repository.test.ts` | Exit 0. |
| `pnpm exec prettier --check` on both files | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm check:exports` | Exit 1 with only the pre-existing unused `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts:129`. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reported findings. All are closed.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | The race test had no mutation that made it fail, although it asserts the unique-violation mapping and `activeRun`. | Added two mutants: stop mapping `uq_backtest_runs_active_manual`, and throw the conflict without `activeRun`. Both fail the race test. |
| 2 | No mutation proved that the repository uses the injected clock. | Added a mutant that replaces the injected clock with `new Date()`. The cancellation timestamp test fails. |
| 3 | The test header pointed to this report before the report existed. | This report now exists, and `pnpm check:docs` no longer reports the link. |
| 4 | The author's `prettier --check` claim was false after the last test edit. | Ran `prettier --write` on both files and re-ran `prettier --check`. It now exits 0. |
| 5 | A conflict can lose its `activeRun` when the conflicting run finishes between the unique violation and the lookup, while the shared schema requires `activeRun`. | The repository now retries the insert once when the lookup finds no active run. The conflict error keeps a non-null `activeRun` for every conflict that follows a successful lookup. |

## What the checks do not prove

- The retry branch after an empty active-run lookup has no test: the window needs a run to reach a terminal state between two statements in the same request. A second race inside the retry still throws a conflict without `activeRun`.
- The race test proves the unique index rejects the second run. A separate `pg_locks` test, copied from Task 25, proves the advisory lock; removing the lock fails that test.
- The tests run against a local PostgreSQL instance. They do not prove behavior under connection-pool exhaustion or a remote database.
- `listTradesPage` trusts `page >= 1` and `pageSize >= 1`. Task 30 validates the query before it calls the repository.
- `markEnqueueFailed` takes no `user_id`, per the task interface. Any caller that holds a run id can fail a running run; the service owns that call.
- No service, route, or worker calls the repository yet. These checks do not prove Task 29 or Task 32 wiring.
- `pnpm check:exports` still fails on the pre-existing `formatRunTitle` finding, so its result does not prove the full export check for this task.
