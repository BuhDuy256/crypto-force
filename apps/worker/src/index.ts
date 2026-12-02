import { constants as osConstants, setPriority } from 'node:os';
import { PgBoss } from 'pg-boss';
import pg from 'pg';
import {
  BACKTEST_QUEUE_NAME,
  backtestJobPayloadSchema,
  type BacktestJobPayload,
} from '@crypto-force/shared';
import { env } from './configs/env';
import { logger } from './configs/logger';
import { createBacktestJobHandler } from './jobs/backtest.handler';
import { createWorkerBacktestRepository } from './repositories/worker-backtest.repository';
import { createBacktestThreadPool } from './services/backtest-thread-runner';
import {
  createBinanceKlineBatchSource,
  createCachedCandleBatchSource,
} from './services/candle-loader';
import { createOrphanRunSweeper } from './services/orphan-run-sweeper';
import { createWorkerProgressBus } from './services/worker-progress-bus';

try {
  // Lower background worker scheduling priority so co-located API servers are not starved on CPU bursts.
  setPriority(osConstants.priority.PRIORITY_LOW);
} catch {
  // Ignore when the host environment restricts process priority changes.
}

const boss = new PgBoss(env.DATABASE_URL);
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
pool.on('error', (error) => {
  logger.error({ err: error }, 'The worker database connection failed.');
});
const repository = createWorkerBacktestRepository(pool);
const progressBus = createWorkerProgressBus({ connectionString: env.DATABASE_URL, logger });
const threadPool = createBacktestThreadPool({ size: env.BACKTEST_WORKER_CONCURRENCY });
const candleSource = createCachedCandleBatchSource({
  source: createBinanceKlineBatchSource({
    fetch: globalThis.fetch,
    timeoutMs: 10_000,
    logger,
  }),
});
const handlerForJob = (jobId: string) =>
  createBacktestJobHandler({
    repository,
    progressBus,
    logger: logger.child({ jobId }),
    now: () => new Date(),
    candleSource,
    threadRunner: threadPool.run,
  });
const sweeper = createOrphanRunSweeper({
  repository,
  progressBus,
  logger,
  now: () => new Date(),
  async hasActiveQueueJob(runId) {
    const jobs = await boss.findJobs<BacktestJobPayload>(BACKTEST_QUEUE_NAME, { data: { runId } });
    return jobs.some(
      (job) => job.state === 'created' || job.state === 'retry' || job.state === 'active',
    );
  },
});

boss.on('error', (error) => {
  logger.error({ err: error }, 'pg-boss error');
});

await boss.start();
await boss.createQueue(BACKTEST_QUEUE_NAME, { retryLimit: 0 });
await sweeper.sweepOnce();
await boss.work<BacktestJobPayload>(
  BACKTEST_QUEUE_NAME,
  { localConcurrency: env.BACKTEST_WORKER_CONCURRENCY, pollingIntervalSeconds: 0.5 },
  async (jobs) => {
    candleSource.beginBurst();
    try {
      for (const job of jobs) await handlerForJob(job.id)(backtestJobPayloadSchema.parse(job.data));
    } finally {
      candleSource.endBurst();
    }
  },
);
sweeper.start();
logger.info('The worker started.');

let shuttingDown = false;
async function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down worker');
  let failed = false;
  for (const close of [
    () => sweeper.stop(),
    () => boss.stop({ graceful: true, timeout: 600_000 }),
    () => threadPool.close(),
    () => progressBus.close(),
    () => pool.end(),
  ]) {
    try {
      await close();
    } catch (error) {
      failed = true;
      logger.error({ err: error }, 'The worker resource could not close.');
    }
  }
  process.exit(failed ? 1 : 0);
}

process.once('SIGINT', (signal) => void shutdown(signal));
process.once('SIGTERM', (signal) => void shutdown(signal));
