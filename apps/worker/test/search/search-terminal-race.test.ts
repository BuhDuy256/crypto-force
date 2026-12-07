// Checks that a late completion cannot change the Search ledger after a terminal command, and
// that a completion with an old coordinator epoch is fenced.
// Runs against the PostgreSQL database that search-database.ts builds from apps/api/drizzle.
// Run: pnpm db:up, then
// pnpm --filter @crypto-force/worker test -- test/search/search-terminal-race.test.ts
// Expected result: the terminal Stop commits, the late completion returns 'fenced', the
// candidate stays 'discarded', and the ledger keeps one notification. An epoch advance with a
// pending candidate fences the completion and leaves the candidate 'pending'.
// Source: docs/architecture/20-state-machine.md (Search recovery and fencing).
// Mutation evidence: reports/task-37-crash-race-and-convergence-tests.md (the completion fences
// removed, the late completion is recorded and the test fails).
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60_000);
afterAll(async () => {
  await pool.end();
});

it('keeps the terminal ledger unchanged after a late completion', async () => {
  const s = await insertSearchSession(pool);
  const repo = createWorkerSearchRepository(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'race-owner' });

  if (lease.kind !== 'acquired') throw new Error('The lease was not acquired.');
  const admitted = await repo.admitCandidate({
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

  if (admitted.kind !== 'admitted') throw new Error('The candidate was not admitted.');
  const started = await repo.startAttempt({
    attemptToken: admitted.attemptToken,
    coordinatorEpoch: lease.coordinatorEpoch,
  });

  if (started.kind !== 'started') throw new Error('The attempt did not start.');
  const read = () =>
    pool.query(
      'SELECT evaluated_count,failed_count,accepted_sequence,reserved_count,event_revision FROM search_sessions WHERE id=$1',
      [s.sessionId],
    );
  const client = await pool.connect();

  await client.query('BEGIN');
  await client.query('SELECT id FROM search_sessions WHERE id=$1 FOR UPDATE', [s.sessionId]);
  await client.query("SELECT search_finish_session($1,'stopped','[]'::jsonb,NULL)", [s.sessionId]);
  await client.query('COMMIT');
  client.release();
  const terminal = (await read()).rows;

  expect(
    await repo.recordCompletion({
      attemptToken: admitted.attemptToken,
      coordinatorEpoch: lease.coordinatorEpoch,
      outcome: {
        kind: 'success',
        metrics: {
          score: 1,
          netReturnPercent: 1,
          maxDrawdownPercent: -1,
          winRatePercent: 50,
          totalTrades: 60,
          profitFactor: 2,
          sharpeRatio: 1,
        },
      },
    }),
  ).toBe('fenced');
  await repo.applyAcceptedPrefix({
    sessionId: s.sessionId,
    coordinatorEpoch: lease.coordinatorEpoch,
  });
  expect((await read()).rows).toEqual(terminal);
  const discarded = await pool.query<{ state: string }>(
    'SELECT state FROM search_candidates WHERE id=$1',
    [admitted.candidateId],
  );

  expect(discarded.rows[0]?.state).toBe('discarded');
  const notifications = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM search_notifications WHERE session_id=$1',
    [s.sessionId],
  );

  expect(notifications.rows[0]?.n).toBe(1);
});

it('fences a completion after the coordinator epoch advances', async () => {
  const s = await insertSearchSession(pool);
  const repo = createWorkerSearchRepository(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'epoch-owner' });

  if (lease.kind !== 'acquired') throw new Error('The lease was not acquired.');
  const admitted = await repo.admitCandidate({
    sessionId: s.sessionId,
    coordinatorEpoch: lease.coordinatorEpoch,
    candidate: {
      sequence: 1,
      identity: 'rsi-21',
      definition: {
        kind: 'rsi',
        period: 21,
        oversold: 25,
        overbought: 75,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    },
  });

  if (admitted.kind !== 'admitted') throw new Error('The candidate was not admitted.');
  const started = await repo.startAttempt({
    attemptToken: admitted.attemptToken,
    coordinatorEpoch: lease.coordinatorEpoch,
  });

  if (started.kind !== 'started') throw new Error('The attempt did not start.');

  // A takeover advances the epoch while the candidate stays pending and the attempt stays running.
  await pool.query(
    'UPDATE search_sessions SET coordinator_epoch = coordinator_epoch + 1 WHERE id=$1',
    [s.sessionId],
  );
  expect(
    await repo.recordCompletion({
      attemptToken: admitted.attemptToken,
      coordinatorEpoch: lease.coordinatorEpoch,
      outcome: {
        kind: 'success',
        metrics: {
          score: 1,
          netReturnPercent: 1,
          maxDrawdownPercent: -1,
          winRatePercent: 50,
          totalTrades: 2,
          profitFactor: 2,
          sharpeRatio: 1,
        },
      },
    }),
  ).toBe('fenced');
  const candidate = await pool.query<{ state: string }>(
    'SELECT state FROM search_candidates WHERE id=$1',
    [admitted.candidateId],
  );

  expect(candidate.rows[0]?.state).toBe('pending');
});
