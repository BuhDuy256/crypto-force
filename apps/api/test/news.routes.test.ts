// Tests authenticated News HTTP routes with real Express, Better Auth, service, and PostgreSQL.
// Run: pnpm --filter @crypto-force/api exec vitest run test/news.routes.test.ts
// Expected results come from the Task 7 endpoint contract and docs/UCs/news.md.
// The queue double records jobs and schedules because no worker runs here.
// Its rejection mode checks safe queue errors and readable stored news.
// Missing route wiring caused all 17 tests to fail with HTTP 404.
// Forced queue rejection made the crawl lifecycle test fail with HTTP 503.
// A missing settings reset made the queue failure test read the previous interval.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import {
  newsArticleSchema,
  newsCrawlConfigSchema,
  newsFeedResponseSchema,
  newsSentimentSummary24hSchema,
  newsSourceItemSchema,
  newsSourcesResponseSchema,
  startCrawlResponseSchema,
  type NewsQueue,
} from '@crypto-force/shared';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app';
import {
  newsArticles,
  newsCrawlSettings,
  newsSentiments,
  newsSources,
} from '../src/database/schema/news';
import type { MarketDataProvider } from '../src/providers/market-data/market-data-provider';
import { createNewsRepository } from '../src/repositories/news.repository';
import { createNewsService } from '../src/services/news.service';
import {
  createHarness,
  createIpPool,
  createVerifiedAccount,
  db,
  pool,
  type Account,
} from './support/harness';

const fetchLoopback = globalThis.fetch;
const h = createHarness();
const freshIp = createIpPool(97);
const now = new Date('2026-12-06T12:00:00.000Z');
const sourceId = '00000000-0000-4000-8000-000000000001';
const articleId = '00000000-0000-4000-8000-000000000002';
const repository = createNewsRepository(db);
const provider: MarketDataProvider = {
  getCandles: () => Promise.reject(new Error('Market Data is outside this test.')),
  getSummary: () => Promise.reject(new Error('Market Data is outside this test.')),
};
let account: Account;
let otherAccount: Account;
let server: Server;
let origin: string;
let rejectQueue = false;
const jobs: string[] = [];
const schedules = new Map<string, number>();

function checkQueue() {
  if (rejectQueue) throw new Error('The Redis password is private-test-secret.');
}

const queue: NewsQueue = {
  start: () => Promise.resolve(),
  stop: () => Promise.resolve(),
  async enqueueCollect(payload) {
    await Promise.resolve().then(checkQueue);
    jobs.push(payload.sourceKey);

    return { jobId: `job-${jobs.length}` };
  },
  enqueueAnalyze: () => Promise.resolve({ jobId: 'analysis' }),
  async scheduleRecurringCollect(input) {
    await Promise.resolve().then(checkQueue);
    schedules.set(input.sourceKey, input.intervalMinutes);
  },
  async removeRecurringCollect(key) {
    await Promise.resolve().then(checkQueue);
    schedules.delete(key);
  },
};

