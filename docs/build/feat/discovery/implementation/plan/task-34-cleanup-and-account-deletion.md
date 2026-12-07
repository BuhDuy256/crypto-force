# Task 34: Cleanup and Account Deletion

Read this file to learn the steps of Task 34, which expires Search data, preserves shared snapshots, and quarantines permits when an account is deleted.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `plan/phase-5-wave-2-design.md` (the headings `Terminal function` and `Wave 2 decisions`)
- `docs/architecture/21-database.md` (the heading `Dọn dữ liệu Discovery hết hạn`)
- `docs/architecture/23-security.md` (the heading `Search security (thiết kế Discovery Phase 4)`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `apps/api/src/database/schema/search.ts`, `apps/api/src/database/schema/search-coordination.ts`
- `apps/api/src/repositories/search-write.repository.ts`, `apps/api/src/repositories/search-read.repository.ts`
- `apps/worker/src/repositories/worker-search-permit.repository.ts`, `apps/worker/src/index.ts`
- `apps/api/test/search/support/search-harness.ts`, `apps/worker/test/support/search-database.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: one custom Drizzle migration named `search_cleanup_and_account_fence` and its generated journal entry in `apps/api/drizzle/`
- Create: `apps/worker/src/repositories/worker-search-cleanup.repository.ts`, `apps/worker/src/search/search-cleanup.ts`
- Change: `apps/worker/src/index.ts` (cleanup lifecycle)
- Test: `apps/api/test/search/search-cleanup-race.test.ts`, `apps/worker/test/search/search-account-deletion.test.ts`

**Interfaces and decisions:**

```ts
// SQL migration, names fixed; do not alter an applied migration
// search_cleanup_expired(p_limit integer, p_protected_digest text DEFAULT NULL) RETURNS integer LANGUAGE plpgsql
// search_fence_deleted_user() RETURNS trigger LANGUAGE plpgsql
export function createWorkerSearchCleanupRepository(pool: Pool, protectedDigest: string): { sweep(limit: number): Promise<number> };
export function createSearchCleanup(options: { repository: { sweep(limit: number): Promise<number> }; logger: Logger }): { start(): void; stop(): Promise<void>; sweep(): Promise<number> };
```

- Use a database `BEFORE DELETE ON "user" FOR EACH ROW` trigger for account fencing. This technical decision puts fencing and quarantine in the same transaction as every account deletion, including direct Auth adapter deletes. Do not enable a new Auth endpoint. The trigger returns `OLD` and creates no terminal notification.
- In the trigger, the deleting statement already holds the exclusive user lock. Lock capacity, schedule, sessions ordered by ID, snapshots, candidates, attempts, then permits. Increment each session's epoch and command revision, cancel dispatch, and detach permit links before cascade. For every held permit, set quarantined, quarantined_at, and clear owner_account_digest, session_id, candidate_id, attempt_no. Clear the same links on released permits without changing release proof. Keep attempt_token, process_incarnation, and host_id for stop proof. Existing quarantined permits stay quarantined. Delete Search sessions explicitly before cascade deletes snapshots, so the non-deferrable snapshot FK cannot block account deletion. Delete operations and schedule through the account cascade. Delete reset/verification data only through existing Auth behavior. this task does not redefine it.
- Cleanup batch size is 100, interval 3,600,000 ms, run once at worker startup. These agent decisions leave margin inside the approved 24-hour deletion bound. A sweep repeats batches until fewer than 100 sessions are deleted. Do not overlap sweeps. A failure logs a safe code and retries at the next interval. record oldest expired age in the log for overdue detection.
- `search_cleanup_expired` locks each affected user `FOR KEY SHARE` before its sessions. Skip a user being deleted. Use `search_finish_session` to fail overdue Paused sessions before selecting terminal expired sessions. Those new Failed sessions get a fresh 30-day retention and are not deleted immediately.
- Under the session lock, set its operation rows to `expired` before deleting the session. Keep operation key digest, request digest, resource ID, and owner until account deletion. Detach and quarantine any held permits before deleting ledger rows. Never free capacity based only on expiry.
- After deleting the session, lock its snapshot and delete it only with `NOT EXISTS` of every session reference. A just-committed retained Retry protects the snapshot by FK. Use the lock order session before snapshot. Delete unreferenced artifacts only after all snapshot deletes. never delete the currently registered artifact. The repository calls the SQL function with its protected digest. Test with a non-current unreferenced digest. With a null protected digest, skip artifact GC. A database error never revives a tombstone.
- A process that is still alive retains quarantined capacity. Only `releasePermit` with thread proof or `releasePermitsOfDeadProcesses` can release it. The detached token must still allow release by its original process. Worker completion after deletion returns fenced or unavailable and inserts no ledger row.
- Reads, Retry, Save, audit, notifications, and download deny access at expiry before a sweep. Cleanup does not delete Library copies. Bootstrap starts cleanup after artifact registration, and stops it before closing the worker pool.

**STOP when:** A migration would need to weaken a ledger or artifact FK.

**Forbidden:** Treat quarantine as free capacity. Delete operation tombstones before account deletion. Import Worker source in API tests.

- [x] **Step 1: Write the failing tests**

Create the API test with a Testware header and this code. It calls the migration's public SQL function, not Worker source.

```ts
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';
let h: SearchHttpHarness;
beforeAll(async () => { h = await createSearchHttpHarness(); });
afterAll(async () => { await h.close(); await h.pool.end(); });
it('keeps a snapshot when Retry commits before cleanup', async () => {
  const a = await h.account(); const source = await h.start(a.cookie); await h.seedAccepted(source.id); await h.fail(source.id);
  const detail = await (await h.request(`/sessions/${source.id}`, { cookie: a.cookie })).json();
  const retry = await h.request(`/sessions/${source.id}/retry`, { cookie: a.cookie, method: 'POST', headers: { 'Idempotency-Key': randomUUID() }, body: { expectedCommandRevision: detail.session.commandRevision, inputMode: 'retained_snapshot' } });
  expect(retry.status).toBe(201); const next = (await retry.json()).session;
  await h.pool.query("UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days', expires_at=statement_timestamp()-interval '1 day' WHERE id=$1", [source.id]);
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect((await h.pool.query('SELECT id FROM search_sessions WHERE id=$1', [source.id])).rowCount).toBe(0);
  expect((await h.pool.query('SELECT id FROM search_snapshots WHERE id=$1', [next.input.snapshotId])).rowCount).toBe(1);
  expect((await h.request(`/sessions/${next.id}`, { cookie: a.cookie })).status).toBe(200);
});
it('denies expired data before cleanup and retains an operation tombstone', async () => {
  const a = await h.account(); const s = await h.start(a.cookie); const c = await h.seedAccepted(s.id); await h.fail(s.id);
  await h.pool.query("UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days', expires_at=statement_timestamp()-interval '1 day' WHERE id=$1", [s.id]);
  for (const suffix of ['', '/candles', `/candidates/${c.candidateId}?atEventRevision=1`]) {
    expect((await h.request(`/sessions/${s.id}${suffix}`, { cookie: a.cookie })).status).toBe(404);
  }
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect((await h.pool.query('SELECT state,session_id,resource_id FROM search_operations WHERE user_id=$1', [a.userId])).rows).toEqual([expect.objectContaining({ state: 'expired', session_id: null, resource_id: s.id })]);
});
it('serializes Retry against a cleanup lock without deleting the shared snapshot', async () => {
  const a = await h.account(); const s = await h.start(a.cookie); await h.seedAccepted(s.id); await h.fail(s.id);
  const detail = await (await h.request(`/sessions/${s.id}`, { cookie: a.cookie })).json();
  const conn = await h.pool.connect(); await conn.query('BEGIN');
  await conn.query('SELECT id FROM search_sessions WHERE id=$1 FOR UPDATE', [s.id]);
  const pending = h.request(`/sessions/${s.id}/retry`, { cookie: a.cookie, method: 'POST', headers: { 'Idempotency-Key': randomUUID() }, body: { expectedCommandRevision: detail.session.commandRevision, inputMode: 'retained_snapshot' } });
  await conn.query("UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days', expires_at=statement_timestamp()-interval '1 day' WHERE id=$1", [s.id]);
  await conn.query('COMMIT'); conn.release();
  expect((await pending).status).toBe(404);
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect((await h.pool.query('SELECT id FROM search_snapshots WHERE id=$1', [s.input.snapshotId])).rowCount).toBe(0);
});
```

Create the worker test with a Testware header and this code:

```ts
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';
let pool: pg.Pool;
beforeAll(async () => { pool = await createSearchTestDatabase(); }, 60000);
afterAll(async () => { await pool.end(); });
it('quarantines deleted-account permits until process death proof', async () => {
  const s = await insertSearchSession(pool); const repo = createWorkerSearchRepository(pool); const permits = createWorkerSearchPermitRepository(pool);
  const incarnation = randomUUID();
  await pool.query('INSERT INTO search_worker_processes(process_incarnation,host_id,heartbeat_at) VALUES($1,$2,statement_timestamp())', [incarnation, 'test-host']);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: incarnation });
  if (lease.kind !== 'acquired') throw new Error('The lease was not acquired.');
  const a = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence: 1, identity: 'rsi-14', definition: { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null } } });
  if (a.kind !== 'admitted') throw new Error('The candidate was not admitted.');
  expect((await permits.acquirePermit({ attemptToken: a.attemptToken, processIncarnation: incarnation, hostId: 'test-host' })).kind).toBe('granted');
  await pool.query('DELETE FROM "user" WHERE id=$1', [s.userId]);
  expect((await pool.query('SELECT id FROM search_sessions WHERE user_id=$1', [s.userId])).rowCount).toBe(0);
  expect((await pool.query('SELECT id FROM search_snapshots WHERE user_id=$1', [s.userId])).rowCount).toBe(0);
  expect((await pool.query('SELECT * FROM search_operations WHERE user_id=$1', [s.userId])).rowCount).toBe(0);
  const permit = async () => (await pool.query('SELECT * FROM search_permits WHERE attempt_token=$1', [a.attemptToken])).rows[0];
  expect(await permit()).toMatchObject({ state: 'quarantined', owner_account_digest: null, session_id: null, candidate_id: null, attempt_no: null, release_proof: null });
  expect(await repo.recordCompletion({ attemptToken: a.attemptToken, coordinatorEpoch: lease.coordinatorEpoch, outcome: { kind: 'failure', failure: 'transient', code: 'THREAD_CRASHED', message: 'The thread stopped.' } })).toBe('fenced');
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(0);
  await pool.query("UPDATE search_worker_processes SET started_at=statement_timestamp()-interval '40 seconds',heartbeat_at=statement_timestamp()-interval '31 seconds' WHERE process_incarnation=$1", [incarnation]);
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(1);
  expect(await permit()).toMatchObject({ state: 'released', release_proof: 'process_dead' });
});
```

- [x] **Step 2: Record the red result**

Run `pnpm --filter @crypto-force/api test -- test/search/search-cleanup-race.test.ts` and `pnpm --filter @crypto-force/worker test -- test/search/search-account-deletion.test.ts` separately.
Expected: failure on the absent cleanup function and missing quarantine behavior.

- [x] **Step 3: Implement the migration and cleanup**

Run `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name=search_cleanup_and_account_fence`.
Use the newly generated filename and metadata. do not assume a migration number. Implement the function and trigger rules.
The API test database and Worker test database rebuild from migrations. run each test file separately.

- [x] **Step 4: Check the boundary**

Run both Step 2 tests, API and Worker typecheck, and ESLint/Prettier on the changed files. Expected: exit code 0.
Delete the snapshot `NOT EXISTS` check and then delete permit quarantine, one mutation at a time. Run the relevant test, record the failure, and restore. Run both tests again. Expected: exit code 0.
Add an artifact-retention test with one referenced artifact and one unreferenced non-current artifact. After sweep, assert the former exists and the latter does not.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Write the report file and stop**

Use `reports/task-34-cleanup-and-account-deletion.md`.
