// Behaviour of the two Backtest ports' PostgreSQL adapters: a manual job is queued in `pg-boss`
// with its `runId` payload, and bus events travel over `LISTEN/NOTIFY` between a publisher and a
// subscriber. A malformed or contract-invalid payload on the channel is dropped and the
// subscription stays alive.
//
// How these tests run: run `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/queue-and-bus.test.ts`.
// `apps/api/test/global-setup.ts`, declared in `vitest.config.ts`, rebuilds `<POSTGRES_DB>_test`
// from `apps/api/drizzle/` before the run. `pg-boss` creates its own schema in that database.
// Expected results come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-23-queue-and-progress-bus-adapters.md`
// and the strict event and payload contracts in
// `packages/shared/src/schemas/backtest-realtime.schema.ts`. The pg-boss instance in the queue test
// is a real program on the same queue, not a stub: it claims and completes the job so the adapter's
// view of a finished job is observable.
// Mutation evidence is in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-23-queue-and-progress-bus-adapters.md`.
import { randomUUID } from 'node:crypto';
import type { BacktestBusEvent, BacktestJobPayload, BacktestJobQueue } from '@crypto-force/shared';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createPgBossBacktestJobQueue } from '../../src/providers/backtest/pg-boss-queue';
import { createPgNotifyBacktestProgressBus } from '../../src/providers/backtest/pg-notify-bus';
import { getTestDatabaseUrl } from '../test-database';

const connectionString = getTestDatabaseUrl().testUrl;
const logger = pino({ level: 'silent' });

async function expectEnqueuedJob(
  queue: BacktestJobQueue,
  payload: BacktestJobPayload,
): Promise<void> {
  const { jobId } = await queue.enqueue(payload);
  expect(jobId).not.toBe('');
}

describe('Backtest queue and progress bus adapters', () => {
  it('delivers published progress and cancellation events to a subscriber', async () => {
    const bus = createPgNotifyBacktestProgressBus({ connectionString, logger });
    const received: BacktestBusEvent[] = [];
    const unsubscribe = await bus.subscribe((event) => received.push(event));
    const runId = randomUUID();
    const userId = randomUUID();

    try {
      await bus.publish({
        type: 'progress',
        runId,
        userId,
        progressPercent: 42,
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
      await bus.publish({
        type: 'cancel_requested',
        runId,
        userId,
        requestedAt: '2026-12-01T00:00:01.000Z',
      });

      await vi.waitFor(
        () => {
          expect(received).toEqual([
            {
              type: 'progress',
              runId,
              userId,
              progressPercent: 42,
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
            {
              type: 'cancel_requested',
              runId,
              userId,
              requestedAt: '2026-12-01T00:00:01.000Z',
            },
          ]);
        },
        { timeout: 5_000 },
      );
    } finally {
      await unsubscribe();
      await bus.close();
    }
  }, 10_000);

  it('ignores malformed and contract-invalid payloads and still delivers the next event', async () => {
    const bus = createPgNotifyBacktestProgressBus({ connectionString, logger });
    const received: BacktestBusEvent[] = [];
    const unsubscribe = await bus.subscribe((event) => received.push(event));
    const runId = randomUUID();
    const userId = randomUUID();
    const publisher = new pg.Client({ connectionString });

    try {
      await publisher.connect();
      await publisher.query('SELECT pg_notify($1, $2)', ['backtest_events', '{"type":"progress"']);
      await publisher.query('SELECT pg_notify($1, $2)', ['backtest_events', '{"type":"progress"}']);
      await publisher.query('SELECT pg_notify($1, $2)', [
        'backtest_events',
        JSON.stringify({
          type: 'progress',
          runId,
          userId,
          progressPercent: 7,
          updatedAt: '2026-12-01T00:00:02.000Z',
        }),
      ]);

      await vi.waitFor(
        () => {
          expect(received).toEqual([
            {
              type: 'progress',
              runId,
              userId,
              progressPercent: 7,
              updatedAt: '2026-12-01T00:00:02.000Z',
            },
          ]);
        },
        { timeout: 5_000 },
      );
    } finally {
      await publisher.end();
      await unsubscribe();
      await bus.close();
    }
  }, 10_000);

  it('reports a job in the backtest.manual queue as active until it completes', async () => {
    const queue = createPgBossBacktestJobQueue({ connectionString, logger });
    const worker = new PgBoss(connectionString);
    const payload: BacktestJobPayload = {
      runId: randomUUID(),
      userId: randomUUID(),
      origin: 'manual',
      enqueuedAt: '2026-12-01T00:00:03.000Z',
    };

    try {
      await queue.start();
      await expectEnqueuedJob(queue, payload);
      expect(await queue.hasActiveJob(payload.runId)).toBe(true);
      expect(await queue.hasActiveJob(randomUUID())).toBe(false);

      await worker.start();
      const jobs = await worker.fetch<BacktestJobPayload>('backtest.manual', { batchSize: 100 });
      const job = jobs.find((candidate) => candidate.data.runId === payload.runId);
      expect(job).toBeDefined();
      if (!job) throw new Error('pg-boss returned no job for the enqueued Backtest payload.');

      expect(await queue.hasActiveJob(payload.runId)).toBe(true);
      const completed = await worker.complete('backtest.manual', job.id);
      expect(completed.affected).toBe(1);
      expect(await queue.hasActiveJob(payload.runId)).toBe(false);
    } finally {
      await worker.stop();
      await queue.stop();
    }
  });

  it('rejects a job payload that does not match the contract', async () => {
    const queue = createPgBossBacktestJobQueue({ connectionString, logger });

    try {
      await queue.start();
      await expect(
        queue.enqueue({
          runId: 'run-1',
          userId: 'user-1',
          origin: 'scheduled',
          enqueuedAt: '2026-12-01T00:00:04.000Z',
        } as unknown as BacktestJobPayload),
      ).rejects.toThrow();
    } finally {
      await queue.stop();
    }
  });

  it('rejects an event payload above the NOTIFY size limit', async () => {
    const bus = createPgNotifyBacktestProgressBus({ connectionString, logger });

    try {
      await expect(
        bus.publish({
          type: 'progress',
          runId: 'run-1',
          userId: 'user-1',
          progressPercent: 1,
          updatedAt: 'x'.repeat(8_000),
        }),
      ).rejects.toThrow('7,500');
    } finally {
      await bus.close();
    }
  });

  it('rejects a subscription after close and tolerates a second close', async () => {
    const bus = createPgNotifyBacktestProgressBus({ connectionString, logger });
    await bus.close();

    await expect(bus.close()).resolves.toBeUndefined();
    await expect(bus.subscribe(() => undefined)).rejects.toThrow('closed');
  });
});
