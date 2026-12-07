/**
 * Tests News Zod contracts, queue job payloads, WORKER_ROLES env parsing, Composite Builder
 * News Sentiment block mapping, and Search Space News Sentiment grid validation via shared exports.
 * Environment: pure Vitest unit test with no external dependencies, network, or real process.env reads.
 * Run: `pnpm --filter @crypto-force/shared test -- test/news.schema.test.ts`
 * Expected results: derived from Project Brief 7 architectural criteria,
 * docs/UCs/news.md, and docs/architecture/16-news-sentiment.md.
 */
import { describe, expect, it } from 'vitest';
import {
  apiEnvSchema,
  compositeInputSchema,
  createDefaultNewsSentimentSearchBlock,
  newsAnalyzeJobPayloadSchema,
  newsArticleSchema,
  newsCollectJobPayloadSchema,
  newsCrawlConfigSchema,
  newsFeedQuerySchema,
  newsFeedResponseSchema,
  newsSentimentResultSchema,
  newsSentimentSummary24hSchema,
  newsSentimentSummaryQuerySchema,
  newsSourceItemSchema,
  newsSourcesResponseSchema,
  rawNewsItemSchema,
  searchSpaceSchema,
  startCrawlResponseSchema,
  toCompositeStrategyDefinition,
  toggleNewsSourceInputSchema,
  updateNewsCrawlConfigInputSchema,
  workerEnvSchema,
} from '../src/index';

const sampleUuid = '00000000-0000-4000-8000-000000000001';
const sampleSourceUuid = '00000000-0000-4000-8000-000000000002';
const sampleTime = '2026-12-06T10:00:00.000Z';

const baseWorkerEnv = {
  DATABASE_URL: 'postgres://crypto_force:crypto_force@localhost:5432/crypto_force',
};

const baseApiEnv = {
  DATABASE_URL: 'postgres://crypto_force:crypto_force@localhost:5432/crypto_force',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:5173',
};

describe('rawNewsItemSchema', () => {
  it('accepts a valid normalized news item', () => {
    const parsed = rawNewsItemSchema.parse({
      sourceKey: 'coindesk-rss',
      canonicalUrl: 'https://www.coindesk.com/a',
      asset: 'BTC',
      publishedAt: sampleTime,
      title: 'Bitcoin spot ETF inflows accelerate',
      summary: 'US spot Bitcoin ETFs recorded strong daily net inflows.',
      content: 'Full normalized article body for sentiment extraction.',
      rawPayloadHash: 'sha256:abc123',
    });

    expect(parsed).toMatchObject({
      sourceKey: 'coindesk-rss',
      canonicalUrl: 'https://www.coindesk.com/a',
      asset: 'BTC',
      publishedAt: sampleTime,
    });
  });

  it('rejects a non-HTTP URL and an unknown asset', () => {
    expect(
      rawNewsItemSchema.safeParse({
        sourceKey: 'coindesk-rss',
        canonicalUrl: 'javascript:alert(1)',
        asset: 'BTC',
        publishedAt: sampleTime,
        title: 'Headline',
        summary: 'Summary',
        content: 'Body',
        rawPayloadHash: 'sha256:abc123',
      }).success,
    ).toBe(false);

    expect(
      rawNewsItemSchema.safeParse({
        sourceKey: 'coindesk-rss',
        canonicalUrl: 'https://www.coindesk.com/a',
        asset: 'DOGE',
        publishedAt: sampleTime,
        title: 'Headline',
        summary: 'Summary',
        content: 'Body',
        rawPayloadHash: 'sha256:abc123',
      }).success,
    ).toBe(false);
  });
});

