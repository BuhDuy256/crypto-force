import { NewsSourceHttpError } from './news/news-source-error';
import { hostname } from 'node:os';
import { Worker } from 'bullmq';
import { PgBoss } from 'pg-boss';
import pg from 'pg';
import {
  BACKTEST_QUEUE_NAME,
  SEARCH_COORDINATE_QUEUE_NAME,
  SEARCH_EVALUATE_QUEUE_NAME,
  searchJobPayloadSchema,
  backtestJobPayloadSchema,
  type BacktestJobPayload,
  DEFAULT_NEWS_SOURCES,
  NEWS_COLLECT_QUEUE_NAME,
  NEWS_ANALYZE_QUEUE_NAME,
  type NewsProvider,
} from '@crypto-force/shared';
import { createWorkerNewsRepository } from './repositories/worker-news.repository';
import { createWorkerBullMqNewsQueue } from './news/bullmq-news-queue';
import { parseRedisConnectionOptions } from './news/bullmq-connection';
import { createRssNewsProvider } from './news/rss-news-provider';
import { createJsonApiNewsProvider } from './news/json-api-news-provider';
import { createRiverSentimentAnalyzer } from './news/river-sentiment-analyzer';
import { createNewsCollectHandler } from './jobs/news-collect.handler';
import { createNewsAnalyzeHandler } from './jobs/news-analyze.handler';
import { createWorkerSearchRepository } from './repositories/worker-search.repository';
import { createWorkerSearchRecoveryRepository } from './repositories/worker-search-recovery.repository';
import { createWorkerSearchPermitRepository } from './repositories/worker-search-permit.repository';
import { createWorkerSearchDispatchRepository } from './repositories/worker-search-dispatch.repository';
import { createWorkerSearchCleanupRepository } from './repositories/worker-search-cleanup.repository';
import { createSearchCleanup } from './search/search-cleanup';
import { createProcessLiveness } from './search/process-liveness';
import { createSearchThreadPool } from './search/search-thread-pool';
import {
  registerWorkerSearchArtifact,
  defaultSearchEngineArtifactPath,
  createSearchArtifactLoader,
} from './search/artifact-loader';
import { createSearchSessionCoordinator } from './search/search-session-coordinator';
import { createSearchDispatcher } from './search/search-dispatcher';
import { createPgBossSearchJobQueue } from './search/pg-boss-search-queue';
import { createWorkerSearchBus } from './search/worker-search-bus';
import { createSnapshotCandleCache } from './search/snapshot-candles';
import { createSearchEvaluateHandler } from './jobs/search-evaluate.handler';
import {
  createSearchCoordinatorManager,
  createChangedPublisher,
} from './search/search-coordinator-manager';
import { env } from './configs/env';
import { logger } from './configs/logger';
import { createBacktestJobHandler } from './jobs/backtest.handler';
import { createWorkerBacktestRepository } from './repositories/worker-backtest.repository';
import { createBacktestThreadPool } from './services/backtest-thread-runner';
import {
  loadHistoricalCandles,
  createBinanceKlineBatchSource,
  createCachedCandleBatchSource,
} from './services/candle-loader';
import { createOrphanRunSweeper } from './services/orphan-run-sweeper';
import { createWorkerProgressBus } from './services/worker-progress-bus';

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
const newsRepository = createWorkerNewsRepository(pool);
const handlerForJob = (jobId: string) =>
  createBacktestJobHandler({
    repository,
    progressBus,
    logger: logger.child({ jobId }),
    now: () => new Date(),
    candleSource,
    threadRunner: threadPool.run,
    newsSentimentSource: newsRepository,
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

const searchThreads = createSearchThreadPool({ size: env.SEARCH_WORKER_CONCURRENCY });
const hostId = hostname();
const liveness = createProcessLiveness({
  pool,
  hostId,
  logger,
  stopSearchThreads: () => searchThreads.stopAll(),
  exit: (code) => process.exit(code),
});

await liveness.register();
liveness.start();
const currentSearchArtifact = await registerWorkerSearchArtifact(
  pool,
  defaultSearchEngineArtifactPath(),
);
const searchCleanup = createSearchCleanup({
  repository: createWorkerSearchCleanupRepository(pool, currentSearchArtifact.digest),
  logger,
});

searchCleanup.start();
const artifactLoader = createSearchArtifactLoader({ pool });
const searchRepository = createWorkerSearchRepository(pool);
const recovery = createWorkerSearchRecoveryRepository(pool);
const permits = createWorkerSearchPermitRepository(pool);
const dispatch = createWorkerSearchDispatchRepository(pool);
const searchBus = createWorkerSearchBus({ connectionString: env.DATABASE_URL, logger });
const searchQueue = createPgBossSearchJobQueue({ boss });

await searchQueue.start();
const snapshotCandles = createSnapshotCandleCache({
  pool,
  capacity: env.SEARCH_WORKER_CONCURRENCY,
});
const coordinator = createSearchSessionCoordinator({
  repository: searchRepository,
  recovery,
  artifactLoader,
  loadCandles: ({ evaluation, warmupCount, signal }) =>
    loadHistoricalCandles({
      source: candleSource,
      pair: evaluation.pair,
      timeframe: evaluation.timeframe,
      fromDate: evaluation.from,
      toDate: evaluation.to,
      warmupCount,
      signal,
      maxCandles: 500000,
    }),
  publishChanged: createChangedPublisher({ repository: searchRepository, bus: searchBus }),
  logger,
});
const manager = createSearchCoordinatorManager({
  repository: searchRepository,
  recovery,
  permits,
  coordinator,
  liveness,
  logger,
});
const evaluate = createSearchEvaluateHandler({
  repository: searchRepository,
  permits,
  dispatch,
  artifactLoader,
  threadPool: searchThreads,
  snapshotCandles,
  liveness: {
    processIncarnation: liveness.processIncarnation,
    hostId,
    isFenced: () => liveness.isFenced(),
  },
  wake: (sessionId) => {
    manager.wake(sessionId);
  },
  logger,
});
const dispatcher = createSearchDispatcher({ pool, queue: searchQueue, bus: searchBus, logger });

await boss.work(
  SEARCH_EVALUATE_QUEUE_NAME,
  { localConcurrency: env.SEARCH_WORKER_CONCURRENCY, pollingIntervalSeconds: 0.5 },
  async (jobs) => {
    for (const job of jobs) await evaluate(job.data);
  },
);
await boss.work(
  SEARCH_COORDINATE_QUEUE_NAME,
  { localConcurrency: 1, pollingIntervalSeconds: 0.5 },
  (jobs) => {
    for (const job of jobs) {
      const parsed = searchJobPayloadSchema.safeParse(job.data);

      if (parsed.success && parsed.data.kind === 'coordinate') manager.wake(parsed.data.sessionId);
    }

    return Promise.resolve();
  },
);
dispatcher.start();
manager.start();
logger.info({ processIncarnation: liveness.processIncarnation }, 'The Search worker started.');

const newsQueue = createWorkerBullMqNewsQueue({ redisUrl: env.REDIS_URL, logger });
const newsAbort = new AbortController();
const newsWorkers: Worker[] = [];
const newsInFlight = new Set<Promise<unknown>>();

async function runNewsJob<T>(run: () => Promise<T>): Promise<T> {
  const task = run();

  newsInFlight.add(task);

  try {
    return await task;
  } finally {
    newsInFlight.delete(task);
  }
}

try {
  await newsRepository.ensureDefaultSources();
  const providers = new Map<string, NewsProvider>();

  for (const source of DEFAULT_NEWS_SOURCES) {
    if (source.sourceType === 'rss') providers.set(source.sourceKey, createRssNewsProvider(source));
    else if (source.sourceType === 'json_api')
      providers.set(source.sourceKey, createJsonApiNewsProvider(source));
  }
  const sentimentAnalyzer = createRiverSentimentAnalyzer({
    apiKey: env.RIVER_API_KEY,
    baseUrl: env.RIVER_BASE_URL,
    model: env.RIVER_MODEL,
    promptVersion: env.NEWS_SENTIMENT_PROMPT_VERSION,
  });
  const collectNews = createNewsCollectHandler({
    repository: newsRepository,
    providers,
    newsQueue,
    model: sentimentAnalyzer.model,
    promptVersion: sentimentAnalyzer.promptVersion,
  });
  const analyzeNews = createNewsAnalyzeHandler({ repository: newsRepository, sentimentAnalyzer });
  const connection = parseRedisConnectionOptions(env.REDIS_URL, 'worker');
  const collectWorker = new Worker(
    NEWS_COLLECT_QUEUE_NAME,
    (job) => runNewsJob(() => collectNews(job.data, newsAbort.signal)),
    { connection, concurrency: env.NEWS_CRAWL_CONCURRENCY, autorun: false },
  );
  const analyzeWorker = new Worker(
    NEWS_ANALYZE_QUEUE_NAME,
    (job) => runNewsJob(() => analyzeNews(job.data, newsAbort.signal)),
    { connection, concurrency: env.NEWS_SENTIMENT_CONCURRENCY, autorun: false },
  );

  newsWorkers.push(collectWorker, analyzeWorker);

  for (const worker of newsWorkers) {
    worker.on('error', (error: Error) => {
      logger.error({ err: error, queue: worker.name }, 'The News worker connection failed.');
    });
    worker.on('failed', (job, error: Error) => {
      logger.warn(
        {
          jobId: job?.id,
          queue: worker.name,
          errorType: error.name,
          ...(error instanceof NewsSourceHttpError
            ? { errorCode: error.code, httpStatus: error.httpStatus }
            : {}),
        },
        'The News job failed.',
      );
    });
    void worker.run().catch((error: unknown) => {
      logger.error({ err: error, queue: worker.name }, 'The News worker stopped.');
    });
  }
} catch (error) {
  logger.error({ err: error }, 'The News workers could not start.');
}

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down worker');
  newsAbort.abort();
  let failed = false;

  for (const close of [
    ...newsWorkers.map((worker) => () => worker.close(true)),
    () => Promise.allSettled([...newsInFlight]),
    () => newsQueue.stop(),
    () => searchCleanup.stop(),
    () => manager.stop(),
    () => dispatcher.stop(),
    () => sweeper.stop(),
    () => boss.stop({ graceful: true, timeout: 600_000 }),
    () => searchThreads.close(),
    () => threadPool.close(),
    () => liveness.stop(),
    () => searchBus.close(),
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
