// Fault check: absent retry kept the job failed. Absent pending reset lost the collect handoff.
// Tests the News pipeline on PostgreSQL migrations and Redis database 14.
// The process test builds Engine and Worker before it starts the worker.
// Provider, analyzer, and queue doubles control external failures.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-pipeline.test.ts
// Expected results: Task 5 in docs/build/feat/news/implementation/plan/.
// Failure evidence: absent modules fail collection. An enqueue fault exposed a lost handoff.
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import pg from 'pg';
import pino from 'pino';
import { Queue, Worker } from 'bullmq';
import type { NewsProvider, NewsQueue, RawNewsItem, SentimentAnalyzer } from '@crypto-force/shared';
import { createWorkerNewsRepository } from '../src/repositories/worker-news.repository';
import { createNewsCollectHandler } from '../src/jobs/news-collect.handler';
import { createNewsAnalyzeHandler } from '../src/jobs/news-analyze.handler';
import { createWorkerBullMqNewsQueue } from '../src/news/bullmq-news-queue';
import { parseRedisConnectionOptions } from '../src/news/bullmq-connection';

process.loadEnvFile(new URL('../../../.env', import.meta.url));
let pool: pg.Pool;
let testDatabaseUrl: string;
const sourceKey = 'coindesk-rss';
const requestedAt = '2026-12-06T00:00:00.000Z';
const payload = { sourceKey, triggeredBy: 'manual' as const, requestedAt };

beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const admin = new pg.Client({ connectionString: url.toString() });

  url.pathname = `${url.pathname}_worker_news_test`;
  const name = `"${url.pathname.slice(1).replaceAll('"', '""')}"`;

  await admin.connect();

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  testDatabaseUrl = url.toString();
  pool = new pg.Pool({ connectionString: testDatabaseUrl });
  const folder = new URL('../../api/drizzle/', import.meta.url);

  for (const file of readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    await pool.query(readFileSync(new URL(file, folder), 'utf8'));
  }
}, 60_000);
beforeEach(async () => {
  await pool.query('DELETE FROM news_articles');
});

afterAll(async () => {
  await pool.end();
});

function item(): RawNewsItem {
  const id = randomUUID();

  return {
    sourceKey,
    canonicalUrl: `https://example.test/${id}`,
    rawPayloadHash: id,
    title: 'Bitcoin update',
    summary: 'Bitcoin demand increased.',
    content: 'Bitcoin demand increased today.',
    asset: 'BTC',
    publishedAt: requestedAt,
  };
}

async function fixture() {
  const repository = createWorkerNewsRepository(pool);

  await repository.ensureDefaultSources();
  await pool.query(
    'UPDATE news_sources SET enabled = true, consecutive_failures = 0, health_status = $1 WHERE source_key = $2',
    ['ok', sourceKey],
  );
  const fetchLatest = vi.fn<NewsProvider['fetchLatest']>().mockResolvedValue([item(), item()]);
  const provider: NewsProvider = { sourceKey, sourceType: 'rss', fetchLatest };
  const enqueueAnalyze = vi
    .fn<NewsQueue['enqueueAnalyze']>()
    .mockResolvedValue({ jobId: 'analyze-id' });
  const queue: NewsQueue = {
    start: async () => {},
    stop: async () => {},
    enqueueAnalyze,
    enqueueCollect: () => Promise.resolve({ jobId: 'collect-id' }),
    scheduleRecurringCollect: async () => {},
    removeRecurringCollect: async () => {},
  };
  const analyze = vi.fn<SentimentAnalyzer['analyze']>().mockResolvedValue({
    sentiment: 'positive',
    score: 0.5,
    confidence: 0.8,
    eventType: 'market_trend',
    summary: 'Demand increased.',
    model: 'test-model',
    promptVersion: 'v1',
  });
  const analyzer: SentimentAnalyzer = { model: 'test-model', promptVersion: 'v1', analyze };
  const collect = createNewsCollectHandler({
    repository,
    providers: new Map([[sourceKey, provider]]),
    newsQueue: queue,
    model: 'test-model',
    promptVersion: 'v1',
  });
  const handleAnalyze = createNewsAnalyzeHandler({ repository, sentimentAnalyzer: analyzer });

  return { repository, fetchLatest, enqueueAnalyze, analyze, collect, handleAnalyze, analyzer };
}

