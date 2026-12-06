// Fault evidence: Wrong stop proof, duplicate delivery, and missing fencing fail the permit assertions.
// Tests Search search-evaluate-handler with PostgreSQL and injected boundary drivers.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts
// Expected results come from the Discovery task contract and literal fixture data.
import { randomUUID } from 'node:crypto';
import type { SearchJobPayload } from '@crypto-force/shared';
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createSearchEvaluateHandler } from '../../src/jobs/search-evaluate.handler';
import { createWorkerSearchDispatchRepository } from '../../src/repositories/worker-search-dispatch.repository';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import type {
  SearchThreadOutcome,
  SearchThreadStopProof,
  SearchThreadPool,
} from '../../src/search/search-thread-pool';
import { createSnapshotCandleCache } from '../../src/search/snapshot-candles';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('The test fixture is missing.');

  return value;
}

let pool: pg.Pool;
const processIncarnation = randomUUID();

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  await pool.query(
    "INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')",
    [processIncarnation],
  );
}, 60_000);
beforeEach(async () => {
  await pool.query(
    "UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'thread_idle' WHERE state <> 'released'",
  );
});
afterAll(async () => {
  await pool.end();
});
const metrics = {
  score: 1.5,
  netReturnPercent: 2,
  maxDrawdownPercent: -1,
  winRatePercent: 60,
  totalTrades: 4,
  profitFactor: 1.2,
  sharpeRatio: null,
};

function handler(
  outcome: SearchThreadOutcome,
  stopProof: SearchThreadStopProof = 'thread_idle',
  fenced = false,
  load?: () => Promise<{ path: string; module: never }>,
  isFenced = () => fenced,
  permits = createWorkerSearchPermitRepository(pool),
) {
  const run = vi.fn((_: Parameters<SearchThreadPool['run']>[0]) => ({
    result: Promise.resolve({ outcome, stopProof }),
    cancel: () => undefined,
  }));
  const wake = vi.fn();
  const handle = createSearchEvaluateHandler({
    repository: createWorkerSearchRepository(pool),
    permits,
    dispatch: createWorkerSearchDispatchRepository(pool),
    artifactLoader: {
      load: load ?? (() => Promise.resolve({ path: '/artifact.mjs', module: {} as never })),
    },
    threadPool: { run },
    snapshotCandles: createSnapshotCandleCache({ pool, capacity: 2 }),
    liveness: { processIncarnation, hostId: 'host-a', isFenced },
    wake,
    logger: pino({ level: 'silent' }),
  });

  return { handle, run, wake };
}

