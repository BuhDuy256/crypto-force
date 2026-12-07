// Tests the News repository and service on PostgreSQL with a fixed clock.
// The queue double records schedules and jobs and can reject requests.
// Run: pnpm --filter @crypto-force/api exec vitest run test/news.service.test.ts
// Expected values come from Task 6 and docs/UCs/news.md.
// Missing repository and service modules cause the initial test run to fail.
// Repository faults caused 11 test failures. Raw queue errors caused two failures.
import { randomUUID } from 'node:crypto';
import type { NewsQueue } from '@crypto-force/shared';
import { eq } from 'drizzle-orm';
import pino from 'pino';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database/client';
import { user } from '../src/database/schema/auth';
import { newsArticles, newsSentiments, newsSources } from '../src/database/schema/news';
import { createNewsRepository } from '../src/repositories/news.repository';
import { createNewsService } from '../src/services/news.service';
import { getTestDatabaseUrl } from './test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const now = new Date('2026-12-06T12:00:00.000Z');
const repository = createNewsRepository(db);
const logger = pino({ enabled: false });
const query = { sentiment: 'all', limit: 20 } as const;
let userId: string;

function queueDouble() {
  const jobs: string[] = [];
  const schedules = new Map<string, number>();
  let fail = false;

  function check() {
    if (fail) throw new Error('connect ECONNREFUSED redis://secret:6379');
  }

  const queue: NewsQueue = {
    start() {
      return Promise.resolve().then(check);
    },
    stop() {
      return Promise.resolve().then(check);
    },
    async enqueueCollect(payload) {
      await Promise.resolve().then(check);
      jobs.push(payload.sourceKey);

      return { jobId: `job-${jobs.length}` };
    },
    async enqueueAnalyze() {
      await Promise.resolve().then(check);

      return { jobId: 'analysis' };
    },
    async scheduleRecurringCollect(input) {
      await Promise.resolve().then(check);
      schedules.set(input.sourceKey, input.intervalMinutes);
    },
    async removeRecurringCollect(sourceKey) {
      await Promise.resolve().then(check);
      schedules.delete(sourceKey);
    },
  };

  return {
    queue,
    jobs,
    schedules,
    reject: () => {
      fail = true;
    },
  };
}

function setup() {
  const double = queueDouble();

  return {
    ...double,
    service: createNewsService({ repository, newsQueue: double.queue, logger, now: () => now }),
  };
}

async function source(enabled = true) {
  const key = randomUUID();
  const [row] = await db
    .insert(newsSources)
    .values({
      sourceKey: key,
      name: 'Test source',
      sourceType: 'rss',
      feedUrl: `https://example.com/${key}`,
      assetsJson: ['BTC'],
      enabled,
      lastSuccessAt: now,
    })
    .returning();

  if (!row) throw new Error('The source insert returned no row.');

  return row;
}

async function article(
  sourceId: string,
  hours: number,
  label?: 'positive' | 'negative' | 'neutral',
  confidence = '0.8',
  asset = 'BTC',
  id = randomUUID(),
) {
  const [row] = await db
    .insert(newsArticles)
    .values({
      id,
      sourceId,
      canonicalUrl: `https://example.com/articles/${id}`,
      contentHash: id,
      asset,
      title: 'News title',
      summary: 'News summary',
      content: 'Article content',
      publishedAt: new Date(now.getTime() - hours * 3_600_000),
      fetchedAt: now,
    })
    .returning();

  if (!row) throw new Error('The article insert returned no row.');

  if (label)
    await db.insert(newsSentiments).values({
      newsId: id,
      sentiment: label,
      score: label === 'negative' ? '-0.5' : '0.5',
      confidence,
      eventType: 'market_trend',
      summary: 'Analysis summary',
      model: 'test-model',
      promptVersion: 'v1',
      analyzedAt: now,
    });

  return row;
}

beforeEach(async () => {
  await db.delete(newsSources);

  if (userId) await db.delete(user).where(eq(user.id, userId));
  userId = `news-service-${randomUUID()}`;
  await db.insert(user).values({ id: userId, name: 'News tester', email: `${userId}@example.com` });
});
afterAll(async () => {
  await db.delete(newsSources);
  await db.delete(user).where(eq(user.id, userId));
  await pool.end();
});

