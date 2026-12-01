# Task 25 Report: Strategy Library repository

Adds the Drizzle repository for versioned Strategy Library persistence with optimistic locking, advisory-locked capacity limits, and the 15-second soft-delete restore.

## Scope

- `apps/api/src/repositories/strategy.repository.ts` (new).
- `apps/api/test/strategy-backtest/strategy-repository.test.ts` (new).
- `CHANGELOG.md`, this report, the task file, and the two tracking tables.

No service, route, or worker calls the repository yet. Tasks 26, 28, and 30 consume it.

## Changes

- `createWithLimitLock` takes `pg_advisory_xact_lock(hashtext(userId))`, counts active rows, rejects at 200 with `LIBRARY_LIMIT_REACHED`, then inserts the `strategies` row and the `1.0.0` `strategy_versions` row in one transaction.
- `updateVersionWithOptimisticLock` locks the strategy row, checks `expectedRevision` when it is supplied, increments `revision`, bumps the patch version, appends one `strategy_versions` row, and leaves older rows untouched.
- `renameWithOptimisticLock` locks the strategy row, checks `expectedRevision`, updates `name` and `revision`, keeps `current_version`, and inserts no version row.
- `duplicateWithLimitLock` takes the account lock and the capacity check, chooses the first free `(copy)` / `(copy) N` suffix without regard to case, and starts the copy at `1.0.0` with the source version content.
- `softDelete` sets `deleted_at` and clears `is_signal_source` without changing `updated_at`, so Undo returns the item to its old list position (SL-19).
- `restoreWithinWindow` takes the account lock, rejects after 15,000 ms with `RESTORE_WINDOW_EXPIRED`, checks capacity, clears `deleted_at`, and relies on the partial unique index for the name rule. A name that another item took after the delete becomes `STRATEGY_NAME_TAKEN`.
- `setSignalSource` takes the account lock, clears the previous active signal source, and sets the target in one transaction.
- `listByUser` reads active rows only, joins the current version, filters by `kind`, matches `q` against the name and the tag values without regard to case, and sorts by `updated_at DESC`.
- PostgreSQL `23505` on `uq_strategies_user_name_active` maps to `STRATEGY_NAME_TAKEN`; every final `UPDATE` now includes `user_id` in its `WHERE` clause as well as the row lock.
- `purgeExpiredDeleted` hard-deletes rows with `deleted_at < cutoff` and returns the number of removed rows.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts` exited 1 with `Cannot find module '../../src/repositories/strategy.repository'`.

That run proves only that the import was absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to the product file, ran the scoped test file, and restored the file. Each mutation made at least one test fail.

| Mutation | Failing test |
| --- | --- |
| Remove the capacity check in `createWithLimitLock`. | `keeps 200 active items when eight creates race at 199` |
| Ignore `expectedRevision` in `updateVersionWithOptimisticLock`. | `keeps one of two concurrent edits and returns STRATEGY_CONFLICT for the other` |
| Stop bumping the patch version. | `increments the patch version on save and keeps it on rename` |
| Stop inserting the new `strategy_versions` row on update. | `increments the patch version on save and keeps it on rename` |
| Make rename bump the version. | `increments the patch version on save and keeps it on rename` |
| Change the restore window check from `>` to `>=`. | `restores inside the 15-second window and refuses after it` |
| Remove the restore window check. | `restores inside the 15-second window and refuses after it` |
| Remove the capacity check in `restoreWithinWindow`. | `refuses a restore that would exceed the capacity limit` |
| Remove the capacity check in `duplicateWithLimitLock`. | `refuses a duplicate when the library is full` |
| Remove the `expectedRevision` check in `renameWithOptimisticLock`. | `rejects a rename with a stale revision or a name in use and keeps the row unchanged` |
| Stop clearing the previous signal source. | `clears the previous signal source when another item takes the place` |
| Keep `is_signal_source = true` on soft delete. | `clears the previous signal source when another item takes the place` |
| Drop `user_id` from the record select. | `returns null and STRATEGY_NOT_FOUND for another user item` |
| Ignore the `kind` filter in `listByUser`. | `filters by kind and search text and sorts newest first` |
| Include soft-deleted rows in `listByUser`. | `filters by kind and search text and sorts newest first` |
| Fix the duplicate copy suffix. | `uses the first free copy suffix and starts the copy at version 1.0.0` |
| Remove the purge cutoff. | `hard-deletes only items deleted before the cutoff` |
| Stop mapping PostgreSQL `23505` to `STRATEGY_NAME_TAKEN`. | `rejects a name that another active item already uses` |
| Remove `lockUser` from `createWithLimitLock`. | `waits for the account lock before create, duplicate, restore, and signal-source writes` |
| Remove `lockUser` from `duplicateWithLimitLock`. | `waits for the account lock before create, duplicate, restore, and signal-source writes` |
| Remove `lockUser` from `restoreWithinWindow`. | `waits for the account lock before create, duplicate, restore, and signal-source writes` |
| Remove `lockUser` from `setSignalSource`. | `waits for the account lock before create, duplicate, restore, and signal-source writes` |
| Change `updated_at` on soft delete. | `keeps an item in place after restore and moves an edited item to the top` |
| Change `updated_at` on restore. | `keeps an item in place after restore and moves an edited item to the top` |
| Set `updated_at` back to its old value on update. | `keeps an item in place after restore and moves an edited item to the top` |
| Stop escaping LIKE wildcards in `q`. | `matches the percent and underscore search characters literally` |
| Count soft-deleted rows in the capacity check. | `frees a capacity slot when an item is soft-deleted` |
| Include soft-deleted names in the copy-name search. | `reuses a copy name released by a soft delete` |

Two mutants survived and are recorded under "What the checks do not prove": removing the active-row filter from `lockActiveRow`, and removing the `user_id` filter from `lockDeletedRow` while the final `UPDATE` keeps its own `user_id` filter. In the second case the `UPDATE` matches zero rows and the later record select throws `STRATEGY_NOT_FOUND`. The tests check the outcome, not each redundant guard.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts` | Exit 0. 20 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint apps/api/src/repositories/strategy.repository.ts apps/api/test/strategy-backtest/strategy-repository.test.ts` | Exit 0. |
| `pnpm exec prettier --check` on both files | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm check:exports` | Exit 1 with only the pre-existing unused `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts:129`. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reported findings. All are closed.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | The test header pointed to a report file that did not exist. | This report now holds the mutation evidence. |
| 2 | The capacity test did not prove that the repository takes the advisory lock; removing `lockUser` still passed. | Added a condition-polled `pg_locks` test that holds the account lock on a second connection and waits until the repository call is blocked. It covers create, duplicate, restore, and signal source; removing `lockUser` from any of the four now fails the test. |
| 3 | No test duplicated an item at the 200-item limit. | Added `refuses a duplicate when the library is full`; removing the duplicate capacity check fails it. |
| 4 | Rename conflict and name-taken branches were untested. | Added `rejects a rename with a stale revision or a name in use and keeps the row unchanged`. |
| 5 | `listByUser` was not tested with a soft-deleted row. | The list test now soft-deletes one item and checks the items and `totalCount`. |
| 6 | Edits, rename, duplicate, and signal source on a soft-deleted item were untested. | Added `treats a soft-deleted item as missing for edits, rename, duplicate, and signal source`, including restore of an active item. |
| 7 | Restore by another user on a deleted item was untested. | The ownership test now soft-deletes the owner item and checks `STRATEGY_NOT_FOUND` for the other user. |
| 8 | SL-19 list position after Undo and SL-04 order after an edit were untested. | Added `keeps an item in place after restore and moves an edited item to the top`; changing `updated_at` on delete, restore, or update fails it. |
| 9 | Rejected writes only checked the error code. | The name, rename, restore-capacity, and window tests now check the revision, version rows, name, or active count after the rejection. |
| 10 | `softDelete` clearing `is_signal_source` was not observed. | The signal test reads the deleted row through SQL and checks the flag is false. |
| 11 | Three final `UPDATE` statements used only `id` in `WHERE`. | Added `user_id` to the update, rename, and restore `WHERE` clauses, matching the STOP rule. |
| 12 | LIKE escaping was not tested. | Added `matches the percent and underscore search characters literally`; removing the escaping fails it. |
| 13 | A lock comment claimed every account write takes the advisory lock. | The comment now says the lock serializes the capacity check and the signal-source swap, and edits/deletes use the row lock. |
| 14 | The test header did not name the source of the copy suffix. | Added SL-07 in `docs/UCs/strategy-engine.md` and `uniqueName` in `docs/design/prototype/screens/Library.dc.html`. |
| 15 | No test proved that soft-deleted rows free a capacity slot or a copy name. | Added `frees a capacity slot when an item is soft-deleted` and `reuses a copy name released by a soft delete`. Counting deleted rows now fails both tests. |
| 16 | The restored item's `isSignalSource = false` expectation differs from the prototype, which keeps the selected signal source across Undo. | Kept. Task 25 line 35 requires `softDelete` to set `is_signal_source = false`, and the plan governs the prototype. The test header cites the task file. |
| 17 | The mutation table said "Keep `updated_at` on update", but leaving the column out only triggers Drizzle `$onUpdate`, which still moves the row. | Reworded the row to "Set `updated_at` back to its old value on update", which is the mutation that was run and failed. |
| 18 | The advisory-lock test's `expect.poll` timeout equalled Vitest's default test timeout, so cleanup could be skipped. | The poll now times out at 2,000 ms, the unlock runs in `finally`, and an early operation failure is caught so it cannot become unhandled. |
| 19 | The survivor explanation claimed the final restore `UPDATE` rejects the other user's call. | Corrected: the scoped `UPDATE` matches zero rows and the later record select returns `STRATEGY_NOT_FOUND`. |
| 20 | One `STRATEGY_NOT_FOUND` message cannot express SE-50's "no longer in your library" copy. | Kept. Task 25 defines one repository code; Task 28 maps repository codes to HTTP and Web copy, where SE-50 is expressed. |
| 21 | The signal-source test name did not mention the delete and restore checks. | Renamed to `keeps one active signal source and clears it on delete and restore`. |
| 22 | The verification table omitted `pnpm check:docs` although the change adds Markdown under `docs/`. | Added the row with its 28 pre-existing findings. |

## What the checks do not prove

- The eight-way create race cannot itself show the advisory lock on this machine: the test transactions serialize before they count. A separate `pg_locks` test holds the lock on another connection and observes the repository waiting, so the lock is checked directly.
- Removing the active-row filter from `lockActiveRow` still returns `STRATEGY_NOT_FOUND`, because the later record select filters the deleted row and rolls the transaction back. Removing the `user_id` filter from `lockDeletedRow` while the final `UPDATE` keeps its own filter also still returns `STRATEGY_NOT_FOUND`. The tests check the outcome, not each redundant guard.
- No service, route, or worker calls the repository yet. These checks do not prove Task 28 or Task 30 wiring.
- The restore window uses the injected clock. These tests do not prove behavior with a real clock, clock drift, or a database clock.
- The tests run against a local PostgreSQL instance. They do not prove behavior under connection-pool exhaustion or a remote database.
- `pnpm check:exports` still fails on the pre-existing `formatRunTitle` finding, so its result does not prove the full export check for this task.