async function job(count = 1): Promise<SearchJobPayload[]> {
  const repo = createWorkerSearchRepository(pool);
  const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const jobs: SearchJobPayload[] = [];

  for (let sequence = 1; sequence <= count; sequence += 1) {
    const a = await repo.admitCandidate({
      sessionId: s.sessionId,
      coordinatorEpoch: lease.coordinatorEpoch,
      candidate: {
        sequence,
        identity: `id-${sequence}`,
        definition: {
          kind: 'rsi',
          period: 13 + sequence,
          oversold: 30,
          overbought: 70,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      },
    });

    if (a.kind !== 'admitted') throw new Error(a.kind);
    jobs.push({
      kind: 'evaluate',
      dispatchId: a.dispatchId,
      sessionId: s.sessionId,
      userId: s.userId,
      coordinatorEpoch: String(lease.coordinatorEpoch),
      enqueuedAt: new Date().toISOString(),
      candidateId: a.candidateId,
      attemptNo: 1,
      attemptToken: a.attemptToken,
    });
  }

  return jobs;
}

const token = (p: SearchJobPayload) => (p.kind === 'evaluate' ? p.attemptToken : '');
const attempt = async (p: SearchJobPayload) =>
  (
    await pool.query<Record<string, unknown>>(
      'SELECT * FROM search_attempts WHERE attempt_token = $1',
      [token(p)],
    )
  ).rows[0];
const permit = async (p: SearchJobPayload) =>
  (
    await pool.query<{ state: string; release_proof: string }>(
      'SELECT * FROM search_permits WHERE attempt_token = $1',
      [token(p)],
    )
  ).rows[0];

it('runs the attempt, records success, and releases the permit with the thread proof', async () => {
  const [p] = await job();
  const h = handler({ kind: 'success', metrics });

  expect(await h.handle(required(p))).toBe('completed');
  expect(required(h.run.mock.calls[0])[0]).toMatchObject({
    artifactPath: '/artifact.mjs',
    config: {
      pair: 'BTCUSDT',
      timeframe: '1h',
      warmupCount: 1,
      maxCandles: 500000,
      maxMissingRatio: 0.05,
    },
  });
  expect(required(h.run.mock.calls[0])[0].candles.length).toBe(30);
  expect(await attempt(required(p))).toMatchObject({ state: 'completed', outcome: 'success' });
  expect(await permit(required(p))).toMatchObject({
    state: 'released',
    release_proof: 'thread_idle',
  });
  expect(h.wake).toHaveBeenCalledWith(required(p).sessionId);
}, 60_000);
it('defers the dispatch by one second when the permit must wait', async () => {
  const [first, second] = await job(2);

  await pool.query(
    'INSERT INTO search_account_schedule (user_id, limit_count) VALUES ($1, 1) ON CONFLICT (user_id) DO UPDATE SET limit_count = 1',
    [required(first).userId],
  );
  const h = handler({ kind: 'success', metrics });

  await createWorkerSearchPermitRepository(pool).acquirePermit({
    attemptToken: token(required(first)),
    processIncarnation,
    hostId: 'host-a',
  });
  const before = required(
    (await pool.query<{ at: string }>('SELECT statement_timestamp()::text AS at')).rows[0],
  );

  expect(await h.handle(required(second))).toBe('waiting');
  expect(h.run).not.toHaveBeenCalled();
  const row = (
    await pool.query<{ state: string; later: boolean }>(
      "SELECT state, available_at >= $2::timestamptz + interval '1 second' AND available_at <= statement_timestamp() + interval '1 second' AS later FROM search_dispatch WHERE id = $1",
      [required(second).dispatchId, before.at],
    )
  ).rows[0];

  expect(row).toEqual({ state: 'pending', later: true });
}, 60_000);
it('records a thread crash as a transient failure and releases with the terminate proof', async () => {
  const [p] = await job();

  await handler(
    {
      kind: 'failure',
      code: 'THREAD_CRASHED',
      message: 'The Search thread stopped without a result.',
    },
    'thread_terminated',
  ).handle(required(p));
  expect(await attempt(required(p))).toMatchObject({
    outcome: 'transient_failure',
    retry_kind: 'candidate',
  });
  expect(required(await permit(required(p))).release_proof).toBe('thread_terminated');
}, 60_000);
it('records a timeout as a final failure', async () => {
  const [p] = await job();

  await handler({ kind: 'timeout' }, 'thread_terminated').handle(required(p));
  expect(await attempt(required(p))).toMatchObject({
    outcome: 'final_failure',
    failure_code: 'CANDIDATE_TIMEOUT',
  });
}, 60_000);
it('starts no thread and takes no permit when the process is fenced', async () => {
  const [p] = await job();
  const h = handler({ kind: 'success', metrics }, 'thread_idle', true);

  expect(await h.handle(required(p))).toBe('fenced');
  expect(h.run).not.toHaveBeenCalled();
  expect(await permit(required(p))).toBeUndefined();
}, 60_000);
it('starts no thread when fencing occurs during artifact load', async () => {
  const [p] = await job();
  let fenced = false;
  let loaded!: (v: { path: string; module: never }) => void;
  let entered!: () => void;
  const waiting = new Promise<void>((r) => {
    entered = r;
  });
  const pending = new Promise<{ path: string; module: never }>((r) => {
    loaded = r;
  });
  const h = handler(
    { kind: 'success', metrics },
    'thread_idle',
    false,
    () => {
      entered();

      return pending;
    },
    () => fenced,
  );
  const done = h.handle(required(p));

  await waiting;
  fenced = true;
  loaded({ path: '/artifact.mjs', module: {} as never });
  expect(await done).toBe('fenced');
  expect(h.run).not.toHaveBeenCalled();
  expect(required(await permit(required(p))).state).toBe('released');
}, 60_000);
it('ignores a payload that is not a strict evaluate job', async () => {
  const [p] = await job();

  expect(await handler({ kind: 'success', metrics }).handle({ ...required(p), extra: 1 })).toBe(
    'ignored',
  );
}, 60_000);

function gate() {
  let release: () => void = () => {
    throw new Error('The test gate is not ready.');
  };
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release };
}

