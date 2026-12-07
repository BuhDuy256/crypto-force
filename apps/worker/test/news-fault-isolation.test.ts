// Tests that News provider, River AI, and Redis faults stay inside the News pipeline and never
// stop a Backtest run.
// Runs on the isolated PostgreSQL database `_worker_news_fault_test`, built from the API SQL
// migrations. Provider and analyzer tests use local HTTP stubs; the process test starts the built
// Worker with a local candle stub and an unreachable local Redis port.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-fault-isolation.test.ts
// Expected results: Task 13 in docs/build/feat/news/implementation/plan/.
// Failure-first evidence: without `recordSourceFailure`, the source health stays `ok` after an
// HTTP 500; without the analyzer error path, a failed call reports `analyzed` instead of an error.
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import type {
  ExecutableStrategyDefinition,
  NewsProvider,
  NewsQueue,
  RawNewsItem,
} from '@crypto-force/shared';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { createNewsCollectHandler } from '../src/jobs/news-collect.handler';
import { createNewsAnalyzeHandler } from '../src/jobs/news-analyze.handler';
import { createRiverSentimentAnalyzer } from '../src/news/river-sentiment-analyzer';
import { createRssNewsProvider } from '../src/news/rss-news-provider';
import { createWorkerNewsRepository } from '../src/repositories/worker-news.repository';

process.loadEnvFile(new URL('../../../.env', import.meta.url));
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is absent.');
const testUrl = new URL(databaseUrl);

testUrl.pathname = `${new URL(databaseUrl).pathname}_worker_news_fault_test`;
const testDatabaseUrl = testUrl.toString();
const pool = new pg.Pool({ connectionString: testDatabaseUrl });
const repository = createWorkerNewsRepository(pool);
const sourceKey = 'coindesk-rss';
const requestedAt = '2026-12-07T09:00:00.000Z';
const model = 'river-test-model';
const promptVersion = 'news-sentiment-v1';
const definition: ExecutableStrategyDefinition = {
  kind: 'ma_crossover',
  maType: 'ema',
  fastPeriod: 5,
  slowPeriod: 15,
  signalMode: 'crossover',
  allowShort: false,
  stopLossPercent: null,
  takeProfitPercent: null,
};

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: databaseUrl });
  const name = `"${testUrl.pathname.slice(1).replaceAll('"', '""')}"`;

  await admin.connect();

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const folder = new URL('../../api/drizzle/', import.meta.url);

  for (const file of readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    await pool.query(readFileSync(new URL(file, folder), 'utf8'));
  }
  await repository.ensureDefaultSources();
}, 60_000);

beforeEach(async () => {
  await pool.query('DELETE FROM news_articles');
  await pool.query(
    "UPDATE news_sources SET enabled = true, consecutive_failures = 0, health_status = 'ok' WHERE source_key = $1",
    [sourceKey],
  );
});

afterAll(async () => {
  await pool.end();
});

async function startLocalServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createHttpServer(handler);

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('The local stub has no TCP address.');

  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

function rssFeed(link: string) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0"><channel><title>Local fault feed</title>',
    '<link>https://example.test/feed</link><description>Local feed</description>',
    '<item><title>Bitcoin demand rises</title>',
    `<link>${link}</link>`,
    '<description>BTC demand rises.</description>',
    '<pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate>',
    `<guid>${link}</guid></item></channel></rss>`,
  ].join('');
}

function storedItem(): RawNewsItem {
  const id = randomUUID();

  return {
    sourceKey,
    canonicalUrl: `https://example.test/stored-${id}`,
    rawPayloadHash: id,
    title: 'Bitcoin demand stays high',
    summary: 'BTC demand stays high.',
    content: 'Bitcoin demand stays high.',
    asset: 'BTC',
    publishedAt: requestedAt,
  };
}

function stubQueue(): NewsQueue {
  return {
    start: () => Promise.resolve(),
    stop: () => Promise.resolve(),
    enqueueCollect: () => Promise.resolve({ jobId: 'collect-stub' }),
    enqueueAnalyze: () => Promise.resolve({ jobId: 'analyze-stub' }),
    scheduleRecurringCollect: () => Promise.resolve(),
    removeRecurringCollect: () => Promise.resolve(),
  };
}

async function sourceHealth() {
  const result = await pool.query<{ consecutive_failures: number; health_status: string }>(
    'SELECT consecutive_failures, health_status FROM news_sources WHERE source_key = $1',
    [sourceKey],
  );

  return result.rows[0];
}