async function request(path: string, method = 'GET', body?: unknown, cookie = account.cookie) {
  return fetchLoopback(`${origin}/api${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function json(response: Response, status = 200): Promise<unknown> {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');

  return response.json();
}

beforeAll(async () => {
  account = await createVerifiedAccount(h, freshIp);
  otherAccount = await createVerifiedAccount(h, freshIp);
});

beforeEach(async () => {
  rejectQueue = false;
  jobs.length = 0;
  schedules.clear();
  h.logs.length = 0;
  await db.delete(newsCrawlSettings);
  await db.delete(newsSources);
  await db.insert(newsSources).values({
    id: sourceId,
    sourceKey: 'test-rss',
    name: 'Test RSS',
    sourceType: 'rss',
    feedUrl: 'https://example.com/feed',
    assetsJson: ['BTC', 'ETH'],
  });
  await db.insert(newsArticles).values(
    ['BTC', 'ETH'].map((asset) => {
      const id = asset === 'BTC' ? articleId : randomUUID();

      return {
        id,
        sourceId,
        canonicalUrl: `https://example.com/${id}`,
        contentHash: id,
        asset,
        title: `${asset} news`,
        summary: 'News summary',
        content: 'Article content',
        publishedAt: new Date('2026-12-06T11:00:00.000Z'),
        fetchedAt: now,
      };
    }),
  );
  server = createServer(
    createApp({
      logger: h.logger,
      auth: h.auth,
      authConfig: { google: false },
      marketDataProvider: provider,
      newsService: createNewsService({
        repository,
        newsQueue: queue,
        logger: h.logger,
        now: () => now,
      }),
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('The server has no TCP address.');
  origin = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
});

afterAll(async () => {
  await pool.end();
});

it.each([
  ['GET', '/news/feed'],
  ['GET', '/news/sentiment-summary'],
  ['GET', `/news/articles/${articleId}`],
  ['GET', '/news/sources'],
  ['PATCH', `/news/sources/${sourceId}`],
  ['GET', '/news/crawl-config'],
  ['PUT', '/news/crawl-config'],
  ['POST', '/news/crawl/start'],
  ['POST', '/news/crawl/stop'],
])('requires a session for %s %s', async (method, path) => {
  expect(await json(await request(path, method, undefined, ''), 401)).toMatchObject({
    error: { code: 'UNAUTHENTICATED' },
  });
});

it('returns the BTC feed and article detail with shared response contracts', async () => {
  const feed = newsFeedResponseSchema.parse(
    await json(await request('/news/feed?asset=BTC&sentiment=all&limit=10')),
  );

  expect(feed.items.map((item) => item.id)).toEqual([articleId]);
  const article = newsArticleSchema.parse(await json(await request(`/news/articles/${articleId}`)));

  expect(article).toMatchObject({ id: articleId, asset: 'BTC', title: 'BTC news' });
});

it('rejects invalid feed queries, invalid UUIDs, and absent articles', async () => {
  for (const query of ['asset=DOGE', 'limit=101', 'sentiment=unknown', 'extra=true'])
    expect(await json(await request(`/news/feed?${query}`), 400)).toMatchObject({
      error: { code: 'INVALID_QUERY' },
    });
  expect(await json(await request('/news/articles/invalid'), 400)).toMatchObject({
    error: { code: 'INVALID_BODY' },
  });
  expect(await json(await request(`/news/articles/${randomUUID()}`), 404)).toMatchObject({
    error: { code: 'NEWS_ARTICLE_NOT_FOUND' },
  });
});

it('returns the sentiment summary contract for pending articles and filters by asset when analyzed', async () => {
  const summary = newsSentimentSummary24hSchema.parse(
    await json(await request('/news/sentiment-summary')),
  );

  expect(summary).toMatchObject({ articlesAnalysed: 0, averageConfidence: null });
  const articles = await db.select().from(newsArticles);
  const btcArticle = articles.find((row) => row.asset === 'BTC');
  const ethArticle = articles.find((row) => row.asset === 'ETH');

  if (!btcArticle || !ethArticle) throw new Error('Seeded BTC and ETH articles are missing.');
  await db.insert(newsSentiments).values([
    {
      newsId: btcArticle.id,
      sentiment: 'positive',
      score: '0.8',
      confidence: '0.9',
      eventType: 'market_trend',
      summary: 'BTC positive',
      model: 'test-model',
      promptVersion: 'v1',
      analyzedAt: now,
    },
    {
      newsId: ethArticle.id,
      sentiment: 'negative',
      score: '-0.7',
      confidence: '0.8',
      eventType: 'regulation',
      summary: 'ETH negative',
      model: 'test-model',
      promptVersion: 'v1',
      analyzedAt: now,
    },
  ]);

  const allSummary = newsSentimentSummary24hSchema.parse(
    await json(await request('/news/sentiment-summary')),
  );

  expect(allSummary).toMatchObject({
    articlesAnalysed: 2,
    distribution: { positivePercent: 50, neutralPercent: 0, negativePercent: 50 },
  });

  const btcSummary = newsSentimentSummary24hSchema.parse(
    await json(await request('/news/sentiment-summary?asset=BTC')),
  );

  expect(btcSummary).toMatchObject({
    articlesAnalysed: 1,
    distribution: { positivePercent: 100, neutralPercent: 0, negativePercent: 0 },
  });
  expect(await json(await request('/news/sentiment-summary?asset=DOGE'), 400)).toMatchObject({
    error: { code: 'INVALID_QUERY' },
  });
});

it('lists sources and hides their articles immediately after disabling a source', async () => {
  const sources = newsSourcesResponseSchema.parse(await json(await request('/news/sources')));

  expect(sources).toMatchObject({ totalCount: 1, enabledCount: 1 });
  const source = newsSourceItemSchema.parse(
    await json(await request(`/news/sources/${sourceId}`, 'PATCH', { enabled: false })),
  );

  expect(source).toMatchObject({ id: sourceId, enabled: false });
  const feed = newsFeedResponseSchema.parse(await json(await request('/news/feed')));

  expect(feed.items).toEqual([]);
  expect(feed.hiddenByDisabledSources).toBe(2);
});

it('rejects invalid source IDs and bodies and reports absent sources', async () => {
  for (const [id, body, status, code] of [
    ['invalid', { enabled: true }, 400, 'INVALID_BODY'],
    [sourceId, { enabled: 'false' }, 400, 'INVALID_BODY'],
    [randomUUID(), { enabled: true }, 404, 'NEWS_SOURCE_NOT_FOUND'],
  ] as const)
    expect(await json(await request(`/news/sources/${id}`, 'PATCH', body), status)).toMatchObject({
      error: { code },
    });
});

it('persists crawl config per account and starts and stops jobs and schedules', async () => {
  const defaults = newsCrawlConfigSchema.parse(await json(await request('/news/crawl-config')));

  expect(defaults).toMatchObject({
    sourceType: 'rss',
    assets: ['BTC', 'ETH', 'SOL'],
    refreshIntervalMinutes: 5,
    isCrawling: false,
  });
  const input = { sourceType: 'rss', assets: ['BTC', 'ETH'], refreshIntervalMinutes: 2 };
  const updated = newsCrawlConfigSchema.parse(
    await json(await request('/news/crawl-config', 'PUT', input)),
  );

  expect(updated).toMatchObject(input);
  expect(await json(await request('/news/crawl-config'))).toMatchObject(input);
  expect(
    await json(await request('/news/crawl-config', 'GET', undefined, otherAccount.cookie)),
  ).toMatchObject({ refreshIntervalMinutes: 5 });
  expect(
    await json(
      await request('/news/crawl-config', 'PUT', { ...input, refreshIntervalMinutes: 10 }),
      400,
    ),
  ).toMatchObject({ error: { code: 'INVALID_BODY' } });
  const started = startCrawlResponseSchema.parse(
    await json(await request('/news/crawl/start', 'POST')),
  );

  expect(started).toMatchObject({ config: { isCrawling: true }, enqueuedJobIds: ['job-1'] });
  expect(jobs).toEqual(['test-rss']);
  expect([...schedules]).toEqual([['test-rss', 2]]);
  const stopped = newsCrawlConfigSchema.parse(
    await json(await request('/news/crawl/stop', 'POST')),
  );

  expect(stopped.isCrawling).toBe(false);
  expect(schedules.size).toBe(0);
});

it('returns safe queue failures while health and stored news remain readable', async () => {
  expect(await json(await request('/news/crawl-config'))).toMatchObject({
    refreshIntervalMinutes: 5,
    isCrawling: false,
    lastCrawlAt: null,
  });
  rejectQueue = true;

  for (const action of ['start', 'stop']) {
    const body = await json(await request(`/news/crawl/${action}`, 'POST'), 503);

    expect(body).toMatchObject({
      error: {
        code: 'NEWS_QUEUE_UNAVAILABLE',
        message: 'News crawl service is temporarily unavailable.',
      },
    });
    expect(JSON.stringify(body)).not.toContain('private-test-secret');
  }
  const health = await request('/health');

  expect(health.status).toBe(200);
  const feed = newsFeedResponseSchema.parse(await json(await request('/news/feed')));

  expect(feed.items).toHaveLength(2);
});

it('logs path templates without article IDs, source IDs, or query values', async () => {
  await json(await request(`/news/articles/${articleId}`));
  await json(await request(`/news/sources/${sourceId}`, 'PATCH', { enabled: true }));
  await json(await request('/news/feed?asset=BTC'));
  const logs = JSON.stringify(h.logs);

  expect(logs).toContain('/api/news/articles/:id');
  expect(logs).toContain('/api/news/sources/:id');
  expect(logs).not.toContain(articleId);
  expect(logs).not.toContain(sourceId);
  expect(logs).not.toContain('asset=BTC');
});
