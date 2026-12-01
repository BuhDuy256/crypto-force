# Task 22 Report: Database schema and migration

Declares the five Strategy Library and Backtest Drizzle tables, generates the PostgreSQL migration, and proves the required constraints in an integration test.

## Scope

The change touches only the task's `Files`, plus its report and tracking updates:

- `apps/api/src/database/schema/strategy.ts` (new).
- `apps/api/src/database/schema/backtest.ts` (new).
- `apps/api/src/database/schema/index.ts` (exports the two new modules).
- `apps/api/drizzle/0001_famous_warstar.sql` and `apps/api/drizzle/meta/*` (generated).
- `apps/api/test/strategy-backtest/schema-constraints.test.ts` (new).

`apps/api/drizzle/0000_auth.sql` and `apps/api/src/database/schema/auth.ts` are unchanged. No repository or service logic is in this task.

## Changes

- `strategies`: `kind` CHECK (`strategy`, `composite`), partial unique index `uq_strategies_user_name_active` on `(user_id, lower(name)) WHERE deleted_at IS NULL`, partial unique index `uq_strategies_user_signal_source` on `(user_id) WHERE is_signal_source = true AND deleted_at IS NULL`, and index `idx_strategies_user_updated_at_active` on `(user_id, updated_at DESC) WHERE deleted_at IS NULL`. `revision` defaults to 1 and `is_signal_source` defaults to false.
- `strategy_versions`: `UNIQUE (strategy_id, version)`, FK to `strategies` with `ON DELETE CASCADE`, and nullable `input_mode`, `prompt`, `url`, `blocks_json`, `vote_method`, and `weights_json`.
- `backtest_runs`: all 46 columns of the Phase 4 ERD. CHECK constraints on `strategy_origin`, `status`, and `progress_percent`; `UNIQUE (user_id, run_number)`; partial unique index `uq_backtest_runs_active_manual` on `(user_id) WHERE status = 'running' AND origin = 'manual'`; indexes on `(user_id, started_at DESC)` and `(user_id, strategy_id, started_at DESC)`; FK to `strategies` with `ON DELETE SET NULL`.
- `backtest_trades`: `UNIQUE (run_id, trade_index)`, FK to `backtest_runs` with `ON DELETE CASCADE`, and nullable `stop_loss` and `take_profit` because the engine allows a trade without either level.
- `backtest_run_series`: `run_id` is the primary key and the FK to `backtest_runs` with `ON DELETE CASCADE`.
- Every price, fee, slippage, P/L, percent, score, and ratio column uses `numeric` with no precision or scale.
- The migration contains the three partial unique indexes, the four CHECK constraints, `ON DELETE SET NULL`, and the unbounded `numeric` columns.

## Pre-implementation failure evidence

- Before the schema modules existed, `pnpm --filter @crypto-force/api test -- test/strategy-backtest/schema-constraints.test.ts` exited 1 with `Cannot find module '../../src/database/schema/backtest'`. That run proves only that the imports were absent, so I also mutated the schema after the tests passed:

| Temporary mutation | Failing assertion |
| --- | --- |
| Name index without `lower()`. | `expected undefined to be '23505'` (case-insensitive duplicate accepted). |
| `uq_strategies_user_signal_source` dropped. | `expected undefined to be '23505'` (second signal source accepted). |
| `uq_backtest_runs_active_manual` dropped. | `expected undefined to be '23505'` (second running manual run accepted). |
| `strategy_id` FK changed to `ON DELETE CASCADE`. | `expected undefined to be null` (the run was deleted with the strategy). |
| `entry_price` and `quantity` changed to `numeric(20, 8)`. | `expected '0.00000001' to be '0.0000000123456789'`. |

The mutated run failed 5 of 5 tests. I restored the schema files and journal from a backup, deleted the temporary `0002_needy_marauders.sql` and its snapshot, and confirmed that `pnpm db:generate` prints `No schema changes, nothing to migrate`. The tests passed 5 of 5 again.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/schema-constraints.test.ts` | Exit 0. 5 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint <4 changed TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <4 changed TypeScript files>` | Exit 0. |
| `pnpm db:generate` | Exit 0. Wrote `0001_famous_warstar.sql`. A second run printed `No schema changes`. |
| `graphify update .` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. No finding points to a task 22 file. |

## Review findings

An independent `review-change` subagent reported 5 findings. All 5 are fixed.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | API workspace typecheck failed: `.catch(postgresError)` returned a union of the row and the error, so `.code` and `.constraint` did not type-check. | Fixed. `tryInsertStrategy` and `tryInsertRun` return only `{ code, constraint? } \| undefined`. `pnpm --filter @crypto-force/api typecheck` exits 0. |
| 2 | The only recorded test failure was a missing module, so no assertion had evidence that it can fail. | Fixed. The mutation table above records a defect that made each of the 5 tests fail. |
| 3 | The test header said "one manual run at a time" and "one signal source per account", while the database applies both to active rows only. | Fixed. The header now says "one running manual run at a time" and "one active signal source per account". |
| 4 | The test header had no run command and named `vitest.config.ts` as the place that rebuilds the database. | Fixed. The header gives `pnpm db:up` and the test command, and names `apps/api/test/global-setup.ts`, which `vitest.config.ts` declares. |
| 5 | The numeric test name did not match its assertions, and a `text` column would also pass it. | Fixed. The test is named "stores trade values as full-precision numeric values" and asserts `pg_typeof` is `numeric` for `entry_price` and `quantity`, next to the exact stored strings. |

## What the checks do not prove

- The migration is applied only to the throwaway `<POSTGRES_DB>_test` database. This task does not run `pnpm db:migrate` on the developer database.
- The tests write rows with Drizzle and read the constraint results. No repository or service reads these tables yet (Tasks 25 and 26), so column mapping in application queries stays unverified.
- The checks prove constraints and column types on single connections. They do not measure index usage, query plans, or behavior under concurrent transactions.
- The generated SQL is inspected by eye. No automated check compares the migration to the architecture document.