test('Collect stores two articles before enqueue and resets source health', async () => {
  const f = await fixture();

  await pool.query(
    'UPDATE news_sources SET consecutive_failures = 2, health_status = $1 WHERE source_key = $2',
    ['degraded', sourceKey],
  );
  f.enqueueAnalyze.mockImplementation(async ({ newsId }) => {
    expect(await f.repository.findArticleById(newsId)).not.toBeNull();

    return { jobId: newsId };
  });
  expect(await f.collect(payload)).toEqual({
    insertedCount: 2,
    duplicateCount: 0,
    skippedDisabled: false,
  });
  expect(f.enqueueAnalyze).toHaveBeenCalledTimes(2);
  expect(f.enqueueAnalyze).toHaveBeenCalledWith(
    expect.objectContaining({ model: 'test-model', promptVersion: 'v1' }),
  );
  expect(f.analyze).not.toHaveBeenCalled();
  const result = await pool.query(
    'SELECT health_status, consecutive_failures FROM news_sources WHERE source_key = $1',
    [sourceKey],
  );

  expect(result.rows).toEqual([{ health_status: 'ok', consecutive_failures: 0 }]);
});

test('Collect deduplicates canonical URLs and content hashes', async () => {
  const f = await fixture();
  const article = item();

  f.fetchLatest.mockResolvedValue([article]);
  await f.collect(payload);
  f.enqueueAnalyze.mockClear();
  f.fetchLatest.mockResolvedValue([
    { ...article, rawPayloadHash: randomUUID() },
    { ...article, canonicalUrl: `https://example.test/${randomUUID()}` },
  ]);
  expect(await f.collect(payload)).toEqual({
    insertedCount: 0,
    duplicateCount: 2,
    skippedDisabled: false,
  });
  expect(f.enqueueAnalyze).not.toHaveBeenCalled();
});

test('Collect recovers stored articles after an enqueue failure even when the feed is empty', async () => {
  const f = await fixture();
  const article = item();

  f.fetchLatest.mockResolvedValue([article]);
  f.enqueueAnalyze.mockRejectedValueOnce(new Error('Redis is unavailable.'));
  await expect(f.collect(payload)).rejects.toThrow('Redis is unavailable.');
  f.fetchLatest.mockResolvedValue([]);
  await f.collect(payload);
  expect(f.enqueueAnalyze).toHaveBeenCalledTimes(2);
  expect(f.enqueueAnalyze.mock.calls[1]?.[0].newsId).toBe(
    f.enqueueAnalyze.mock.calls[0]?.[0].newsId,
  );
});

test('Collect skips a disabled source without fetching', async () => {
  const f = await fixture();

  await pool.query('UPDATE news_sources SET enabled = false WHERE source_key = $1', [sourceKey]);
  expect(await f.collect(payload)).toEqual({
    insertedCount: 0,
    duplicateCount: 0,
    skippedDisabled: true,
  });
  expect(f.fetchLatest).not.toHaveBeenCalled();
});

test('Provider failures degrade the source then mark it down and success restores health', async () => {
  const f = await fixture();

  f.fetchLatest.mockRejectedValue(new Error('The provider is unavailable.'));

  for (const [count, health] of [
    [1, 'degraded'],
    [2, 'degraded'],
    [3, 'down'],
  ]) {
    await expect(f.collect(payload)).rejects.toThrow('The provider is unavailable.');
    const result = await pool.query(
      'SELECT consecutive_failures, health_status FROM news_sources WHERE source_key = $1',
      [sourceKey],
    );

    expect(result.rows).toEqual([{ consecutive_failures: count, health_status: health }]);
  }
  f.fetchLatest.mockResolvedValue([]);
  await f.collect(payload);
  const result = await pool.query(
    'SELECT consecutive_failures, health_status FROM news_sources WHERE source_key = $1',
    [sourceKey],
  );

  expect(result.rows).toEqual([{ consecutive_failures: 0, health_status: 'ok' }]);
});

test('Analyze persists sentiment and reuses the same model and prompt cache', async () => {
  const f = await fixture();

  await f.collect(payload);
  const job = f.enqueueAnalyze.mock.calls[0]?.[0];

  expect(await f.handleAnalyze(job)).toEqual({ status: 'analyzed' });
  expect(await f.handleAnalyze(job)).toEqual({ status: 'cache_hit' });
  expect(f.analyze).toHaveBeenCalledTimes(1);
  expect(
    await f.repository.findCachedSentiment(job?.newsId ?? '', 'test-model', 'v1'),
  ).toMatchObject({ score: 0.5, confidence: 0.8 });
});

