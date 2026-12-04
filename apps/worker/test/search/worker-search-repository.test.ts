// Tests the worker Search ledger repository and the terminal SQL function.
// Runs against the PostgreSQL database that search-database.ts builds from apps/api/drizzle.
// Run: pnpm db:up, then
// pnpm --filter @crypto-force/worker exec vitest run test/search/worker-search-repository.test.ts
// Sources: docs/architecture/21-database.md, Wave 2 Terminal function and Worker repository interface.
// Mutation evidence: see reports/task-20-worker-ledger-repository.md.
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createWorkerSearchRepository,
  type WorkerSearchRepository,
} from '../../src/repositories/worker-search.repository';
import { encodeCandleSnapshot } from '../../src/search/candle-snapshot-codec';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

interface SessionRow {
  status: string;
  stop_reasons_json: unknown;
  expires_at: Date;
  ended_at: Date;
  accepted_sequence: string;
  evaluated_count: string;
  failed_count: string;
  emitted_count: string;
  reserved_count: string;
  infra_retry_count: string;
  activity: string | null;
  coordinator_id: string | null;
  lease_until: Date | null;
  paused_at: Date;
  paused_expires_at: Date;
}

let pool: pg.Pool;
let repo: WorkerSearchRepository;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  repo = createWorkerSearchRepository(pool);
}, 60_000);
afterAll(async () => {
  await pool.end();
});
const rsi = (period: number) => ({
  kind: 'rsi' as const,
  period,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
});
const ok = (score: number) => ({
  kind: 'success' as const,
  metrics: {
    score,
    netReturnPercent: 1,
    maxDrawdownPercent: -2,
    winRatePercent: 50,
    totalTrades: 3,
    profitFactor: null,
    sharpeRatio: null,
  },
});
const bad = {
  kind: 'failure' as const,
  failure: 'deterministic' as const,
  code: 'ENGINE_ERROR',
  message: 'The engine failed.',
};

type Stop = {
  candidates: number | null;
  timeMinutes: number | null;
  stagnantRounds: number | null;
};

