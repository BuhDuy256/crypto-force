// PostgreSQL schema and constraint tests for News tables (`news_sources`, `news_articles`,
// `news_sentiments`, `news_crawl_settings`): default column values, unique deduplication keys,
// prompt-version sentiment cache uniqueness, numeric/enum check constraints, and cascade deletes.
//
// Environment: runs against real PostgreSQL (`<POSTGRES_DB>_test`) rebuilt from `apps/api/drizzle/`
// migrations by `apps/api/test/global-setup.ts`, because unique, check, and cascade constraints
// execute inside PostgreSQL rather than in an in-memory fake. Each test isolates its own user and
// source rows and cleans them up in `afterEach`.
//
// How to run: start Docker services with `pnpm infra:up`, then execute
// `pnpm --filter @crypto-force/api test test/news-schema.test.ts`.
//
// Expected results: literal values come from `docs/architecture/16-news-sentiment.md`,
// `packages/shared/src/schemas/news.schema.ts`, `docs/UCs/news.md` (`NW-01`, `NW-10`, `NW-11`),
// and `docs/build/feat/news/implementation/plan/task-03-news-database-schema-and-redis-infra.md`.
// Before creating `src/database/schema/news.ts` and migration `0009_*`, this test fails to resolve
// the schema module.
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database/client';
import { user } from '../src/database/schema/auth';
import {
  newsArticles,
  newsCrawlSettings,
  newsSentiments,
  newsSources,
} from '../src/database/schema/news';
import { getTestDatabaseUrl } from './test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const userIds: string[] = [];
const sourceIds: string[] = [];

afterEach(async () => {
  if (sourceIds.length > 0) {
    await db.delete(newsSources).where(inArray(newsSources.id, sourceIds));
    sourceIds.length = 0;
  }

  if (userIds.length > 0) {
    await db.delete(user).where(inArray(user.id, userIds));
    userIds.length = 0;
  }
});

afterAll(async () => {
  await pool.end();
});