it('keeps the permit held until the running thread stops when the attempt arrives twice', async () => {
  const [payload] = await job();
  const p = required(payload);
  const firstAcquired = gate();
  const secondAcquired = gate();
  const resumeFirst = gate();
  const threadEntered = gate();
  const threadStopped = gate();
  const real = createWorkerSearchPermitRepository(pool);
  let acquisitions = 0;
  const h = handler({ kind: 'success', metrics }, 'thread_idle', false, undefined, () => false, {
    ...real,
    async acquirePermit(input) {
      const result = await real.acquirePermit(input);

      acquisitions += 1;

      if (acquisitions === 1) {
        firstAcquired.release();
        await resumeFirst.promise;
      } else {
        secondAcquired.release();
        await threadEntered.promise;
      }

      return result;
    },
  });
  let startedThreads = 0;

  h.run.mockImplementation(() => {
    startedThreads += 1;
    threadEntered.release();

    return {
      result: threadStopped.promise.then(() => ({
        outcome: { kind: 'success' as const, metrics },
        stopProof: 'thread_idle' as const,
      })),
      cancel: () => undefined,
    };
  });
  const first = h.handle(p);

  await firstAcquired.promise;
  const duplicate = h.handle(p);

  try {
    await Promise.race([duplicate.then(() => undefined), secondAcquired.promise]);
    resumeFirst.release();
    await threadEntered.promise;
    await duplicate;
    expect(await permit(p)).toMatchObject({ state: 'held', release_proof: null });
    expect(startedThreads).toBe(1);
  } finally {
    resumeFirst.release();
    threadStopped.release();
    await Promise.all([first, duplicate]);
  }
  expect(await permit(p)).toMatchObject({ state: 'released', release_proof: 'thread_idle' });
}, 60_000);
it('keeps the permit held when the started thread gives no stop proof', async () => {
  const [payload] = await job();
  const p = required(payload);
  const h = handler({ kind: 'success', metrics });
  const cancel = vi.fn();

  h.run.mockImplementation(() => ({
    result: Promise.reject(new Error('The thread pool lost the run.')),
    cancel,
  }));

  await expect(h.handle(p)).rejects.toThrow('The thread pool lost the run.');
  expect(await permit(p)).toMatchObject({ state: 'held', release_proof: null });
  expect(cancel).toHaveBeenCalledTimes(1);
}, 60_000);
it('reports a fenced completion as fenced and does not wake the coordinator', async () => {
  const [payload] = await job();
  const p = required(payload);
  const h = handler({ kind: 'success', metrics });

  h.run.mockImplementation(() => ({
    result: pool
      .query('UPDATE search_sessions SET coordinator_epoch = coordinator_epoch + 1 WHERE id = $1', [
        p.sessionId,
      ])
      .then(() => ({
        outcome: { kind: 'success' as const, metrics },
        stopProof: 'thread_idle' as const,
      })),
    cancel: () => undefined,
  }));

  expect(await h.handle(p)).toBe('fenced');
  expect(h.wake).not.toHaveBeenCalled();
  expect(await attempt(p)).toMatchObject({ state: 'running' });
  expect(await permit(p)).toMatchObject({ state: 'released', release_proof: 'thread_idle' });
}, 60_000);
