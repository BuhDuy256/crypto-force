// Measures the URL dedup skip rate, the sentiment cache hit rate, and the prompt-version history
// on the real Collect and Analyze handlers.
// Runs on the isolated PostgreSQL database `_worker_news_metrics_test`, built from the API SQL
// migrations. The RSS feed and the River AI responses come from local HTTP stubs, so no external
// call leaves the host.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-cv-metrics.test.ts
// Expected results: Task 14 in docs/build/feat/news/implementation/plan/.
// Failure-first evidence: an RSS stub that answered HTTP 500 made the collect call reject with no
// stored article; a River stub that answered HTTP 429 made the analyze call reject with no stored
// sentiment.
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { NewsAnalyzeJobPayload, NewsQueue } from '@crypto-force/shared';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import pg from 'pg';
import { createNewsCollectHandler } from '../src/jobs/news-collect.handler';
import { createNewsAnalyzeHandler } from '../src/jobs/news-analyze.handler';
import { createRiverSentimentAnalyzer } from '../src/news/river-sentiment-analyzer';
import { createRssNewsProvider } from '../src/news/rss-news-provider';
import { createWorkerNewsRepository } from '../src/repositories/worker-news.repository';

process.loadEnvFile(new URL('../../../.env', import.meta.url));
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is absent.');
const testUrl = new URL(databaseUrl);

testUrl.pathname = `${new URL(databaseUrl).pathname}_worker_news_metrics_test`;
const pool = new pg.Pool({ connectionString: testUrl.toString() });
const repository = createWorkerNewsRepository(pool);
const sourceKey = 'coindesk-rss';
const requestedAt = '2026-12-07T11:00:00.000Z';
const model = 'test-model';

const articles = [
  { title: 'Bitcoin ETF inflows reach a weekly record', asset: 'BTC' },
  { title: 'Bitcoin miners add hashrate', asset: 'BTC' },
  { title: 'Bitcoin volatility falls to a monthly low', asset: 'BTC' },
  { title: 'Ethereum staking queue shortens', asset: 'ETH' },
  { title: 'Ethereum layer two fees drop', asset: 'ETH' },
  { title: 'Ethereum developers ship a new testnet', asset: 'ETH' },
  { title: 'Solana validators approve an upgrade', asset: 'SOL' },
  { title: 'Solana payment volume grows', asset: 'SOL' },
  { title: 'Solana network latency improves', asset: 'SOL' },
  { title: 'Bitcoin treasury companies expand holdings', asset: 'BTC' },
];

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

function rssFeed(urlSuffix: string) {
  const items = articles
    .map(
      (article, index) =>
        `<item><title>${article.title}</title>` +
        `<link>https://example.test/article-${String(index + 1)}${urlSuffix}</link>` +
        `<description>${article.asset} market update.</description>` +
        `<pubDate>Mon, 07 Dec 2026 ${String(8 + (index % 10)).padStart(2, '0')}:00:00 GMT</pubDate>` +
        `<guid>metrics-${String(index + 1)}</guid></item>`,
    )
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<rss version="2.0"><channel><title>Metrics feed</title>' +
    '<link>https://example.test/feed</link><description>Metrics feed</description>' +
    `${items}</channel></rss>`
  );
}