describe('newsSentimentResultSchema', () => {
  it('accepts boundary values for score and confidence', () => {
    const lower = newsSentimentResultSchema.parse({
      sentiment: 'positive',
      score: -1,
      confidence: 0,
      eventType: 'etf_fund_flow',
      summary: 'ETF inflows remained resilient.',
      model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      promptVersion: 'v1',
    });

    const upper = newsSentimentResultSchema.parse({
      sentiment: 'positive',
      score: 1,
      confidence: 1,
      eventType: 'etf_fund_flow',
      summary: 'ETF inflows reached a new daily record.',
      model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      promptVersion: 'v1',
    });

    expect(lower.score).toBe(-1);
    expect(lower.confidence).toBe(0);
    expect(upper.score).toBe(1);
    expect(upper.confidence).toBe(1);
  });

  it('rejects out-of-range score, out-of-range confidence, and empty promptVersion', () => {
    const validBase = {
      sentiment: 'positive',
      score: 0.5,
      confidence: 0.8,
      eventType: 'etf_fund_flow',
      summary: 'Summary',
      model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      promptVersion: 'v1',
    };

    expect(newsSentimentResultSchema.safeParse({ ...validBase, score: 1.01 }).success).toBe(false);
    expect(newsSentimentResultSchema.safeParse({ ...validBase, score: -1.01 }).success).toBe(false);
    expect(newsSentimentResultSchema.safeParse({ ...validBase, confidence: -0.01 }).success).toBe(
      false,
    );
    expect(newsSentimentResultSchema.safeParse({ ...validBase, confidence: 1.01 }).success).toBe(
      false,
    );
    expect(
      newsSentimentResultSchema.safeParse({ ...validBase, promptVersion: '   ' }).success,
    ).toBe(false);
  });
});