test('A different prompt version creates a separate cached result', async () => {
  const f = await fixture();

  await f.collect(payload);
  const job = f.enqueueAnalyze.mock.calls[0]?.[0];

  await f.handleAnalyze(job);
  const v2 = createNewsAnalyzeHandler({
    repository: f.repository,
    sentimentAnalyzer: {
      ...f.analyzer,
      promptVersion: 'v2',
      analyze: async (input) => ({ ...(await f.analyzer.analyze(input)), promptVersion: 'v2' }),
    },
  });

  expect(await v2({ ...job, promptVersion: 'v2' })).toEqual({ status: 'analyzed' });
  expect(f.analyze).toHaveBeenCalledTimes(2);
  const result = await pool.query(
    'SELECT prompt_version FROM news_sentiments WHERE news_id = $1 ORDER BY prompt_version',
    [job?.newsId],
  );

  expect(result.rows).toEqual([{ prompt_version: 'v1' }, { prompt_version: 'v2' }]);
});

test('Analyzer errors preserve articles and write no sentiment', async () => {
  const f = await fixture();

  await f.collect(payload);
  const job = f.enqueueAnalyze.mock.calls[0]?.[0];

  f.analyze.mockRejectedValue(new Error('SENTIMENT_INVALID_RESPONSE'));
  await expect(f.handleAnalyze(job)).rejects.toThrow('SENTIMENT_INVALID_RESPONSE');
  expect(await f.repository.findArticleById(job?.newsId ?? '')).not.toBeNull();
  const result = await pool.query(
    'SELECT count(*)::int AS count FROM news_sentiments WHERE news_id = $1',
    [job?.newsId],
  );

  expect(result.rows).toEqual([{ count: 0 }]);
});

test('Analyze reports a missing article without calling the analyzer', async () => {
  const f = await fixture();

  expect(
    await f.handleAnalyze({
      newsId: randomUUID(),
      model: 'test-model',
      promptVersion: 'v1',
      requestedAt,
    }),
  ).toEqual({ status: 'missing_article' });
  expect(f.analyze).not.toHaveBeenCalled();
});

test('BullMQ stores jobs and creates and removes a recurring scheduler', async () => {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');

  url.pathname = '/14';
  const redisUrl = url.toString();
  const queue = createWorkerBullMqNewsQueue({ redisUrl, logger: pino({ level: 'silent' }) });
  const connection = parseRedisConnectionOptions(redisUrl, 'producer');
  const collectQueue = new Queue('news.collect', { connection });
  const analyzeQueue = new Queue('news.analyze', { connection });

  try {
    await queue.start();
    const collect = await queue.enqueueCollect(payload);
    const analyze = await queue.enqueueAnalyze({
      newsId: randomUUID(),
      model: 'test-model',
      promptVersion: 'v1',
      requestedAt,
    });

    expect(collect.jobId).not.toBe('');
    expect(analyze.jobId).not.toBe('');
    const newsId = randomUUID();
    const firstVersion = await queue.enqueueAnalyze({
      newsId,
      model: 'a-b',
      promptVersion: 'c',
      requestedAt,
    });
    const secondVersion = await queue.enqueueAnalyze({
      newsId,
      model: 'a',
      promptVersion: 'b-c',
      requestedAt,
    });

    const repeatVersion = await queue.enqueueAnalyze({
      newsId,
      model: 'a-b',
      promptVersion: 'c',
      requestedAt,
    });

    expect(new Set([firstVersion.jobId, secondVersion.jobId, repeatVersion.jobId]).size).toBe(2);
    expect((await collectQueue.getJob(collect.jobId))?.data).toEqual(payload);
    expect((await collectQueue.getJob(collect.jobId))?.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
    });
    expect((await analyzeQueue.getJob(analyze.jobId))?.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
    });
    await queue.scheduleRecurringCollect({ sourceKey, intervalMinutes: 5 });
    expect(await collectQueue.getJobScheduler(`news-collect-${sourceKey}`)).toMatchObject({
      every: 300000,
    });
    await queue.removeRecurringCollect(sourceKey);
    expect(await collectQueue.getJobScheduler(`news-collect-${sourceKey}`)).toBeUndefined();
    await collectQueue.remove(collect.jobId);
    await analyzeQueue.remove(analyze.jobId);
  } finally {
    await queue.removeRecurringCollect(sourceKey);
    await collectQueue.obliterate({ force: true });
    await analyzeQueue.obliterate({ force: true });
    await Promise.all([queue.stop(), collectQueue.close(), analyzeQueue.close()]);
  }
}, 30_000);

