// Tests atomic account fencing, quarantine, capacity, and detached release with PostgreSQL.
// Uses the disposable Worker Search database. Timestamp updates provide process death proof.
// No Auth endpoint, network provider, thread, or real-time wait participates.
// Fault evidence: removing quarantine must fail the permit state assertion.
// Expected results: Discovery Task 34 and the Wave 2 lock order.
// Run: pnpm --filter @crypto-force/worker test -- test/search/search-account-deletion.test.ts
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60000);
beforeEach(async () => {
  await pool.query(
    "UPDATE search_permits SET state='released',released_at=statement_timestamp(),release_proof='thread_idle' WHERE state <> 'released'",
  );
  await pool.query('DELETE FROM search_account_schedule');
  await pool.query('UPDATE search_capacity SET limit_count=8');
});
afterAll(async () => {
  await pool.end();
});

async function admitted() {
  const s = await insertSearchSession(pool);
  const repo = createWorkerSearchRepository(pool);
  const permits = createWorkerSearchPermitRepository(pool);
  const incarnation = randomUUID();

  await pool.query(
    'INSERT INTO search_worker_processes(process_incarnation,host_id) VALUES($1,$2)',
    [incarnation, 'test-host'],
  );
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: incarnation });

  if (lease.kind !== 'acquired') throw new Error('The lease was not acquired.');
  const a = await repo.admitCandidate({
    sessionId: s.sessionId,
    coordinatorEpoch: lease.coordinatorEpoch,
    candidate: {
      sequence: 1,
      identity: 'rsi-14',
      definition: {
        kind: 'rsi',
        period: 14,
        oversold: 30,
        overbought: 70,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    },
  });

  if (a.kind !== 'admitted') throw new Error('The candidate was not admitted.');

  return { ...s, ...a, repo, permits, incarnation, epoch: lease.coordinatorEpoch };
}

async function held() {
  const a = await admitted();

  expect(
    (
      await a.permits.acquirePermit({
        attemptToken: a.attemptToken,
        processIncarnation: a.incarnation,
        hostId: 'test-host',
      })
    ).kind,
  ).toBe('granted');

  return a;
}

it('quarantines deleted-account permits until process death proof and fences completion', async () => {
  const a = await held();

  await pool.query(
    "INSERT INTO search_operations(user_id,operation_key_digest,request_digest,operation_kind,resource_id,session_id,state) VALUES($1,'key','request','start',$2,$2,'live')",
    [a.userId, a.sessionId],
  );
  await pool.query('DELETE FROM "user" WHERE id=$1', [a.userId]);

  for (const table of [
    'search_sessions',
    'search_snapshots',
    'search_operations',
    'search_account_schedule',
  ]) {
    expect((await pool.query(`SELECT * FROM ${table} WHERE user_id=$1`, [a.userId])).rowCount).toBe(
      0,
    );
  }
  expect(
    (
      await pool.query(
        'SELECT *, quarantined_at IS NOT NULL AS has_quarantine_time FROM search_permits WHERE attempt_token=$1',
        [a.attemptToken],
      )
    ).rows,
  ).toEqual([
    expect.objectContaining({
      state: 'quarantined',
      has_quarantine_time: true,
      owner_account_digest: null,
      session_id: null,
      candidate_id: null,
      attempt_no: null,
      attempt_token: a.attemptToken,
      process_incarnation: a.incarnation,
      host_id: 'test-host',
      release_proof: null,
    }),
  ]);
  expect(
    await a.repo.recordCompletion({
      attemptToken: a.attemptToken,
      coordinatorEpoch: a.epoch,
      outcome: {
        kind: 'failure',
        failure: 'transient',
        code: 'THREAD_CRASHED',
        message: 'The thread stopped.',
      },
    }),
  ).toBe('fenced');
  expect(
    (await pool.query('SELECT * FROM search_attempts WHERE attempt_token=$1', [a.attemptToken]))
      .rowCount,
  ).toBe(0);
  expect(
    (await pool.query('SELECT * FROM search_notifications WHERE user_id=$1', [a.userId])).rowCount,
  ).toBe(0);
  expect(await a.permits.releasePermitsOfDeadProcesses()).toBe(0);
  await pool.query(
    "UPDATE search_worker_processes SET started_at=statement_timestamp()-interval '40 seconds',heartbeat_at=statement_timestamp()-interval '31 seconds' WHERE process_incarnation=$1",
    [a.incarnation],
  );
  expect(await a.permits.releasePermitsOfDeadProcesses()).toBe(1);
  expect(
    (
      await pool.query('SELECT state,release_proof FROM search_permits WHERE attempt_token=$1', [
        a.attemptToken,
      ])
    ).rows,
  ).toEqual([{ state: 'released', release_proof: 'process_dead' }]);
});