describe('newsFeedQuerySchema and feed/summary/source contracts', () => {
  it('applies defaults and enforces limit bounds on newsFeedQuerySchema', () => {
    expect(newsFeedQuerySchema.parse({})).toEqual({
      limit: 20,
      sentiment: 'all',
    });
    expect(newsFeedQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(newsFeedQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('validates feed response, 24h summary, and sources response', () => {
    const article = newsArticleSchema.parse({
      id: sampleUuid,
      sourceId: sampleSourceUuid,
      sourceKey: 'coindesk-rss',
      sourceName: 'CoinDesk',
      sourceType: 'rss',
      canonicalUrl: 'https://www.coindesk.com/a',
      asset: 'BTC',
      title: 'Bitcoin spot ETF inflows accelerate',
      summary: 'US spot Bitcoin ETFs recorded strong daily net inflows.',
      publishedAt: sampleTime,
      fetchedAt: sampleTime,
      sentiment: {
        sentiment: 'positive',
        score: 0.72,
        confidence: 0.84,
        eventType: 'etf_fund_flow',
        summary: 'Strong institutional inflows support BTC.',
        model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        promptVersion: 'v1',
        analyzedAt: sampleTime,
      },
    });

    const feed = newsFeedResponseSchema.parse({
      items: [article],
      counts: { all: 1, positive: 1, neutral: 0, negative: 0 },
      totalLast24h: 1,
      hiddenByDisabledSources: 0,
      asOf: sampleTime,
      nextCursor: null,
    });

    const summary = newsSentimentSummary24hSchema.parse({
      asOf: sampleTime,
      articlesAnalysed: 0,
      averageConfidence: null,
      distribution: { positivePercent: 0, neutralPercent: 0, negativePercent: 0 },
      deltaVsPrevious24h: { positivePts: 0, negativePts: 0 },
      topEventTypes: [],
      sourceCoverage: { respondingCount: 2, activeCount: 2, coveragePercent: 100 },
    });

    const source = newsSourceItemSchema.parse({
      id: sampleSourceUuid,
      sourceKey: 'coindesk-rss',
      name: 'CoinDesk',
      sourceType: 'rss',
      feedUrl: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
      assets: ['BTC', 'ETH', 'SOL'],
      enabled: true,
      healthStatus: 'ok',
      consecutiveFailures: 0,
      lastSuccessAt: sampleTime,
      lastFailureAt: null,
      lastErrorCode: null,
    });

    const sourcesResponse = newsSourcesResponseSchema.parse({
      sources: [source],
      enabledCount: 1,
      totalCount: 1,
      failingEnabledCount: 0,
    });

    expect(feed.items).toHaveLength(1);
    expect(summary.averageConfidence).toBeNull();
    expect(sourcesResponse.sources[0]?.sourceKey).toBe('coindesk-rss');
    expect(toggleNewsSourceInputSchema.parse({ enabled: false })).toEqual({ enabled: false });
  });
});

describe('newsCrawlConfigSchema and job payloads', () => {
  it('accepts refreshIntervalMinutes 1 through 5 and rejects 0 or 6', () => {
    for (const minutes of [1, 2, 3, 4, 5] as const) {
      const parsed = newsCrawlConfigSchema.parse({
        sourceType: 'rss',
        assets: ['BTC', 'ETH', 'SOL'],
        refreshIntervalMinutes: minutes,
        isCrawling: false,
        lastCrawlAt: null,
        updatedAt: sampleTime,
      });

      expect(parsed.refreshIntervalMinutes).toBe(minutes);
    }

    for (const invalidMinutes of [0, 6]) {
      expect(
        newsCrawlConfigSchema.safeParse({
          sourceType: 'rss',
          assets: ['BTC'],
          refreshIntervalMinutes: invalidMinutes,
          isCrawling: false,
          lastCrawlAt: null,
          updatedAt: sampleTime,
        }).success,
      ).toBe(false);
    }

    const updatedInput = updateNewsCrawlConfigInputSchema.parse({
      sourceType: 'json_api',
      assets: ['BTC', 'ETH'],
      refreshIntervalMinutes: 3,
    });
    const startResponse = startCrawlResponseSchema.parse({
      config: {
        ...updatedInput,
        isCrawling: true,
        lastCrawlAt: sampleTime,
        updatedAt: sampleTime,
      },
      enqueuedJobIds: ['job-1'],
    });

    expect(startResponse.config.isCrawling).toBe(true);
  });

  it('validates newsCollectJobPayloadSchema and rejects empty sourceKey', () => {
    expect(
      newsCollectJobPayloadSchema.parse({
        sourceKey: 'coindesk-rss',
        triggeredBy: 'schedule',
        requestedAt: sampleTime,
      }).triggeredBy,
    ).toBe('schedule');

    expect(
      newsCollectJobPayloadSchema.parse({
        sourceKey: 'coindesk-rss',
        triggeredBy: 'manual',
        requestedAt: sampleTime,
      }).triggeredBy,
    ).toBe('manual');

    expect(
      newsCollectJobPayloadSchema.safeParse({
        sourceKey: '  ',
        triggeredBy: 'manual',
        requestedAt: sampleTime,
      }).success,
    ).toBe(false);
  });

  it('validates newsAnalyzeJobPayloadSchema requirements', () => {
    const valid = newsAnalyzeJobPayloadSchema.parse({
      newsId: sampleUuid,
      model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      promptVersion: 'v1',
      requestedAt: sampleTime,
    });

    expect(valid.newsId).toBe(sampleUuid);
    expect(
      newsAnalyzeJobPayloadSchema.safeParse({
        newsId: 'not-a-uuid',
        model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        promptVersion: 'v1',
        requestedAt: sampleTime,
      }).success,
    ).toBe(false);
    expect(
      newsAnalyzeJobPayloadSchema.safeParse({
        newsId: sampleUuid,
        model: '',
        promptVersion: 'v1',
        requestedAt: sampleTime,
      }).success,
    ).toBe(false);
    expect(
      newsAnalyzeJobPayloadSchema.safeParse({
        newsId: sampleUuid,
        model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        promptVersion: '',
        requestedAt: sampleTime,
      }).success,
    ).toBe(false);
    expect(
      newsAnalyzeJobPayloadSchema.safeParse({
        newsId: sampleUuid,
        model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        promptVersion: 'v1',
        requestedAt: '2026-12-06',
      }).success,
    ).toBe(false);
  });
});

describe('workerEnvSchema and apiEnvSchema Redis/News settings', () => {
  it('sets Redis and News defaults on workerEnvSchema and validates REDIS_URL scheme', () => {
    const parsed = workerEnvSchema.parse(baseWorkerEnv);

    expect(parsed).toMatchObject({
      REDIS_URL: 'redis://localhost:6379',
      NEWS_SENTIMENT_PROMPT_VERSION: 'v1',
      NEWS_CRAWL_CONCURRENCY: 2,
      NEWS_SENTIMENT_CONCURRENCY: 2,
      RIVER_BASE_URL: 'https://api.river.ai/v1',
      RIVER_MODEL: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    });

    expect(
      workerEnvSchema.parse({
        ...baseWorkerEnv,
        REDIS_URL: 'rediss://cache.example.com:6380',
      }).REDIS_URL,
    ).toBe('rediss://cache.example.com:6380');

    expect(
      workerEnvSchema.safeParse({
        ...baseWorkerEnv,
        REDIS_URL: 'http://localhost:6379',
      }).success,
    ).toBe(false);
  });

  it('defaults REDIS_URL on apiEnvSchema and rejects ftp scheme', () => {
    expect(apiEnvSchema.parse(baseApiEnv).REDIS_URL).toBe('redis://localhost:6379');
    expect(
      apiEnvSchema.safeParse({
        ...baseApiEnv,
        REDIS_URL: 'ftp://localhost:6379',
      }).success,
    ).toBe(false);
  });

  it('parses WORKER_ROLES for independent scaling and rejects unknown roles', () => {
    expect(workerEnvSchema.parse(baseWorkerEnv).WORKER_ROLES).toEqual([
      'backtest',
      'search',
      'news-collect',
      'news-analyze',
    ]);
    expect(
      workerEnvSchema.parse({ ...baseWorkerEnv, WORKER_ROLES: 'news-analyze, news-analyze' })
        .WORKER_ROLES,
    ).toEqual(['news-analyze']);
    expect(
      workerEnvSchema.safeParse({ ...baseWorkerEnv, WORKER_ROLES: 'unknown-role' }).success,
    ).toBe(false);
  });
});

describe('relatedCoins, summary query, Composite, and Search Space News integration', () => {
  it('accepts multi-coin relatedCoins and validates sentiment summary asset queries', () => {
    const raw = rawNewsItemSchema.parse({
      sourceKey: 'coindesk-rss',
      canonicalUrl: 'https://www.coindesk.com/btc-eth',
      asset: 'BTC',
      relatedCoins: ['BTC', 'ETH'],
      publishedAt: sampleTime,
      title: 'Bitcoin and Ethereum rally',
      summary: 'BTC and ETH gain.',
      content: 'Bitcoin and Ethereum rallied together.',
      rawPayloadHash: 'sha256:multi',
    });

    expect(raw.relatedCoins).toEqual(['BTC', 'ETH']);
    expect(newsSentimentSummaryQuerySchema.parse({})).toEqual({});
    expect(newsSentimentSummaryQuerySchema.parse({ asset: 'ETH' })).toEqual({ asset: 'ETH' });
    expect(newsSentimentSummaryQuerySchema.safeParse({ asset: 'DOGE' }).success).toBe(false);
    expect(newsSentimentSummaryQuerySchema.safeParse({ extra: '1' }).success).toBe(false);
  });

  it('supports News Sentiment in compositeInputSchema and searchSpaceSchema', () => {
    const compositeInput = compositeInputSchema.parse({
      blocks: ['MA', 'RSI', 'News Sentiment'],
      voteMethod: 'weighted',
      weights: [0.4, 0.3, 0.3],
    });
    const compositeDef = toCompositeStrategyDefinition(compositeInput);

    expect(compositeDef.blocks.map((block) => block.kind)).toEqual([
      'ma_crossover',
      'rsi',
      'news_sentiment',
    ]);

    const space = searchSpaceSchema.parse({
      blocks: [
        {
          kind: 'ma_crossover',
          parameters: {
            fastPeriod: [10],
            slowPeriod: [20],
            maType: ['sma'],
            signalMode: ['trend'],
          },
        },
        {
          kind: 'rsi',
          parameters: { period: [14], oversold: [30], overbought: [70] },
        },
        {
          kind: 'news_sentiment',
          parameters: {
            lookbackHours: [6, 24],
            buyThreshold: [0.2, 0.5],
            sellThreshold: [-0.5, -0.2],
            minConfidence: [0.5],
            minArticles: [1],
          },
        },
      ],
      voteMethods: ['majority', 'weighted'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    });

    expect(space.blocks.map((block) => block.kind)).toEqual([
      'ma_crossover',
      'rsi',
      'news_sentiment',
    ]);
    expect(createDefaultNewsSentimentSearchBlock()).toEqual({
      kind: 'news_sentiment',
      parameters: {
        lookbackHours: [6, 24],
        buyThreshold: [0.2, 0.5],
        sellThreshold: [-0.5, -0.2],
        minConfidence: [0.5],
        minArticles: [1],
      },
    });
    expect(
      searchSpaceSchema.safeParse({
        blocks: [
          {
            kind: 'news_sentiment',
            parameters: {
              lookbackHours: [0],
              buyThreshold: [0.2],
              sellThreshold: [-0.2],
              minConfidence: [0.5],
              minArticles: [1],
            },
          },
        ],
        voteMethods: ['majority'],
        risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
      }).success,
    ).toBe(false);
    expect(
      searchSpaceSchema.safeParse({
        blocks: [
          {
            kind: 'news_sentiment',
            parameters: {
              lookbackHours: [24],
              buyThreshold: [0],
              sellThreshold: [-0.2],
              minConfidence: [0.5],
              minArticles: [1],
            },
          },
        ],
        voteMethods: ['majority'],
        risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
      }).success,
    ).toBe(false);
  });
});