test('Redis outage leaves Backtest and Search startup running and allows shutdown', async () => {
  const packageManager = process.env.npm_execpath;

  if (!packageManager) throw new Error('Run the pipeline tests through pnpm.');
  const nativePackageManager = packageManager.endsWith('.exe');

  for (const workspace of ['engine', 'worker']) {
    await promisify(execFile)(
      nativePackageManager ? packageManager : process.execPath,
      [
        ...(nativePackageManager ? [] : [packageManager]),
        '--filter',
        `@crypto-force/${workspace}`,
        'build',
      ],
      { cwd: new URL('../../../', import.meta.url) },
    );
  }
  const server = createServer();

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('The test port is unavailable.');
  const redisUrl = `redis://127.0.0.1:${address.port}`;

  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  const entry = new URL('../dist/index.js', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '-e',
      `process.on('message', () => process.emit('SIGTERM', 'SIGTERM')); void import(${JSON.stringify(entry)});`,
    ],
    {
      cwd: new URL('../', import.meta.url),
      env: {
        ...process.env,
        DATABASE_URL: testDatabaseUrl,
        REDIS_URL: redisUrl,
        NODE_ENV: 'test',
        LOG_LEVEL: 'info',
        SEARCH_WORKER_CONCURRENCY: '1',
        BACKTEST_WORKER_CONCURRENCY: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  let output = '';

  if (!child.stdout || !child.stderr) throw new Error('The worker output streams are unavailable.');
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    output += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    output += chunk;
  });

  try {
    await expect
      .poll(() => output, { timeout: 30_000 })
      .toContain('The News worker connection failed.');
    expect(output).toContain('The worker started.');
    expect(output).toContain('The Search worker started.');
    expect(child.exitCode).toBeNull();
    child.send('shutdown');
    await expect.poll(() => child.exitCode, { timeout: 30_000 }).toBe(0);
  } finally {
    if (child.exitCode === null) {
      const closed = new Promise<void>((resolve) => {
        child.once('close', () => {
          resolve();
        });
      });

      child.kill();
      await closed;
    }
  }
}, 90_000);

test.each([
  ['producer', { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 3000 }],
  ['worker', { maxRetriesPerRequest: null }],
] as const)('Redis %s connections preserve TLS, credentials, and database', (mode, expected) => {
  expect(
    parseRedisConnectionOptions('rediss://news%40user:p%3Ass@localhost:6380/4', mode),
  ).toMatchObject({
    host: 'localhost',
    port: 6380,
    db: 4,
    username: 'news@user',
    password: 'p:ss',
    tls: {},
    ...expected,
  });
});

test('a failed analysis can run again after the provider recovers', async () => {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');

  url.pathname = '/14';
  const redisUrl = url.toString();
  const queue = createWorkerBullMqNewsQueue({ redisUrl, logger: pino({ level: 'silent' }) });
  const analyzeQueue = new Queue('news.analyze', {
    connection: parseRedisConnectionOptions(redisUrl, 'producer'),
  });
  let unavailable = true;
  const worker = new Worker(
    'news.analyze',
    () =>
      unavailable
        ? Promise.reject(new Error('The provider is unavailable.'))
        : Promise.resolve({ status: 'analyzed' }),
    { connection: parseRedisConnectionOptions(redisUrl, 'worker') },
  );

  try {
    await queue.start();
    const payload = { newsId: randomUUID(), model: 'test-model', promptVersion: 'v1', requestedAt };
    const first = await queue.enqueueAnalyze(payload);

    await expect
      .poll(async () => (await analyzeQueue.getJob(first.jobId))?.getState(), { timeout: 30_000 })
      .toBe('failed');
    unavailable = false;
    await queue.enqueueAnalyze(payload);

    expect(await analyzeQueue.getJobs(['waiting', 'active', 'completed', 'failed'])).toHaveLength(
      1,
    );
    await expect
      .poll(async () => (await analyzeQueue.getJob(first.jobId))?.getState(), { timeout: 30_000 })
      .toBe('completed');
    expect((await analyzeQueue.getJob(first.jobId))?.returnvalue).toEqual({ status: 'analyzed' });
  } finally {
    await worker.close();
    await analyzeQueue.obliterate({ force: true });
    await Promise.all([queue.stop(), analyzeQueue.close()]);
  }
}, 60_000);

test('analysis failure returns the stored article to the collect handoff', async () => {
  const f = await fixture();
  const article = item();

  f.fetchLatest.mockResolvedValue([article]);
  await f.collect(payload);
  const job = f.enqueueAnalyze.mock.calls[0]?.[0];

  if (!job) throw new Error('The analysis job is absent.');
  f.analyze.mockRejectedValueOnce(new Error('The provider is unavailable.'));
  await expect(f.handleAnalyze(job)).rejects.toThrow('The provider is unavailable.');
  f.fetchLatest.mockResolvedValue([]);
  await f.collect(payload);
  expect(f.enqueueAnalyze).toHaveBeenCalledTimes(2);
  expect(f.enqueueAnalyze.mock.calls[1]?.[0].newsId).toBe(job.newsId);
  await f.handleAnalyze(job);
  expect(await f.repository.findCachedSentiment(job.newsId, 'test-model', 'v1')).toMatchObject({
    sentiment: 'positive',
  });
});
