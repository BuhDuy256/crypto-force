import {
  BACKTEST_QUEUE_NAME,
  backtestJobPayloadSchema,
  type BacktestJobPayload,
  type BacktestJobQueue,
} from '@crypto-force/shared';
import { PgBoss } from 'pg-boss';
import type { Logger } from 'pino';

const ACTIVE_JOB_STATES: ReadonlySet<string> = new Set(['created', 'retry', 'active']);

export interface PgBossBacktestJobQueueOptions {
  connectionString: string;
  logger: Logger;
}

/** Builds the `pg-boss` producer of manual Backtest jobs behind `BacktestJobQueue` (ADR-018). */
export function createPgBossBacktestJobQueue({
  connectionString,
  logger,
}: PgBossBacktestJobQueueOptions): BacktestJobQueue {
  const boss = new PgBoss(connectionString);
  let started: Promise<void> | undefined;

  boss.on('error', (error) => {
    logger.error({ err: error }, 'Backtest job queue connection error');
  });

  function start(): Promise<void> {
    started ??= (async () => {
      await boss.start();
      await boss.createQueue(BACKTEST_QUEUE_NAME, { retryLimit: 0 });
    })().catch((error: unknown) => {
      started = undefined;
      throw error;
    });

    return started;
  }

  return {
    start,
    async enqueue(payload) {
      const parsed = backtestJobPayloadSchema.parse(payload);

      await start();
      const jobId = await boss.send(BACKTEST_QUEUE_NAME, parsed, { retryLimit: 0 });

      if (!jobId) throw new Error('pg-boss accepted no Backtest job and returned no job id.');
      logger.info(
        { event: 'backtest.enqueued', runId: parsed.runId, userId: parsed.userId, jobId },
        'Enqueued backtest job',
      );

      return { jobId };
    },
    async hasActiveJob(runId) {
      await start();
      const jobs = await boss.findJobs<BacktestJobPayload>(BACKTEST_QUEUE_NAME, {
        data: { runId },
      });

      return jobs.some((job) => ACTIVE_JOB_STATES.has(job.state));
    },
    async stop() {
      const pending = started;

      started = undefined;

      if (pending) await pending.catch(() => undefined);
      await boss.stop({ graceful: true });
    },
  };
}
