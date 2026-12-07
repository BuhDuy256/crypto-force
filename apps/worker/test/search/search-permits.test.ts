// Tests permit ownership, capacity, fairness, and death proof with PostgreSQL.
// Tests change database timestamps instead of waiting for real time.
// Fault evidence: removing fairness grants a permit when the test requires a wait.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-permits.test.ts
// Expected results: Discovery Task 22 and the Wave 2 design.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import {
  createSearchTestDatabase,
  insertSearchSession,
  insertSearchUser,
} from '../support/search-database';

let pool: pg.Pool;
let permits: ReturnType<typeof createWorkerSearchPermitRepository>;
const host = 'host-a';
let processIncarnation: string;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  permits = createWorkerSearchPermitRepository(pool);
}, 60_000);
beforeEach(async () => {
  processIncarnation = randomUUID();
  await pool.query(
    'INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, $2)',
    [processIncarnation, host],
  );
  await pool.query(
    "UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'thread_idle' WHERE state <> 'released'",
  );
  await pool.query('UPDATE search_capacity SET limit_count = 8');
  await pool.query('DELETE FROM search_account_schedule');
});
afterAll(async () => {
  await pool.end();
});

async function attempts(count: number, userId?: string) {
  const repo = createWorkerSearchRepository(pool);
  const s = await insertSearchSession(pool, userId ? { userId } : {});
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const tokens: string[] = [];

  for (let sequence = 1; sequence <= count; sequence += 1) {
    const admitted = await repo.admitCandidate({
      sessionId: s.sessionId,
      coordinatorEpoch: lease.coordinatorEpoch,
      candidate: {
        sequence,
        identity: `id-${sequence}`,
        definition: {
          kind: 'rsi',
          period: sequence + 1,
          oversold: 30,
          overbought: 70,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      },
    });

    if (admitted.kind !== 'admitted') throw new Error(admitted.kind);
    tokens.push(admitted.attemptToken);
  }

  return { ...s, tokens };
}

function tokenAt(tokens: string[], index: number): string {
  const token = tokens[index];

  if (!token) throw new Error('The test attempt is missing.');

  return token;
}

const acquire = (attemptToken: string) =>
  permits.acquirePermit({ attemptToken, processIncarnation, hostId: host });

it('grants one permit for each attempt and repeats it for the same token', async () => {
  const { tokens } = await attempts(1);
  const first = await acquire(tokenAt(tokens, 0));

  expect(first.kind).toBe('granted');
  await expect(acquire(tokenAt(tokens, 0))).resolves.toEqual(first);
});
it('waits at the account limit of two permits and shows waiting for capacity', async () => {
  const s = await attempts(3);

  expect((await acquire(tokenAt(s.tokens, 0))).kind).toBe('granted');
  expect((await acquire(tokenAt(s.tokens, 1))).kind).toBe('granted');
  expect(await acquire(tokenAt(s.tokens, 2))).toEqual({ kind: 'wait' });
  expect(
    (
      await pool.query<{ activity: string }>('SELECT activity FROM search_sessions WHERE id = $1', [
        s.sessionId,
      ])
    ).rows[0]?.activity,
  ).toBe('waiting_for_capacity');
});
it('waits at the system capacity', async () => {
  await pool.query('UPDATE search_capacity SET limit_count = 1');
  expect((await acquire(tokenAt((await attempts(1)).tokens, 0))).kind).toBe('granted');
  expect(await acquire(tokenAt((await attempts(1)).tokens, 0))).toEqual({ kind: 'wait' });
});
it('selects a waiting account with an older grant first', async () => {
  const a = await attempts(2);
  const b = await insertSearchUser(pool);

  expect((await acquire(tokenAt(a.tokens, 0))).kind).toBe('granted');
  await pool.query(
    'INSERT INTO search_account_schedule (user_id, ready_since, last_granted_at) VALUES ($1, statement_timestamp(), NULL)',
    [b],
  );
  expect(await acquire(tokenAt(a.tokens, 1))).toEqual({ kind: 'wait' });
  await pool.query(
    "UPDATE search_account_schedule SET ready_since = statement_timestamp() - interval '6 seconds' WHERE user_id = $1",
    [b],
  );
  expect((await acquire(tokenAt(a.tokens, 1))).kind).toBe('granted');
});
it('does not let a waiting account at its own limit block another account', async () => {
  const a = await attempts(1);
  const b = await attempts(3);

  expect((await acquire(tokenAt(b.tokens, 0))).kind).toBe('granted');
  expect((await acquire(tokenAt(b.tokens, 1))).kind).toBe('granted');
  expect(await acquire(tokenAt(b.tokens, 2))).toEqual({ kind: 'wait' });
  await pool.query(
    "UPDATE search_account_schedule SET last_granted_at = statement_timestamp() - interval '10 seconds' WHERE user_id = $1",
    [b.userId],
  );
  await pool.query(
    'INSERT INTO search_account_schedule (user_id, last_granted_at) VALUES ($1, statement_timestamp())',
    [a.userId],
  );
  expect((await acquire(tokenAt(a.tokens, 0))).kind).toBe('granted');
});
it('releases a permit only with the matching process and token, one time', async () => {
  const token = tokenAt((await attempts(1)).tokens, 0);

  await acquire(token);
  expect(
    await permits.releasePermit({
      attemptToken: token,
      processIncarnation: randomUUID(),
      proof: 'thread_idle',
    }),
  ).toBe('not_found');
  expect(
    await permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_idle' }),
  ).toBe('released');
  expect(
    await permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_idle' }),
  ).toBe('already_released');
});
it('releases the permits of a process only after 30 seconds without a heartbeat', async () => {
  const token = tokenAt((await attempts(1)).tokens, 0);

  await acquire(token);
  await pool.query(
    "UPDATE search_worker_processes SET started_at = statement_timestamp() - interval '40 seconds', heartbeat_at = statement_timestamp() - interval '29 seconds' WHERE process_incarnation = $1",
    [processIncarnation],
  );
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(0);
  await pool.query(
    "UPDATE search_worker_processes SET heartbeat_at = statement_timestamp() - interval '31 seconds' WHERE process_incarnation = $1",
    [processIncarnation],
  );
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(1);
  expect(
    (
      await pool.query<{ release_proof: string }>(
        'SELECT release_proof FROM search_permits WHERE attempt_token = $1',
        [token],
      )
    ).rows[0]?.release_proof,
  ).toBe('process_dead');
});