/** Extracts PostgreSQL SQLSTATE code and constraint name from an error or its cause chain. */
function postgresError(error: unknown): { code: string; constraint?: string } | undefined {
  let current: unknown = error;

  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return undefined;
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };

    if (typeof code === 'string') {
      return typeof constraint === 'string' ? { code, constraint } : { code };
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

async function createUser(): Promise<string> {
  const id = `news-schema-${randomUUID()}`;

  await db.insert(user).values({ id, name: 'News Schema Tester', email: `${id}@example.com` });
  userIds.push(id);

  return id;
}

async function createSource(overrides: Partial<typeof newsSources.$inferInsert> = {}) {
  const suffix = randomUUID();
  const rows = await db
    .insert(newsSources)
    .values({
      sourceKey: `coindesk-rss-${suffix}`,
      name: 'CoinDesk RSS',
      sourceType: 'rss',
      feedUrl: `https://example.com/rss/${suffix}`,
      assetsJson: ['BTC', 'ETH'],
      ...overrides,
    })
    .returning();
  const row = rows[0];

  if (row === undefined) throw new Error('Insert into news_sources returned no row');
  sourceIds.push(row.id);

  return row;
}

function articleValues(
  sourceId: string,
  overrides: Partial<typeof newsArticles.$inferInsert> = {},
): typeof newsArticles.$inferInsert {
  const suffix = randomUUID();

  return {
    sourceId,
    externalId: `ext-${suffix}`,
    canonicalUrl: `https://example.com/news/${suffix}`,
    contentHash: `hash-${suffix}`,
    asset: 'BTC',
    title: 'Bitcoin ETF inflows rise',
    summary: 'Spot ETF net inflows increased across major issuers.',
    content: 'Full article body for testing schema constraints.',
    publishedAt: new Date('2026-12-06T12:00:00.000Z'),
    ...overrides,
  };
}

async function insertArticle(values: typeof newsArticles.$inferInsert) {
  const rows = await db.insert(newsArticles).values(values).returning();
  const row = rows[0];

  if (row === undefined) throw new Error('Insert into news_articles returned no row');

  return row;
}

function sentimentValues(
  newsId: string,
  overrides: Partial<typeof newsSentiments.$inferInsert> = {},
): typeof newsSentiments.$inferInsert {
  return {
    newsId,
    sentiment: 'positive',
    score: '0.7500',
    confidence: '0.8800',
    eventType: 'etf_fund_flow',
    summary: 'Positive institutional ETF flow signal.',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    promptVersion: 'v1',
    tokenUsageJson: { promptTokens: 120, completionTokens: 45, totalTokens: 165 },
    ...overrides,
  };
}

async function tryInsertArticle(values: typeof newsArticles.$inferInsert) {
  try {
    await db.insert(newsArticles).values(values);

    return undefined;
  } catch (error) {
    return postgresError(error);
  }
}

async function tryInsertSentiment(values: typeof newsSentiments.$inferInsert) {
  try {
    await db.insert(newsSentiments).values(values);

    return undefined;
  } catch (error) {
    return postgresError(error);
  }
}

async function tryInsertCrawlSettings(values: typeof newsCrawlSettings.$inferInsert) {
  try {
    await db.insert(newsCrawlSettings).values(values);

    return undefined;
  } catch (error) {
    return postgresError(error);
  }
}

describe('News PostgreSQL schema and constraints', () => {
  it('inserts linked news rows with expected column defaults', async () => {
    const userId = await createUser();
    const source = await createSource();
    const article = await insertArticle(articleValues(source.id));
    const sentimentRows = await db
      .insert(newsSentiments)
      .values(sentimentValues(article.id))
      .returning();
    const settingsRows = await db.insert(newsCrawlSettings).values({ userId }).returning();

    expect(source.enabled).toBe(true);
    expect(source.healthStatus).toBe('ok');
    expect(source.consecutiveFailures).toBe(0);
    expect(article.sourceId).toBe(source.id);
    expect(sentimentRows[0]?.newsId).toBe(article.id);
    expect(settingsRows[0]?.isCrawling).toBe(false);
    expect(settingsRows[0]?.sourceType).toBe('rss');
    expect(settingsRows[0]?.refreshIntervalMinutes).toBe(5);
    expect(settingsRows[0]?.assetsJson).toEqual(['BTC', 'ETH', 'SOL']);
  });

  it('rejects duplicate canonicalUrl on news_articles with unique violation 23505', async () => {
    const source = await createSource();
    const sharedUrl = `https://example.com/news/shared-${randomUUID()}`;

    await insertArticle(articleValues(source.id, { canonicalUrl: sharedUrl }));

    const duplicate = await tryInsertArticle(articleValues(source.id, { canonicalUrl: sharedUrl }));

    expect(duplicate?.code).toBe('23505');
    expect(duplicate?.constraint).toBe('uq_news_articles_canonical_url');
  });

  it('rejects duplicate contentHash on news_articles with unique violation 23505', async () => {
    const source = await createSource();
    const sharedHash = `hash-shared-${randomUUID()}`;

    await insertArticle(articleValues(source.id, { contentHash: sharedHash }));

    const duplicate = await tryInsertArticle(articleValues(source.id, { contentHash: sharedHash }));

    expect(duplicate?.code).toBe('23505');
    expect(duplicate?.constraint).toBe('uq_news_articles_content_hash');
  });

  it('enforces unique (newsId, model, promptVersion) and allows a new promptVersion', async () => {
    const source = await createSource();
    const article = await insertArticle(articleValues(source.id));

    await db.insert(newsSentiments).values(sentimentValues(article.id, { promptVersion: 'v1' }));

    const duplicate = await tryInsertSentiment(
      sentimentValues(article.id, { promptVersion: 'v1' }),
    );

    expect(duplicate?.code).toBe('23505');
    expect(duplicate?.constraint).toBe('uq_news_sentiments_news_model_prompt');

    const nextVersionRows = await db
      .insert(newsSentiments)
      .values(sentimentValues(article.id, { promptVersion: 'v2' }))
      .returning();

    expect(nextVersionRows).toHaveLength(1);
    expect(nextVersionRows[0]?.promptVersion).toBe('v2');
  });

  it('rejects out-of-range score, confidence, and refreshIntervalMinutes with check violation 23514', async () => {
    const userId = await createUser();
    const source = await createSource();
    const article = await insertArticle(articleValues(source.id));

    const scoreHigh = await tryInsertSentiment(
      sentimentValues(article.id, { score: '1.0001', promptVersion: 'v-score-high' }),
    );
    const scoreLow = await tryInsertSentiment(
      sentimentValues(article.id, { score: '-1.0001', promptVersion: 'v-score-low' }),
    );
    const confidenceLow = await tryInsertSentiment(
      sentimentValues(article.id, { confidence: '-0.0001', promptVersion: 'v-conf-low' }),
    );
    const confidenceHigh = await tryInsertSentiment(
      sentimentValues(article.id, { confidence: '1.0001', promptVersion: 'v-conf-high' }),
    );
    const invalidInterval = await tryInsertCrawlSettings({
      userId,
      refreshIntervalMinutes: 6,
    });

    expect(scoreHigh?.code).toBe('23514');
    expect(scoreLow?.code).toBe('23514');
    expect(confidenceLow?.code).toBe('23514');
    expect(confidenceHigh?.code).toBe('23514');
    expect(invalidInterval?.code).toBe('23514');
  });

  it('cascades deletion from news_sources to news_articles and news_sentiments', async () => {
    const source = await createSource();
    const article = await insertArticle(articleValues(source.id));

    await db.insert(newsSentiments).values(sentimentValues(article.id));

    await db.delete(newsSources).where(eq(newsSources.id, source.id));

    const remainingArticles = await db
      .select({ id: newsArticles.id })
      .from(newsArticles)
      .where(eq(newsArticles.id, article.id));
    const remainingSentiments = await db
      .select({ id: newsSentiments.id })
      .from(newsSentiments)
      .where(eq(newsSentiments.newsId, article.id));

    expect(remainingArticles).toHaveLength(0);
    expect(remainingSentiments).toHaveLength(0);
  });
});