async function articleCount() {
  const result = await pool.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM news_articles',
  );

  return result.rows[0]?.count;
}

async function seedArticle() {
  const source = await repository.findSourceByKey(sourceKey);

  if (!source) throw new Error('The default News source is absent.');
  const newsId = await repository.insertArticleIfNew(source.id, storedItem());

  if (!newsId) throw new Error('The stored News article was not inserted.');

  return newsId;
}

test('News provider HTTP 500 and timeout keep source health, then recovery stores the new article', async () => {
  const source = await repository.findSourceByKey(sourceKey);

  if (!source) throw new Error('The default News source is absent.');
  await repository.insertArticleIfNew(source.id, storedItem());
  let attempts = 0;
  const rss = await startLocalServer((_request, response) => {
    attempts += 1;

    if (attempts === 1) {
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end('The source failed.');

      return;
    }

    if (attempts === 2) return;
    response.writeHead(200, { 'content-type': 'application/rss+xml' });
    response.end(rssFeed(`${rss.url}/recovered.xml`));
  });

  try {
    const provider: NewsProvider = createRssNewsProvider({
      sourceKey,
      feedUrl: `${rss.url}/feed.xml`,
      timeoutMs: 150,
    });
    const collect = createNewsCollectHandler({
      repository,
      providers: new Map([[sourceKey, provider]]),
      newsQueue: stubQueue(),
      model,
      promptVersion,
    });
    const payload = { sourceKey, triggeredBy: 'manual' as const, requestedAt };

    await expect(collect(payload)).rejects.toThrow();
    expect(await sourceHealth()).toEqual({ consecutive_failures: 1, health_status: 'degraded' });
    expect(await articleCount()).toBe(1);
    await expect(collect(payload)).rejects.toThrow();
    expect(await sourceHealth()).toEqual({ consecutive_failures: 2, health_status: 'degraded' });
    expect(await articleCount()).toBe(1);
    expect(attempts).toBe(2);
    expect(await collect(payload)).toEqual({
      insertedCount: 1,
      duplicateCount: 0,
      skippedDisabled: false,
    });
    expect(attempts).toBe(3);
    expect(await sourceHealth()).toEqual({ consecutive_failures: 0, health_status: 'ok' });
    expect(await articleCount()).toBe(2);
  } finally {
    await rss.close();
  }
}, 30_000);

test('River AI HTTP 429, HTTP 500, and malformed JSON never save a sentiment', async () => {
  const newsId = await seedArticle();
  let mode: 'http_429' | 'http_500' | 'invalid_json' | 'valid' = 'http_429';
  const river = await startLocalServer((_request, response) => {
    if (mode === 'http_429') {
      response.writeHead(429, { 'content-type': 'application/json' });
      response.end('{}');

      return;
    }

    if (mode === 'http_500') {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{}');

      return;
    }

    if (mode === 'invalid_json') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('not-json');

      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                sentiment: 'negative',
                score: -0.6,
                confidence: 0.9,
                eventType: 'regulation',
                summary: 'Regulators acted.',
              }),
            },
          },
        ],
      }),
    );
  });

  try {
    const sentimentAnalyzer = createRiverSentimentAnalyzer({
      apiKey: 'local-test-key',
      baseUrl: river.url,
      model,
      promptVersion,
      timeoutMs: 5_000,
    });
    const analyze = createNewsAnalyzeHandler({ repository, sentimentAnalyzer });
    const job = { newsId, model, promptVersion, requestedAt };

    mode = 'http_429';
    await expect(analyze(job)).rejects.toThrow('The sentiment provider is unavailable.');
    mode = 'http_500';
    await expect(analyze(job)).rejects.toThrow('The sentiment provider is unavailable.');
    mode = 'invalid_json';
    await expect(analyze(job)).rejects.toThrow('The sentiment response is invalid.');
    const empty = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM news_sentiments WHERE news_id = $1',
      [newsId],
    );

    expect(empty.rows[0]?.count).toBe(0);
    expect(await repository.findArticleById(newsId)).not.toBeNull();
    mode = 'valid';
    expect(await analyze(job)).toEqual({ status: 'analyzed' });
    const stored = await pool.query<{ model: string; prompt_version: string; sentiment: string }>(
      'SELECT model, prompt_version, sentiment FROM news_sentiments WHERE news_id = $1',
      [newsId],
    );

    expect(stored.rows).toEqual([
      { model: 'river-test-model', prompt_version: 'news-sentiment-v1', sentiment: 'negative' },
    ]);
  } finally {
    await river.close();
  }
}, 30_000);

