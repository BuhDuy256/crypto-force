// Proves that a new NewsProvider adapter runs through the unchanged Collect, Store, and Analyze
// pipeline and stores two articles with two sentiments.
// Runs on the isolated PostgreSQL database `_worker_news_ext_test`, built from the API SQL
// migrations. The Reddit listing JSON and the River AI responses come from local HTTP stubs, so no
// external call leaves the host.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-provider-extensibility.test.ts
// Expected results: Task 14 in docs/build/feat/news/implementation/plan/.
// Failure-first evidence: before `createRedditJsonNewsProvider` existed, both tests failed on a
// missing module. An HTTP 500 from the listing stub rejects the collect call and stores no article.
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import {
  rawNewsItemSchema,
  type NewsAnalyzeJobPayload,
  type NewsQueue,
  type RawNewsItem,
} from '@crypto-force/shared';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import pg from 'pg';
import { createNewsCollectHandler } from '../src/jobs/news-collect.handler';
import { createNewsAnalyzeHandler } from '../src/jobs/news-analyze.handler';
import { createRedditJsonNewsProvider } from '../src/news/reddit-json-news-provider';
import { createRiverSentimentAnalyzer } from '../src/news/river-sentiment-analyzer';
import { createWorkerNewsRepository } from '../src/repositories/worker-news.repository';

process.loadEnvFile(new URL('../../../.env', import.meta.url));
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is absent.');
const testUrl = new URL(databaseUrl);

testUrl.pathname = `${new URL(databaseUrl).pathname}_worker_news_ext_test`;
const pool = new pg.Pool({ connectionString: testUrl.toString() });
const repository = createWorkerNewsRepository(pool);
const sourceKey = 'reddit-crypto-json';
const requestedAt = '2026-12-07T10:00:00.000Z';
const model = 'river-news-model';
const promptVersion = 'news-sentiment-v1';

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
}, 60_000);

beforeEach(async () => {
  await pool.query('DELETE FROM news_sources');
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

function redditListing(children: readonly Record<string, unknown>[]) {
  return { data: { children: children.map((data) => ({ data })) } };
}

function listingServer(children: readonly Record<string, unknown>[]) {
  return startLocalServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(redditListing(children)));
  });
}

test('createRedditJsonNewsProvider parses Reddit listing JSON into valid RawNewsItem rows', async () => {
  const reddit = await listingServer([
    {
      id: 'btc-1',
      title: 'Bitcoin ETF inflows hit a record',
      selftext: '<p>BTC demand rose.</p>',
      url: 'https://example.test/btc-etf-inflows?utm_source=reddit&utm_medium=social',
      permalink: '/r/CryptoCurrency/comments/btc1/bitcoin_etf_inflows/',
      created_utc: 1_765_000_000,
    },
    {
      id: 'eth-1',
      title: 'Ethereum upgrade ships on mainnet',
      selftext: 'ETH validators updated.',
      permalink: '/r/ethereum/comments/eth1/ethereum_upgrade/?utm_medium=social&ref=feed',
      created_utc: 1_765_000_600,
    },
    {
      id: 'off-1',
      title: 'Weekend weather forecast',
      selftext: 'Sunny and warm.',
      url: 'https://example.test/weather',
      permalink: '/r/weather/comments/off1/weekend/',
      created_utc: 1_765_001_200,
    },
  ]);

  try {
    const provider = createRedditJsonNewsProvider({
      sourceKey,
      feedUrl: `${reddit.url}/r/CryptoCurrency/new.json`,
    });

    expect(provider.sourceType).toBe('json_api');
    const rows: RawNewsItem[] = await provider.fetchLatest({});

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => rawNewsItemSchema.safeParse(row).success)).toEqual([true, true]);
    expect(rows.map((row) => row.asset)).toEqual(['BTC', 'ETH']);
    expect(rows.map((row) => row.externalId)).toEqual(['btc-1', 'eth-1']);
    expect(rows.map((row) => row.canonicalUrl)).toEqual([
      'https://example.test/btc-etf-inflows',
      'https://www.reddit.com/r/ethereum/comments/eth1/ethereum_upgrade',
    ]);
    expect(rows.map((row) => row.publishedAt)).toEqual([
      '2025-12-06T05:46:40.000Z',
      '2025-12-06T05:56:40.000Z',
    ]);
    expect(rows[0]?.summary).toBe('BTC demand rose.');
    expect(rows[0]?.rawPayloadHash).toMatch(/^[a-f0-9]{64}$/);
  } finally {
    await reddit.close();
  }
});

test('new NewsProvider runs through unmodified Collect, Store, and Analyze pipeline', async () => {
  let listingStatus = 200;
  const reddit = await startLocalServer((_request, response) => {
    response.writeHead(listingStatus, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify(
        redditListing([
          {
            id: 'btc-1',
            title: 'Bitcoin ETF inflows hit a record',
            selftext: 'BTC demand rose.',
            url: 'https://example.test/btc-etf-inflows',
            permalink: '/r/CryptoCurrency/comments/btc1/bitcoin_etf_inflows/',
            created_utc: 1_765_000_000,
          },
          {
            id: 'eth-1',
            title: 'Ethereum upgrade ships on mainnet',
            selftext: 'ETH validators updated.',
            url: 'https://example.test/eth-upgrade',
            permalink: '/r/ethereum/comments/eth1/ethereum_upgrade/',
            created_utc: 1_765_000_600,
          },
        ]),
      ),
    );
  });
  const river = await startLocalServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                sentiment: 'positive',
                score: 0.6,
                confidence: 0.9,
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
    await pool.query(
      `INSERT INTO news_sources (source_key, name, source_type, feed_url, assets_json)
      VALUES ($1, 'Reddit r/CryptoCurrency', 'json_api', $2, '["BTC","ETH","SOL"]')`,
      [sourceKey, `${reddit.url}/r/CryptoCurrency/new.json`],
    );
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
    const provider = createRedditJsonNewsProvider({
      sourceKey,
      feedUrl: `${reddit.url}/r/CryptoCurrency/new.json`,
    });
    const collect = createNewsCollectHandler({
      repository,
      providers: new Map([[sourceKey, provider]]),
      newsQueue: queue,
      model,
      promptVersion,
    });
    const payload = { sourceKey, triggeredBy: 'manual' as const, requestedAt };

    listingStatus = 500;
    await expect(collect(payload)).rejects.toThrow('The news source returned an HTTP error.');
    listingStatus = 200;
    expect(await collect(payload)).toEqual({
      insertedCount: 2,
      duplicateCount: 0,
      skippedDisabled: false,
    });
    expect(analysisJobs).toHaveLength(2);
    const analyze = createNewsAnalyzeHandler({
      repository,
      sentimentAnalyzer: createRiverSentimentAnalyzer({
        apiKey: 'local-test-key',
        baseUrl: river.url,
        model,
        promptVersion,
      }),
    });

    for (const job of analysisJobs) expect(await analyze(job)).toEqual({ status: 'analyzed' });
    const articles = await pool.query<{ count: number; source_type: string }>(
      `SELECT count(*)::int AS count, min(s.source_type) AS source_type
      FROM news_articles a JOIN news_sources s ON s.id = a.source_id`,
    );

    expect(articles.rows[0]).toEqual({ count: 2, source_type: 'json_api' });
    const sentiments = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM news_sentiments WHERE model = $1 AND prompt_version = $2',
      [model, promptVersion],
    );

    expect(sentiments.rows[0]?.count).toBe(2);
  } finally {
    await reddit.close();
    await river.close();
  }
}, 30_000);
