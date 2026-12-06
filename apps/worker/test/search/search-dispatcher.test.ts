// Fault evidence: An enqueue failure and an expired claim expose dispatch state errors.
// Tests Search search-dispatcher with PostgreSQL and injected boundary drivers.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-dispatcher.test.ts
// Expected results come from the Discovery task contract and literal fixture data.
import { randomUUID } from 'node:crypto';
import {
  searchJobPayloadSchema,
  type SearchBusEvent,
  type SearchJobPayload,
} from '@crypto-force/shared';
import type pg from 'pg';
import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createPgBossSearchJobQueue } from '../../src/search/pg-boss-search-queue';
import { createSearchDispatcher } from '../../src/search/search-dispatcher';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('The test fixture is missing.');

  return value;
}

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60_000);
afterAll(async () => {
  await pool.end();
});
const logger = pino({ level: 'silent' });

function harness(enqueue = vi.fn((_: SearchJobPayload) => Promise.resolve({ jobId: 'job-1' }))) {
  const publish = vi.fn((_: SearchBusEvent) => Promise.resolve());

  return {
    enqueue,
    publish,
    dispatcher: createSearchDispatcher({ pool, queue: { enqueue }, bus: { publish }, logger }),
  };
}

async function admitted() {
  const repo = createWorkerSearchRepository(pool);
  const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const a = await repo.admitCandidate({
    sessionId: s.sessionId,
    coordinatorEpoch: lease.coordinatorEpoch,
    candidate: {
      sequence: 1,
      identity: 'id-1',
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

  if (a.kind !== 'admitted') throw new Error(a.kind);

  return { ...s, ...a, epoch: lease.coordinatorEpoch };
}

const dispatch = async (id: string) =>
  required(
    (await pool.query<{ state: string }>('SELECT * FROM search_dispatch WHERE id = $1', [id]))
      .rows[0],
  );
const clearDue = () =>
  pool.query(
    "UPDATE search_dispatch SET state = 'cancelled' WHERE state IN ('pending', 'claimed')",
  );

it('sends a due evaluate dispatch one time and marks it sent', async () => {
  await clearDue();
  const a = await admitted();
  const h = harness();

  expect(await h.dispatcher.dispatchOnce()).toBe(1);
  expect(searchJobPayloadSchema.parse(required(h.enqueue.mock.calls[0])[0])).toMatchObject({
    kind: 'evaluate',
    dispatchId: a.dispatchId,
    sessionId: a.sessionId,
    userId: a.userId,
    candidateId: a.candidateId,
    attemptNo: 1,
    attemptToken: a.attemptToken,
    coordinatorEpoch: String(a.epoch),
  });
  expect((await dispatch(a.dispatchId)).state).toBe('sent');
  expect(await h.dispatcher.dispatchOnce()).toBe(0);
}, 60_000);
it('returns a dispatch to pending with a delay after an enqueue failure', async () => {
  await clearDue();
  const a = await admitted();
  const h = harness(vi.fn(() => Promise.reject(new Error('queue down'))));

  await h.dispatcher.dispatchOnce();
  expect(await dispatch(a.dispatchId)).toMatchObject({
    state: 'pending',
    last_error: 'ENQUEUE_FAILED',
    send_count: '1',
  });
  expect(await h.dispatcher.dispatchOnce()).toBe(0);
}, 60_000);
it('sends a claimed dispatch again after its claim time ends', async () => {
  await clearDue();
  const a = await admitted();

  await pool.query(
    "UPDATE search_dispatch SET state = 'claimed', claim_token = gen_random_uuid(), claim_until = statement_timestamp() - interval '1 second' WHERE id = $1",
    [a.dispatchId],
  );
  expect(await harness().dispatcher.dispatchOnce()).toBe(1);
}, 60_000);
it('cancels an evaluate dispatch whose attempt is not pending', async () => {
  await clearDue();
  const a = await admitted();
  const h = harness();

  await pool.query("UPDATE search_attempts SET state = 'cancelled' WHERE attempt_token = $1", [
    a.attemptToken,
  ]);
  await h.dispatcher.dispatchOnce();
  expect(h.enqueue).not.toHaveBeenCalled();
  expect((await dispatch(a.dispatchId)).state).toBe('cancelled');
}, 60_000);
it('publishes one terminal hint for a notify dispatch and records the delivery', async () => {
  await clearDue();
  const a = await admitted();
  const h = harness();

  await pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [a.sessionId]);
  await h.dispatcher.dispatchOnce();
  const n = required(
    (
      await pool.query<{
        event_revision: string;
        command_revision: string;
        event_id: string;
        delivery_count: string;
        delivered_at: Date | null;
      }>(
        'SELECT n.*, s.command_revision FROM search_notifications n JOIN search_sessions s ON s.id = n.session_id WHERE n.session_id = $1',
        [a.sessionId],
      )
    ).rows[0],
  );

  expect(h.publish.mock.calls).toEqual([
    [
      {
        kind: 'terminal',
        userId: a.userId,
        sessionId: a.sessionId,
        eventRevision: n.event_revision,
        commandRevision: n.command_revision,
        eventId: n.event_id,
      },
    ],
  ]);
  expect(n.delivery_count).toBe('1');
  expect(n.delivered_at).not.toBeNull();
}, 60_000);
it('creates both queues without pg-boss retries and sends a strict payload', async () => {
  const boss = new PgBoss(required(pool.options.connectionString));

  await boss.start();

  try {
    const queue = createPgBossSearchJobQueue({ boss });

    await queue.start();
    expect(await boss.getQueue('search.evaluate')).toMatchObject({
      retryLimit: 0,
      expireInSeconds: 900,
    });
    expect(await boss.getQueue('search.coordinate')).toMatchObject({ retryLimit: 0 });
    const a = await admitted();

    await expect(
      queue
        .enqueue({
          kind: 'coordinate',
          dispatchId: a.dispatchId,
          sessionId: a.sessionId,
          userId: a.userId,
          coordinatorEpoch: '1',
          enqueuedAt: new Date().toISOString(),
        })
        .then((result) => result.jobId),
    ).resolves.toMatch(/^[0-9a-f-]{36}$/);
  } finally {
    await boss.stop({ graceful: false });
  }
}, 60_000);

async function admittedRound(count: number) {
  const repo = createWorkerSearchRepository(pool);
  const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const rows: Array<{ dispatchId: string; attemptToken: string }> = [];

  for (let sequence = 1; sequence <= count; sequence += 1) {
    const a = await repo.admitCandidate({
      sessionId: s.sessionId,
      coordinatorEpoch: lease.coordinatorEpoch,
      candidate: {
        sequence,
        identity: `id-${String(sequence)}`,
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
    rows.push({ dispatchId: a.dispatchId, attemptToken: a.attemptToken });
  }

  return { ...s, rows };
}

it('sends the due evaluate dispatches of a session in sequence order after a deferral', async () => {
  await clearDue();
  const s = await admittedRound(3);
  const [first, second, third] = s.rows.map((r) => r.dispatchId);
  const h = harness();

  await pool.query(
    "UPDATE search_dispatch SET available_at = statement_timestamp() - CASE id WHEN $1 THEN interval '1 second' WHEN $2 THEN interval '3 seconds' ELSE interval '2 seconds' END WHERE id IN ($1, $2, $3)",
    [first, second, third],
  );
  expect(await h.dispatcher.dispatchOnce()).toBe(3);
  expect(h.enqueue.mock.calls.map(([payload]) => payload.dispatchId)).toEqual([
    first,
    second,
    third,
  ]);
}, 60_000);
it('holds the evaluate dispatches of an account at its permit limit', async () => {
  await clearDue();
  const s = await admittedRound(3);
  const processIncarnation = randomUUID();
  const permits = createWorkerSearchPermitRepository(pool);

  await pool.query(
    "INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')",
    [processIncarnation],
  );
  await pool.query(
    "UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'thread_idle' WHERE state <> 'released'",
  );

  for (const row of s.rows.slice(0, 2)) {
    expect(
      (
        await permits.acquirePermit({
          attemptToken: row.attemptToken,
          processIncarnation,
          hostId: 'host-a',
        })
      ).kind,
    ).toBe('granted');
    await pool.query("UPDATE search_dispatch SET state = 'sent' WHERE id = $1", [row.dispatchId]);
  }
  const h = harness();

  expect(await h.dispatcher.dispatchOnce()).toBe(0);
  expect((await dispatch(required(s.rows[2]).dispatchId)).state).toBe('pending');
  await permits.releasePermit({
    attemptToken: required(s.rows[0]).attemptToken,
    processIncarnation,
    proof: 'thread_idle',
  });
  expect(await h.dispatcher.dispatchOnce()).toBe(1);
}, 60_000);
