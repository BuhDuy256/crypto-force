# Task 25: Strategy Library repository

Read this file to implement the Drizzle repository for versioned Strategy Library persistence with optimistic locking, advisory-locked capacity limits, and 15-second soft-delete restore.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/21-database.md` (section `Thiết kế schema Strategy Library và Backtest (Phase 4)`).
- `docs/architecture/30-decisions.md` (`ADR-016`).
- `apps/api/src/database/schema/strategy.ts`.
- `apps/api/src/database/client.ts`.
- `apps/api/src/repositories/session.repository.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/repositories/strategy.repository.ts`.
- Create: `apps/api/test/strategy-backtest/strategy-repository.test.ts`.

**Interfaces:**

- Export `STRATEGY_LIBRARY_LIMIT = 200` and `STRATEGY_UNDO_WINDOW_MS = 15_000`.
- Export `StrategyRepositoryError` with `code: 'STRATEGY_NOT_FOUND' | 'STRATEGY_NAME_TAKEN' | 'STRATEGY_CONFLICT' | 'LIBRARY_LIMIT_REACHED' | 'RESTORE_WINDOW_EXPIRED'`.
- Export `createStrategyRepository(db: Database, options?: { now?: () => Date })` returning `StrategyRepository`:
  - `listByUser(userId: string, filters?: { kind?: 'all' | 'strategy' | 'composite'; q?: string }): Promise<{ items: StrategyRecord[]; totalCount: number }>` (active rows only, sorted `updated_at DESC`).
  - `findByIdForUser(userId: string, id: string): Promise<StrategyRecord | null>` (returns `null` if missing, soft-deleted, or owned by another user).
  - `createWithLimitLock(userId: string, input: CreateStrategyRowInput): Promise<StrategyRecord>` (takes `pg_advisory_xact_lock(hashtext($1))`, counts active rows, throws `LIBRARY_LIMIT_REACHED` at 200, inserts `strategies` and version `'1.0.0'` in `strategy_versions`).
  - `updateVersionWithOptimisticLock(userId: string, id: string, input: UpdateStrategyRowInput): Promise<StrategyRecord>` (verifies `revision === expectedRevision` when supplied, increments `revision` and patch version, inserts new append-only `strategy_versions` row).
  - `renameWithOptimisticLock(userId: string, id: string, name: string, expectedRevision?: number): Promise<StrategyRecord>` (updates `name` and `revision`, keeps `current_version` unchanged, inserts zero rows in `strategy_versions`).
  - `duplicateWithLimitLock(userId: string, id: string): Promise<StrategyRecord>` (applies advisory lock and 200 cap, chooses first free copy suffix, starts at `'1.0.0'`).
  - `softDelete(userId: string, id: string): Promise<{ deletedId: string; undoExpiresAt: string }>` (sets `deleted_at = now` and `is_signal_source = false`).
  - `restoreWithinWindow(userId: string, id: string): Promise<StrategyRecord>` (throws `RESTORE_WINDOW_EXPIRED` when `now - deleted_at > 15_000`, checks cap under advisory lock, checks name uniqueness, clears `deleted_at`).
  - `setSignalSource(userId: string, id: string): Promise<StrategyRecord>` (clears previous active signal source for `userId` and sets target inside one transaction).
  - `purgeExpiredDeleted(cutoff: Date): Promise<number>` (hard-deletes rows with `deleted_at < cutoff`).

**STOP when:**

- PostgreSQL test database is unavailable.
- Any query omits `user_id` scoping on user-owned records.
- The same step fails twice.

**Forbidden:**

- Put HTTP routing, Express types, or URL fetching inside the repository.
- Update or delete existing `strategy_versions` rows during edits.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Write failing repository integration tests**

Create `apps/api/test/strategy-backtest/strategy-repository.test.ts` testing:
1. Create, edit, and rename: edit increments patch version (`1.0.0` to `1.0.1`) and appends a `strategy_versions` row. Rename keeps `1.0.1` unchanged.
2. Optimistic locking: two concurrent edits with the same `expectedRevision` produce one success and one `STRATEGY_CONFLICT`.
3. Library cap under concurrency: with 199 active items, two concurrent creates yield one success (total 200) and one `LIBRARY_LIMIT_REACHED`.
4. Soft delete and restore: restore succeeds inside 15 s using an injected clock and throws `RESTORE_WINDOW_EXPIRED` after 15 s.
5. Signal source uniqueness: setting item B clears `isSignalSource` on item A atomically.
6. Ownership isolation: User B receives `null` or `STRATEGY_NOT_FOUND` for User A's item ID.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts`.
Expected: FAIL with exit 1 on missing repository module.

- [ ] **Step 2: Implement `StrategyRepository`**

Create `apps/api/src/repositories/strategy.repository.ts` using Drizzle transactions, `sql` advisory locks, and PostgreSQL error code `23505` mapping to `STRATEGY_NAME_TAKEN`.

- [ ] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/repositories/strategy.repository.ts apps/api/test/strategy-backtest/strategy-repository.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