test('measures URL dedup skip rate, sentiment cache hit rate, and prompt-version traceability', async () => {
  let feed = rssFeed('');
  let rssStatus = 200;
  let riverCalls = 0;
  let riverStatus = 200;
  const rss = await startLocalServer((_request, response) => {
    response.writeHead(rssStatus, { 'content-type': 'application/rss+xml' });
    response.end(feed);
  });
  const river = await startLocalServer((_request, response) => {
    riverCalls += 1;

    if (riverStatus !== 200) {
      response.writeHead(riverStatus, { 'content-type': 'application/json' });
      response.end('{}');

      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                sentiment: 'positive',
                score: 0.4,
                confidence: 0.8,
                eventType: 'market_trend',
                summary: 'Demand rose.',
              }),
            },
          },
        ],
      }),
    );
  });

  try {
    const analysisJobs: NewsAnalyzeJobPayload[] = [];
    const queue: NewsQueue = {
      start: () => Promise.resolve(),
      stop: () => Promise.resolve(),
      enqueueCollect: () => Promise.resolve({ jobId: 'collect-stub' }),
      enqueueAnalyze: (payload) => {
        analysisJobs.push(payload);

        return Promise.resolve({ jobId: payload.newsId });
      },
      scheduleRecurringCollect: () => Promise.resolve(),
      removeRecurringCollect: () => Promise.resolve(),
    };
    const collect = createNewsCollectHandler({
      repository,
      providers: new Map([
        [sourceKey, createRssNewsProvider({ sourceKey, feedUrl: `${rss.url}/feed.xml` })],
      ]),
      newsQueue: queue,
      model,
      promptVersion: 'v1',
    });
    const payload = { sourceKey, triggeredBy: 'manual' as const, requestedAt };
    const analyzeV1 = createNewsAnalyzeHandler({
      repository,
      sentimentAnalyzer: createRiverSentimentAnalyzer({
        apiKey: 'local-test-key',
        baseUrl: river.url,
        model,
        promptVersion: 'v1',
      }),
    });
    const analyzeV2 = createNewsAnalyzeHandler({
      repository,
      sentimentAnalyzer: createRiverSentimentAnalyzer({
        apiKey: 'local-test-key',
        baseUrl: river.url,
        model,
        promptVersion: 'v2',
      }),
    });

    rssStatus = 500;
    await expect(collect(payload)).rejects.toThrow('The news source returned an HTTP error.');
    const empty = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM news_articles',
    );

    expect(empty.rows[0]?.count).toBe(0);
    rssStatus = 200;

    const pass1 = await collect(payload);

    expect(pass1).toEqual({ insertedCount: 10, duplicateCount: 0, skippedDisabled: false });
    expect(analysisJobs).toHaveLength(10);

    const pass1Results = [];

    for (const job of analysisJobs) pass1Results.push(await analyzeV1(job));
    expect(pass1Results.filter((result) => result.status === 'cache_hit')).toHaveLength(0);
    expect(pass1Results.filter((result) => result.status === 'analyzed')).toHaveLength(10);
    expect(riverCalls).toBe(10);

    feed = rssFeed('?utm_source=rss');
    const pass2 = await collect(payload);

    expect(pass2).toEqual({ insertedCount: 0, duplicateCount: 10, skippedDisabled: false });
    expect(analysisJobs).toHaveLength(10);

    const pass3Results = [];

    for (const job of analysisJobs) pass3Results.push(await analyzeV1(job));
    expect(pass3Results.filter((result) => result.status === 'cache_hit')).toHaveLength(10);
    expect(riverCalls).toBe(10);

    const pass4Results = [];

    for (const job of analysisJobs)
      pass4Results.push(await analyzeV2({ ...job, promptVersion: 'v2' }));
    expect(pass4Results.filter((result) => result.status === 'analyzed')).toHaveLength(10);
    expect(riverCalls).toBe(20);

    const stored = await pool.query<{ model: string; prompt_version: string; count: number }>(
      `SELECT model, prompt_version, count(*)::int AS count
      FROM news_sentiments GROUP BY model, prompt_version ORDER BY prompt_version`,
    );

    expect(stored.rows).toEqual([
      { model, prompt_version: 'v1', count: 10 },
      { model, prompt_version: 'v2', count: 10 },
    ]);
    const articleCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM news_articles',
    );

    expect(articleCount.rows[0]?.count).toBe(10);

    const firstJob = analysisJobs[0];

    if (!firstJob) throw new Error('The collected analysis job is absent.');
    const analyzeV3 = createNewsAnalyzeHandler({
      repository,
      sentimentAnalyzer: createRiverSentimentAnalyzer({
        apiKey: 'local-test-key',
        baseUrl: river.url,
        model,
        promptVersion: 'v3',
      }),
    });

    riverStatus = 429;
    await expect(analyzeV3({ ...firstJob, promptVersion: 'v3' })).rejects.toThrow(
      'The sentiment provider is unavailable.',
    );
    const afterFault = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM news_sentiments',
    );

    expect(afterFault.rows[0]?.count).toBe(20);
  } finally {
    await rss.close();
    await river.close();
  }
}, 30_000);