it('counts live quarantine as capacity and releases the detached token only for its original process', async () => {
  const a = await held();
  const b = await admitted();

  await pool.query('UPDATE search_capacity SET limit_count=1');

  try {
    await pool.query('DELETE FROM "user" WHERE id=$1', [a.userId]);
    expect(await a.permits.releasePermitsOfDeadProcesses()).toBe(0);
    expect(
      (
        await b.permits.acquirePermit({
          attemptToken: b.attemptToken,
          processIncarnation: b.incarnation,
          hostId: 'test-host',
        })
      ).kind,
    ).toBe('wait');
    expect(
      await a.permits.releasePermit({
        attemptToken: a.attemptToken,
        processIncarnation: b.incarnation,
        proof: 'thread_idle',
      }),
    ).toBe('not_found');
    expect(
      await a.permits.releasePermit({
        attemptToken: a.attemptToken,
        processIncarnation: a.incarnation,
        proof: 'thread_terminated',
      }),
    ).toBe('released');
    expect(
      (
        await b.permits.acquirePermit({
          attemptToken: b.attemptToken,
          processIncarnation: b.incarnation,
          hostId: 'test-host',
        })
      ).kind,
    ).toBe('granted');
    expect(
      await b.permits.releasePermit({
        attemptToken: b.attemptToken,
        processIncarnation: b.incarnation,
        proof: 'thread_idle',
      }),
    ).toBe('released');
  } finally {
    await pool.query('UPDATE search_capacity SET limit_count=8');
  }
});

it('detaches released permits without changing their release proof', async () => {
  const a = await held();

  await a.permits.releasePermit({
    attemptToken: a.attemptToken,
    processIncarnation: a.incarnation,
    proof: 'thread_idle',
  });
  const before = (
    await pool.query<{ released_at: Date }>(
      'SELECT released_at FROM search_permits WHERE attempt_token=$1',
      [a.attemptToken],
    )
  ).rows;

  await pool.query('DELETE FROM "user" WHERE id=$1', [a.userId]);
  expect(
    (
      await pool.query(
        'SELECT state,release_proof,session_id,candidate_id,attempt_no,owner_account_digest FROM search_permits WHERE attempt_token=$1',
        [a.attemptToken],
      )
    ).rows,
  ).toEqual([
    {
      state: 'released',
      release_proof: 'thread_idle',
      session_id: null,
      candidate_id: null,
      attempt_no: null,
      owner_account_digest: null,
    },
  ]);
  expect(
    (
      await pool.query<{ released_at: Date }>(
        'SELECT released_at FROM search_permits WHERE attempt_token=$1',
        [a.attemptToken],
      )
    ).rows,
  ).toEqual(before);
});

it('quarantines held permits before expired ledger cleanup', async () => {
  const a = await held();

  await pool.query("SELECT search_finish_session($1,'failed','[]','INPUT_LOAD_FAILED')", [
    a.sessionId,
  ]);
  await pool.query(
    "UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days',expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [a.sessionId],
  );
  await pool.query('SELECT search_cleanup_expired(100)');
  expect(
    (
      await pool.query(
        'SELECT state,session_id,candidate_id,attempt_no,owner_account_digest FROM search_permits WHERE attempt_token=$1',
        [a.attemptToken],
      )
    ).rows,
  ).toEqual([
    {
      state: 'quarantined',
      session_id: null,
      candidate_id: null,
      attempt_no: null,
      owner_account_digest: null,
    },
  ]);
  expect(
    await a.permits.releasePermit({
      attemptToken: a.attemptToken,
      processIncarnation: a.incarnation,
      proof: 'thread_idle',
    }),
  ).toBe('released');
});