describe('News repository and service', () => {
  it('inserts the four default sources once and preserves a disabled source', async () => {
    await repository.ensureDefaultSources();
    const first = await repository.listSources();

    expect(first.sources.map((item) => item.sourceKey).sort()).toEqual([
      'coindesk-rss',
      'cointelegraph-rss',
      'cryptocurrency-cv-api',
      'decrypt-rss',
    ]);
    const id = first.sources[0]?.id;

    if (!id) throw new Error('The default sources are empty.');
    await repository.toggleSource(id, { enabled: false });
    await repository.ensureDefaultSources();
    expect(await repository.listSources()).toMatchObject({ totalCount: 4, enabledCount: 3 });
  });

  it('counts enabled 24h articles and reports hidden articles without counting old or future news', async () => {
    const enabled = await source();
    const disabled = await source(false);
    const analyzed = await article(enabled.id, 1, 'positive');
    const pending = await article(enabled.id, 24);

    await article(disabled.id, 2, 'negative');
    await article(enabled.id, 25, 'neutral');
    await article(enabled.id, -1, 'positive');
    const result = await setup().service.getFeed(query);

    expect(result.items.map((item) => item.id)).toEqual([analyzed.id, pending.id]);
    expect(result.items[1]?.sentiment).toBeNull();
    expect(result).toMatchObject({
      counts: { all: 2, positive: 1, neutral: 0, negative: 0 },
      totalLast24h: 3,
      hiddenByDisabledSources: 1,
      asOf: now.toISOString(),
    });
  });

  it('filters BTC positive articles and paginates tied publication times without overlap', async () => {
    const row = await source();
    const a = await article(
      row.id,
      1,
      'positive',
      '0.8',
      'BTC',
      '00000000-0000-4000-8000-000000000003',
    );
    const b = await article(
      row.id,
      1,
      'positive',
      '0.8',
      'BTC',
      '00000000-0000-4000-8000-000000000002',
    );
    const c = await article(row.id, 2, 'positive');

    await article(row.id, 1, 'negative');
    await article(row.id, 1, 'positive', '0.8', 'ETH');
    const { service } = setup();
    const first = await service.getFeed({ asset: 'BTC', sentiment: 'positive', limit: 2 });

    expect(first.items.map((item) => item.id)).toEqual([a.id, b.id]);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await service.getFeed({
      asset: 'BTC',
      sentiment: 'positive',
      limit: 2,
      cursor: first.nextCursor ?? '',
    });

    expect(second.items.map((item) => item.id)).toEqual([c.id]);
    expect(second.nextCursor).toBeNull();
    expect(second.counts).toEqual({ all: 4, positive: 3, negative: 1, neutral: 0 });
  });

  it('rejects invalid cursors with a safe application error', async () => {
    await expect(setup().service.getFeed({ ...query, cursor: 'invalid' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_QUERY',
    });
  });

  it('returns article detail and reports an absent article', async () => {
    const row = await article((await source()).id, 1, 'positive');
    const { service } = setup();

    expect(await service.getArticleDetail(row.id)).toMatchObject({
      id: row.id,
      title: 'News title',
      sentiment: { confidence: 0.8 },
    });
    await expect(service.getArticleDetail(randomUUID())).rejects.toMatchObject({
      statusCode: 404,
      code: 'NEWS_ARTICLE_NOT_FOUND',
    });
  });

  it('excludes pending articles from confidence and distribution and compares the previous 24h', async () => {
    const row = await source();
    const down = await source();

    await db.update(newsSources).set({ healthStatus: 'down' }).where(eq(newsSources.id, down.id));
    await source(false);

    await article(row.id, 1, 'positive', '0.8');
    await article(row.id, 2, 'negative', '0.6');
    await article(row.id, 3);
    await article(row.id, 4);
    await article(row.id, 25, 'positive');
    await article(row.id, 48, 'positive');
    const result = await setup().service.getSentimentSummary24h();

    expect(result.articlesAnalysed).toBe(2);
    expect(result.averageConfidence).toBeCloseTo(0.7);
    expect(result.distribution).toEqual({
      positivePercent: 50,
      neutralPercent: 0,
      negativePercent: 50,
    });
    expect(result.deltaVsPrevious24h).toEqual({ positivePts: -50, negativePts: 50 });
    expect(result.topEventTypes).toEqual([{ eventType: 'market_trend', sharePercent: 100 }]);
    expect(result.sourceCoverage).toEqual({
      respondingCount: 1,
      activeCount: 2,
      coveragePercent: 50,
    });
  });

  it('returns null confidence and zero percentages when no article has analysis', async () => {
    expect(await setup().service.getSentimentSummary24h()).toEqual({
      asOf: '2026-12-06T12:00:00.000Z',
      articlesAnalysed: 0,
      averageConfidence: null,
      distribution: { positivePercent: 0, neutralPercent: 0, negativePercent: 0 },
      deltaVsPrevious24h: { positivePts: 0, negativePts: 0 },
      topEventTypes: [],
      sourceCoverage: { respondingCount: 0, activeCount: 0, coveragePercent: 0 },
    });
    await article((await source()).id, 1);
    expect(await setup().service.getSentimentSummary24h()).toMatchObject({
      articlesAnalysed: 0,
      averageConfidence: null,
      distribution: { positivePercent: 0, neutralPercent: 0, negativePercent: 0 },
      topEventTypes: [],
    });
  });

  it('corrects rounded percentages to 100 and counts each article once after reanalysis', async () => {
    const row = await source();
    const news = await article(row.id, 1, 'positive');

    await article(row.id, 2, 'neutral');
    await article(row.id, 3, 'negative');
    await db.insert(newsSentiments).values({
      newsId: news.id,
      sentiment: 'positive',
      score: '0.5',
      confidence: '0.5',
      eventType: 'macro',
      summary: 'New analysis',
      model: 'test-model',
      promptVersion: 'v2',
      analyzedAt: new Date(now.getTime() + 1),
    });
    const result = await setup().service.getSentimentSummary24h();

    expect(result.articlesAnalysed).toBe(3);
    expect(result.distribution).toEqual({
      positivePercent: 34,
      neutralPercent: 33,
      negativePercent: 33,
    });
    expect(result.averageConfidence).toBeCloseTo(0.7);
    const feed = await setup().service.getFeed(query);

    expect(feed.items).toHaveLength(3);
    expect(feed.items.find((item) => item.id === news.id)?.sentiment).toMatchObject({
      promptVersion: 'v2',
      confidence: 0.5,
      eventType: 'macro',
    });
  });

  it('hides disabled source articles immediately and rejects an absent source', async () => {
    const row = await source();

    await article(row.id, 1);
    const { service } = setup();

    expect((await service.getFeed(query)).items).toHaveLength(1);
    expect(await service.toggleSource(row.id, { enabled: false })).toMatchObject({
      enabled: false,
    });
    expect(await service.listSources()).toMatchObject({ enabledCount: 0 });
    expect((await service.getFeed(query)).items).toHaveLength(0);
    await expect(service.toggleSource(randomUUID(), { enabled: true })).rejects.toMatchObject({
      statusCode: 404,
      code: 'NEWS_SOURCE_NOT_FOUND',
    });
  });

  it('persists user crawl configuration', async () => {
    const { service } = setup();

    expect(await service.getCrawlConfig(userId)).toMatchObject({
      sourceType: 'rss',
      assets: ['BTC', 'ETH', 'SOL'],
      refreshIntervalMinutes: 5,
      isCrawling: false,
      lastCrawlAt: null,
    });
    expect(
      await service.updateCrawlConfig(userId, {
        sourceType: 'json_api',
        assets: ['BTC'],
        refreshIntervalMinutes: 2,
      }),
    ).toMatchObject({ sourceType: 'json_api', assets: ['BTC'], refreshIntervalMinutes: 2 });
    expect(await service.getCrawlConfig(userId)).toMatchObject({ refreshIntervalMinutes: 2 });
  });

  it('starts jobs and schedules for enabled sources and stops schedules without deleting news', async () => {
    const enabled = await source();

    await source(false);
    await article(enabled.id, 1);
    const { service, jobs, schedules } = setup();

    await service.updateCrawlConfig(userId, {
      sourceType: 'rss',
      assets: ['BTC'],
      refreshIntervalMinutes: 2,
    });
    expect(await service.startCrawl(userId)).toMatchObject({
      enqueuedJobIds: ['job-1'],
      config: { isCrawling: true, lastCrawlAt: now.toISOString() },
    });
    expect(jobs).toEqual([enabled.sourceKey]);
    expect([...schedules.entries()]).toEqual([[enabled.sourceKey, 2]]);
    await service.toggleSource(enabled.id, { enabled: false });
    expect(await service.stopCrawl(userId)).toMatchObject({ isCrawling: false });
    expect(schedules.size).toBe(0);
    await service.toggleSource(enabled.id, { enabled: true });
    expect((await service.getFeed(query)).items).toHaveLength(1);
  });

  it('isolates queue start failure and keeps stored news readable with crawling false', async () => {
    await article((await source()).id, 1);
    const { service, reject } = setup();

    reject();
    await expect(service.startCrawl(userId)).rejects.toMatchObject({
      statusCode: 503,
      code: 'NEWS_QUEUE_UNAVAILABLE',
      message: 'News crawl service is temporarily unavailable.',
    });
    expect(await service.getCrawlConfig(userId)).toMatchObject({
      isCrawling: false,
      lastCrawlAt: null,
    });
    expect((await service.getFeed(query)).items).toHaveLength(1);
  });

  it('keeps crawling state when removing schedules fails and returns a safe error', async () => {
    await source();
    const { service, reject } = setup();

    await service.startCrawl(userId);
    reject();
    await expect(service.stopCrawl(userId)).rejects.toMatchObject({
      statusCode: 503,
      code: 'NEWS_QUEUE_UNAVAILABLE',
      message: 'News crawl service is temporarily unavailable.',
    });
    expect(await service.getCrawlConfig(userId)).toMatchObject({ isCrawling: true });
  });

  it('filters 24h sentiment summary by asset and matches multi-coin relatedCoins across feed and summary', async () => {
    const row = await source();
    const multiId = randomUUID();

    await db.insert(newsArticles).values({
      id: multiId,
      sourceId: row.id,
      canonicalUrl: `https://example.com/articles/${multiId}`,
      contentHash: multiId,
      asset: 'BTC',
      relatedCoins: ['BTC', 'ETH'],
      title: 'BTC and ETH rally',
      summary: 'Summary',
      content: 'Content',
      publishedAt: new Date(now.getTime() - 3_600_000),
      fetchedAt: now,
    });
    await db.insert(newsSentiments).values({
      newsId: multiId,
      sentiment: 'positive',
      score: '0.8',
      confidence: '0.9',
      eventType: 'market_trend',
      summary: 'Positive',
      model: 'test-model',
      promptVersion: 'v1',
      analyzedAt: now,
    });
    await article(row.id, 2, 'negative', '0.7', 'SOL');

    const { service } = setup();
    const ethFeed = await service.getFeed({ asset: 'ETH', sentiment: 'all', limit: 20 });

    expect(ethFeed.items.map((item) => item.id)).toEqual([multiId]);
    expect(ethFeed.items[0]?.relatedCoins).toEqual(['BTC', 'ETH']);

    const ethSummary = await service.getSentimentSummary24h('ETH');
    const solSummary = await service.getSentimentSummary24h('SOL');

    expect(ethSummary.articlesAnalysed).toBe(1);
    expect(ethSummary.distribution).toEqual({
      positivePercent: 100,
      neutralPercent: 0,
      negativePercent: 0,
    });
    expect(solSummary.articlesAnalysed).toBe(1);
    expect(solSummary.distribution).toEqual({
      positivePercent: 0,
      neutralPercent: 0,
      negativePercent: 100,
    });
  });

  it('scopes startCrawl to enabled sources matching both configured sourceType and assets', async () => {
    const rssBtc = await source();

    await db.insert(newsSources).values([
      {
        sourceKey: 'rss-eth',
        name: 'RSS ETH',
        sourceType: 'rss',
        feedUrl: 'https://example.com/rss-eth',
        assetsJson: ['ETH'],
        enabled: true,
        lastSuccessAt: now,
      },
      {
        sourceKey: 'json-btc',
        name: 'JSON BTC',
        sourceType: 'json_api',
        feedUrl: 'https://example.com/json-btc',
        assetsJson: ['BTC'],
        enabled: true,
        lastSuccessAt: now,
      },
      {
        sourceKey: 'json-eth',
        name: 'JSON ETH',
        sourceType: 'json_api',
        feedUrl: 'https://example.com/json-eth',
        assetsJson: ['ETH'],
        enabled: true,
        lastSuccessAt: now,
      },
      {
        sourceKey: 'json-eth-disabled',
        name: 'JSON ETH Disabled',
        sourceType: 'json_api',
        feedUrl: 'https://example.com/json-eth-disabled',
        assetsJson: ['ETH'],
        enabled: false,
        lastSuccessAt: now,
      },
    ]);
    const { service, jobs } = setup();

    await service.updateCrawlConfig(userId, {
      sourceType: 'json_api',
      assets: ['ETH'],
      refreshIntervalMinutes: 3,
    });
    await service.startCrawl(userId);
    expect(jobs).toEqual(['json-eth']);
    expect(jobs).not.toContain(rssBtc.sourceKey);
  });
});