test('Backtest pg-boss job completes in the real Worker process while Redis is unreachable', async () => {
  const packageManager = process.env.npm_execpath;

  if (!packageManager) throw new Error('Run the test through pnpm.');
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
  const reservation = createTcpServer();

  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const reservedAddress = reservation.address();

  if (!reservedAddress || typeof reservedAddress === 'string')
    throw new Error('The Redis port reservation has no TCP address.');
  await new Promise<void>((resolve, reject) => {
    reservation.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  const redisUrl = `redis://127.0.0.1:${String(reservedAddress.port)}/14`;
  const entry = new URL('../dist/index.js', import.meta.url).href;
  const script = `
const http = require('node:http');
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname !== '/api/v3/klines') {
    response.writeHead(404);
    response.end();
    return;
  }
  const start = Number(url.searchParams.get('startTime'));
  const end = Number(url.searchParams.get('endTime'));
  const limit = Number(url.searchParams.get('limit'));
  const rows = [];
  for (let time = start; time <= end && rows.length < limit; time += 3600000) {
    const step = Math.round((time - start) / 3600000);
    const close = 100 + Math.sin(step / 6) * 6 + step * 0.05;
    rows.push([time, String(close), String(close + 1), String(close - 1), String(close), '10', time + 3599999, '0', 1, '0', '0', '0']);
  }
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(rows));
});
server.listen(0, '127.0.0.1', () => {
  const origin = 'http://127.0.0.1:' + server.address().port;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (href.indexOf('https://api.binance.com/api/v3/klines') === 0) {
      return realFetch(origin + '/api/v3/klines' + new URL(href).search, init);
    }
    return realFetch(input, init);
  };
  process.on('message', () => process.emit('SIGTERM', 'SIGTERM'));
  void import(${JSON.stringify(entry)});
});
`;
  const child = spawn(process.execPath, ['-e', script], {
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
  });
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
      .poll(() => output, { timeout: 60_000, interval: 100 })
      .toContain('The News worker connection failed.');
    await expect
      .poll(() => output, { timeout: 60_000, interval: 100 })
      .toContain('The worker started.');
    expect(child.exitCode).toBeNull();
    const userId = randomUUID();
    const runId = randomUUID();

    await pool.query(
      'INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2) ON CONFLICT DO NOTHING',
      [userId, `${userId}@example.test`],
    );
    await pool.query(
      `INSERT INTO backtest_runs
      (id, user_id, run_number, origin, status, progress_percent, strategy_id, strategy_origin,
       strategy_name_snapshot, strategy_version_snapshot, strategy_kind_snapshot, rules_snapshot,
       executable_definition_snapshot, engine_version, pair, timeframe, from_date, to_date,
       capital_usd, fee_percent, slippage_bps, started_at, last_heartbeat_at)
      VALUES ($1, $2, (SELECT COALESCE(MAX(run_number), 0) + 1 FROM backtest_runs WHERE user_id = $2),
       'manual', 'running', 0, NULL, 'unsaved', 'Fault isolation run', 'unsaved', 'strategy',
       '["LONG when EMA(5) crosses above EMA(15)"]', $3::jsonb, '1.0.0', 'BTCUSDT', '1h',
       '2026-01-01', '2026-01-02', 10000, 0.1, 5, now(), now())`,
      [runId, userId, JSON.stringify(definition)],
    );
    const boss = new PgBoss(testDatabaseUrl);

    await boss.start();

    try {
      const jobId = await boss.send('backtest.manual', {
        runId,
        userId,
        origin: 'manual',
        enqueuedAt: new Date().toISOString(),
      });

      expect(jobId).toBeTruthy();

      await expect
        .poll(
          async () => {
            const result = await pool.query<{ status: string; progress_percent: number }>(
              'SELECT status, progress_percent FROM backtest_runs WHERE id = $1',
              [runId],
            );

            return result.rows[0];
          },
          { timeout: 120_000, interval: 500 },
        )
        .toMatchObject({ status: 'completed', progress_percent: 100 });
    } finally {
      await boss.stop({ graceful: false });
    }
    expect(child.exitCode).toBeNull();
    expect(output).not.toContain('The News workers could not start.');
    child.send('shutdown');
    await expect.poll(() => child.exitCode, { timeout: 60_000 }).toBe(0);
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
}, 300_000);