async function leased(
  stopConditions: Stop = { candidates: 100, timeMinutes: null, stagnantRounds: null },
  inputState: 'ready' | 'loading' = 'ready',
) {
  const fixture = await insertSearchSession(pool, { stopConditions, inputState });
  const lease = await repo.acquireLease({ sessionId: fixture.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);

  return { ...fixture, epoch: lease.coordinatorEpoch };
}

async function admit(s: { sessionId: string; epoch: bigint }, sequence: number) {
  const result = await repo.admitCandidate({
    sessionId: s.sessionId,
    coordinatorEpoch: s.epoch,
    candidate: { sequence, identity: `id-${sequence}`, definition: rsi(sequence + 1) },
  });

  if (result.kind !== 'admitted') throw new Error(result.kind);
  await repo.startAttempt({ attemptToken: result.attemptToken, coordinatorEpoch: s.epoch });

  return result.attemptToken;
}

const row = async (id: string) =>
  (await pool.query<SessionRow>('SELECT * FROM search_sessions WHERE id = $1', [id])).rows[0];
const count = async (sql: string, id: string) => (await pool.query(sql, [id])).rowCount;

it('admits candidates in sequence and rejects an admission over the candidate budget', async () => {
  const s = await leased({ candidates: 2, timeMinutes: null, stagnantRounds: null });

  await admit(s, 1);
  await admit(s, 2);
  expect(
    await repo.admitCandidate({
      sessionId: s.sessionId,
      coordinatorEpoch: s.epoch,
      candidate: { sequence: 3, identity: 'id-3', definition: rsi(4) },
    }),
  ).toEqual({ kind: 'rejected', reason: 'budget' });
  expect(await row(s.sessionId)).toMatchObject({ emitted_count: '2', reserved_count: '2' });
  expect(
    await count(
      "SELECT 1 FROM search_dispatch WHERE session_id = $1 AND kind = 'evaluate'",
      s.sessionId,
    ),
  ).toBe(2);
});
it('accepts completions only in sequence order and ignores a duplicate', async () => {
  const s = await leased();
  const first = await admit(s, 1);
  const second = await admit(s, 2);

  expect(
    await repo.recordCompletion({
      attemptToken: second,
      coordinatorEpoch: s.epoch,
      outcome: ok(2),
    }),
  ).toBe('recorded');
  expect(
    (await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).applied,
  ).toBe(0);
  await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: ok(1) });
  expect(
    await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: ok(9) }),
  ).toBe('duplicate');
  expect(
    await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch }),
  ).toEqual({ applied: 2, transition: { kind: 'continue' } });
  expect(await row(s.sessionId)).toMatchObject({
    accepted_sequence: '2',
    evaluated_count: '2',
    reserved_count: '0',
  });
});
it('fences a completion of an older coordinator epoch', async () => {
  const s = await leased();
  const token = await admit(s, 1);

  await pool.query(
    "UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1",
    [s.sessionId],
  );
  expect(await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c2' })).toEqual({
    kind: 'acquired',
    coordinatorEpoch: s.epoch + 1n,
  });
  expect(
    await repo.recordCompletion({ attemptToken: token, coordinatorEpoch: s.epoch, outcome: ok(1) }),
  ).toBe('fenced');
});
it('completes at the candidate limit with a 30-day retention', async () => {
  const s = await leased({ candidates: 1, timeMinutes: null, stagnantRounds: null });

  await repo.recordCompletion({
    attemptToken: await admit(s, 1),
    coordinatorEpoch: s.epoch,
    outcome: ok(1),
  });
  expect(
    (await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch }))
      .transition,
  ).toEqual({ kind: 'completed', reasons: ['candidates'] });
  const ended = await row(s.sessionId);

  if (!ended) throw new Error('The session row is missing.');
  expect(ended).toMatchObject({ status: 'completed', stop_reasons_json: ['candidates'] });
  expect(ended.expires_at.getTime() - ended.ended_at.getTime()).toBe(2_592_000_000);
});
it('fails on the failure streak and discards and fences the unapplied candidate', async () => {
  const s = await leased();

  await pool.query('UPDATE search_sessions SET failure_streak = 9 WHERE id = $1', [s.sessionId]);
  const first = await admit(s, 1);
  const second = await admit(s, 2);

  await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: bad });
  expect(
    (await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch }))
      .transition,
  ).toEqual({ kind: 'failed', code: 'CANDIDATE_FAILURE_STREAK' });
  expect(
    await repo.recordCompletion({
      attemptToken: second,
      coordinatorEpoch: s.epoch,
      outcome: ok(5),
    }),
  ).toBe('fenced');
  expect(await row(s.sessionId)).toMatchObject({
    status: 'failed',
    failure_code: 'CANDIDATE_FAILURE_STREAK',
    evaluated_count: '0',
    failed_count: '1',
  });
  expect(
    await count(
      "SELECT 1 FROM search_candidates WHERE session_id = $1 AND state = 'discarded'",
      s.sessionId,
    ),
  ).toBe(1);
  expect(await count('SELECT 1 FROM search_notifications WHERE session_id = $1', s.sessionId)).toBe(
    1,
  );
  expect(
    await count(
      "SELECT 1 FROM search_dispatch WHERE session_id = $1 AND kind = 'notify'",
      s.sessionId,
    ),
  ).toBe(1);
});
it('resets the infrastructure retry count after an accepted success', async () => {
  const s = await leased();

  await pool.query('UPDATE search_sessions SET infra_retry_count = 2 WHERE id = $1', [s.sessionId]);
  await repo.recordCompletion({
    attemptToken: await admit(s, 1),
    coordinatorEpoch: s.epoch,
    outcome: ok(1),
  });
  await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect((await row(s.sessionId))?.infra_retry_count).toBe('0');
});
it('publishes the input one time with the current epoch', async () => {
  const s = await leased(undefined, 'loading');
  const snapshot = encodeCandleSnapshot(
    [0, 1, 2].map((i) => ({
      openTime: 1_767_225_600_000 + i * 3_600_000,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 1,
      isClosed: true,
    })),
  );

  expect(
    await repo.publishInput({
      sessionId: s.sessionId,
      coordinatorEpoch: s.epoch + 5n,
      snapshot,
      warmupCount: 1,
    }),
  ).toBe('fenced');
  expect(
    await repo.publishInput({
      sessionId: s.sessionId,
      coordinatorEpoch: s.epoch,
      snapshot,
      warmupCount: 1,
    }),
  ).toBe('published');
  expect(
    await repo.publishInput({
      sessionId: s.sessionId,
      coordinatorEpoch: s.epoch,
      snapshot,
      warmupCount: 1,
    }),
  ).toBe('fenced');
  expect(
    await count('SELECT 1 FROM search_candle_chunks WHERE snapshot_id = $1', s.snapshotId),
  ).toBe(1);
  expect((await row(s.sessionId))?.activity).toBeNull();
});
it('pauses a draining session and expires the pause after seven days', async () => {
  const s = await leased();

  await pool.query("UPDATE search_sessions SET status = 'pausing' WHERE id = $1", [s.sessionId]);
  expect(
    await repo.settleSession({
      sessionId: s.sessionId,
      coordinatorEpoch: s.epoch,
      inputLoading: false,
    }),
  ).toBe('paused');
  const paused = await row(s.sessionId);

  if (!paused) throw new Error('The session row is missing.');
  expect(paused).toMatchObject({
    status: 'paused',
    activity: null,
    coordinator_id: null,
    lease_until: null,
  });
  expect(paused.paused_expires_at.getTime() - paused.paused_at.getTime()).toBe(604_800_000);
});
