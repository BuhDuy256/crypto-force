import {
  DEFAULT_NEWS_SOURCES,
  newsArticleSchema,
  newsCrawlConfigSchema,
  newsEventTypeSchema,
  newsSourceItemSchema,
  type EngineNewsSentimentItem,
  type NewsArticle,
  type NewsAsset,
  type NewsCrawlConfig,
  type NewsFeedQuery,
  type NewsFeedResponse,
  type NewsSentimentSummary24h,
  type NewsSourceItem,
  type NewsSourcesResponse,
  type ToggleNewsSourceInput,
  type UpdateNewsCrawlConfigInput,
} from '@crypto-force/shared';
import { and, count, desc, eq, gte, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../database/client';
import {
  newsArticles,
  newsCrawlSettings,
  newsSentiments,
  newsSources,
} from '../database/schema/news';
import { AppError } from '../errors/app-error';

const cursorSchema = z.strictObject({ publishedAt: z.iso.datetime(), id: z.uuid() });
const dayMs = 86_400_000;

function decodeCursor(value: string) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('The cursor encoding is invalid.');

    return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
  } catch {
    throw new AppError(400, 'INVALID_QUERY', 'The news cursor is invalid.');
  }
}

function distribution(rows: { sentiment: string; total: number }[]) {
  const counts = ['positive', 'neutral', 'negative'].map(
    (label) => rows.find((row) => row.sentiment === label)?.total ?? 0,
  );
  const total = counts.reduce((sum, value) => sum + value, 0);
  const percentages = counts.map((value) => (total ? Math.round((value * 100) / total) : 0));
  const largest = counts.indexOf(Math.max(...counts));

  if (total && percentages[largest] !== undefined)
    percentages[largest] += 100 - percentages.reduce((sum, value) => sum + value, 0);

  return {
    positivePercent: percentages[0] ?? 0,
    neutralPercent: percentages[1] ?? 0,
    negativePercent: percentages[2] ?? 0,
  };
}

export function createNewsRepository(db: Database) {
  // A new model or prompt version adds a cache row, not another article.
  const latest = db
    .selectDistinctOn([newsSentiments.newsId])
    .from(newsSentiments)
    .orderBy(newsSentiments.newsId, desc(newsSentiments.analyzedAt), desc(newsSentiments.id))
    .as('latest_sentiment');

  function selectArticles() {
    return db
      .select({
        article: newsArticles,
        source: newsSources,
        sentiment: {
          id: latest.id,
          sentiment: latest.sentiment,
          score: latest.score,
          confidence: latest.confidence,
          eventType: latest.eventType,
          summary: latest.summary,
          model: latest.model,
          promptVersion: latest.promptVersion,
          tokenUsageJson: latest.tokenUsageJson,
          analyzedAt: latest.analyzedAt,
        },
      })
      .from(newsArticles)
      .innerJoin(newsSources, eq(newsSources.id, newsArticles.sourceId))
      .leftJoin(latest, eq(latest.newsId, newsArticles.id));
  }

  type ArticleRow = Awaited<ReturnType<typeof selectArticles>>[number];

  function toArticle(row: ArticleRow): NewsArticle {
    const sentiment = row.sentiment;

    return newsArticleSchema.parse({
      id: row.article.id,
      sourceId: row.source.id,
      sourceKey: row.source.sourceKey,
      sourceName: row.source.name,
      sourceType: row.source.sourceType,
      canonicalUrl: row.article.canonicalUrl,
      asset: row.article.asset,
      relatedCoins:
        row.article.relatedCoins.length > 0 ? row.article.relatedCoins : [row.article.asset],
      title: row.article.title,
      summary: row.article.summary,
      publishedAt: row.article.publishedAt.toISOString(),
      fetchedAt: row.article.fetchedAt.toISOString(),
      sentiment: sentiment
        ? {
            sentiment: sentiment.sentiment,
            score: Number(sentiment.score),
            confidence: Number(sentiment.confidence),
            eventType: sentiment.eventType,
            summary: sentiment.summary,
            model: sentiment.model,
            promptVersion: sentiment.promptVersion,
            tokenUsage: sentiment.tokenUsageJson,
            analyzedAt: sentiment.analyzedAt.toISOString(),
          }
        : null,
    });
  }

  function toSource(row: typeof newsSources.$inferSelect): NewsSourceItem {
    return newsSourceItemSchema.parse({
      id: row.id,
      sourceKey: row.sourceKey,
      name: row.name,
      sourceType: row.sourceType,
      feedUrl: row.feedUrl,
      assets: row.assetsJson,
      enabled: row.enabled,
      healthStatus: row.healthStatus,
      consecutiveFailures: row.consecutiveFailures,
      lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
      lastFailureAt: row.lastFailureAt?.toISOString() ?? null,
      lastErrorCode: row.lastErrorCode,
    });
  }

  function toConfig(row: typeof newsCrawlSettings.$inferSelect): NewsCrawlConfig {
    return newsCrawlConfigSchema.parse({
      sourceType: row.sourceType,
      assets: row.assetsJson,
      refreshIntervalMinutes: row.refreshIntervalMinutes,
      isCrawling: row.isCrawling,
      lastCrawlAt: row.lastCrawlAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  async function getOrCreateCrawlConfig(userId: string): Promise<NewsCrawlConfig> {
    await db
      .insert(newsCrawlSettings)
      .values({ userId })
      .onConflictDoNothing({ target: newsCrawlSettings.userId });
    const [row] = await db
      .select()
      .from(newsCrawlSettings)
      .where(eq(newsCrawlSettings.userId, userId));

    if (!row) throw new Error('The crawl settings are missing.');

    return toConfig(row);
  }

  return {
    async ensureDefaultSources(): Promise<void> {
      await db
        .insert(newsSources)
        .values(
          DEFAULT_NEWS_SOURCES.map((source) => ({
            sourceKey: source.sourceKey,
            name: source.name,
            sourceType: source.sourceType,
            feedUrl: source.feedUrl,
            assetsJson: [...source.assets],
          })),
        )
        .onConflictDoNothing({ target: newsSources.sourceKey });
    },
    async listFeed(query: NewsFeedQuery, now: Date): Promise<NewsFeedResponse> {
      const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
      const assetFilter = (asset: NewsAsset | undefined) =>
        asset === undefined
          ? undefined
          : sql`(${newsArticles.relatedCoins} @> ARRAY[${asset}]::text[] OR (cardinality(${newsArticles.relatedCoins}) = 0 AND ${newsArticles.asset} = ${asset}))`;
      const window = and(
        gte(newsArticles.publishedAt, new Date(now.getTime() - dayMs)),
        lte(newsArticles.publishedAt, now),
        assetFilter(query.asset),
      );
      const enabled = and(window, eq(newsSources.enabled, true));
      const rows = await selectArticles()
        .where(
          and(
            enabled,
            query.sentiment !== 'all' ? eq(latest.sentiment, query.sentiment) : undefined,
            cursor
              ? or(
                  lt(newsArticles.publishedAt, new Date(cursor.publishedAt)),
                  and(
                    eq(newsArticles.publishedAt, new Date(cursor.publishedAt)),
                    lt(newsArticles.id, cursor.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(newsArticles.publishedAt), desc(newsArticles.id))
        .limit(query.limit + 1);
      const counts = await db
        .select({ sentiment: latest.sentiment, total: count() })
        .from(newsArticles)
        .innerJoin(newsSources, eq(newsSources.id, newsArticles.sourceId))
        .leftJoin(latest, eq(latest.newsId, newsArticles.id))
        .where(enabled)
        .groupBy(latest.sentiment);
      const [total] = await db
        .select({
          total: count(),
          hidden: sql<number>`count(*) filter (where not ${newsSources.enabled})`.mapWith(Number),
        })
        .from(newsArticles)
        .innerJoin(newsSources, eq(newsSources.id, newsArticles.sourceId))
        .where(window);
      const items = rows.slice(0, query.limit).map(toArticle);
      const last = items.at(-1);

      return {
        items,
        counts: {
          all: counts.reduce((sum, row) => sum + row.total, 0),
          positive: counts.find((row) => row.sentiment === 'positive')?.total ?? 0,
          neutral: counts.find((row) => row.sentiment === 'neutral')?.total ?? 0,
          negative: counts.find((row) => row.sentiment === 'negative')?.total ?? 0,
        },
        totalLast24h: total?.total ?? 0,
        hiddenByDisabledSources: total?.hidden ?? 0,
        asOf: now.toISOString(),
        nextCursor:
          rows.length > query.limit && last
            ? Buffer.from(JSON.stringify({ publishedAt: last.publishedAt, id: last.id })).toString(
                'base64url',
              )
            : null,
      };
    },
    async getArticleById(id: string): Promise<NewsArticle | null> {
      const [row] = await selectArticles().where(eq(newsArticles.id, id));

      return row ? toArticle(row) : null;
    },
    async getSentimentSummary24h(now: Date, asset?: NewsAsset): Promise<NewsSentimentSummary24h> {
      const cutoff = new Date(now.getTime() - dayMs);
      const assetCondition =
        asset === undefined
          ? undefined
          : sql`(${newsArticles.relatedCoins} @> ARRAY[${asset}]::text[] OR (cardinality(${newsArticles.relatedCoins}) = 0 AND ${newsArticles.asset} = ${asset}))`;
      const currentWindow = and(
        eq(newsSources.enabled, true),
        gte(newsArticles.publishedAt, cutoff),
        lte(newsArticles.publishedAt, now),
        assetCondition,
      );

      async function groups(previous: boolean) {
        return db
          .select({
            sentiment: latest.sentiment,
            total: count(),
            confidence: sql<number>`sum(${latest.confidence})`.mapWith(Number),
          })
          .from(newsArticles)
          .innerJoin(newsSources, eq(newsSources.id, newsArticles.sourceId))
          .innerJoin(latest, eq(latest.newsId, newsArticles.id))
          .where(
            previous
              ? and(
                  eq(newsSources.enabled, true),
                  gte(newsArticles.publishedAt, new Date(now.getTime() - 2 * dayMs)),
                  lt(newsArticles.publishedAt, cutoff),
                  assetCondition,
                )
              : currentWindow,
          )
          .groupBy(latest.sentiment);
      }

      const current = await groups(false);
      const previous = await groups(true);
      const articlesAnalysed = current.reduce((sum, row) => sum + row.total, 0);
      const currentDistribution = distribution(current);
      const previousDistribution = distribution(previous);
      const events = await db
        .select({ eventType: latest.eventType, total: count() })
        .from(newsArticles)
        .innerJoin(newsSources, eq(newsSources.id, newsArticles.sourceId))
        .innerJoin(latest, eq(latest.newsId, newsArticles.id))
        .where(currentWindow)
        .groupBy(latest.eventType)
        .orderBy(desc(count()), latest.eventType)
        .limit(5);
      const [coverage] = await db
        .select({
          active: count(),
          responding:
            sql<number>`count(*) filter (where ${newsSources.lastSuccessAt} >= ${cutoff} and ${newsSources.lastSuccessAt} <= ${now} and ${newsSources.healthStatus} = 'ok')`.mapWith(
              Number,
            ),
        })
        .from(newsSources)
        .where(eq(newsSources.enabled, true));
      const activeCount = coverage?.active ?? 0;
      const respondingCount = coverage?.responding ?? 0;

      return {
        asOf: now.toISOString(),
        articlesAnalysed,
        averageConfidence: articlesAnalysed
          ? current.reduce((sum, row) => sum + row.confidence, 0) / articlesAnalysed
          : null,
        distribution: currentDistribution,
        deltaVsPrevious24h: {
          positivePts: currentDistribution.positivePercent - previousDistribution.positivePercent,
          negativePts: currentDistribution.negativePercent - previousDistribution.negativePercent,
        },
        topEventTypes: events.map((row) => ({
          eventType: newsEventTypeSchema.parse(row.eventType),
          sharePercent: articlesAnalysed ? (row.total * 100) / articlesAnalysed : 0,
        })),
        sourceCoverage: {
          respondingCount,
          activeCount,
          coveragePercent: activeCount ? (respondingCount * 100) / activeCount : 0,
        },
      };
    },
    async listSources(): Promise<NewsSourcesResponse> {
      const sources = (await db.select().from(newsSources).orderBy(newsSources.sourceKey)).map(
        toSource,
      );

      return {
        sources,
        totalCount: sources.length,
        enabledCount: sources.filter((row) => row.enabled).length,
        failingEnabledCount: sources.filter((row) => row.enabled && row.healthStatus !== 'ok')
          .length,
      };
    },
    async toggleSource(id: string, input: ToggleNewsSourceInput): Promise<NewsSourceItem | null> {
      const [row] = await db
        .update(newsSources)
        .set({ enabled: input.enabled })
        .where(eq(newsSources.id, id))
        .returning();

      return row ? toSource(row) : null;
    },
    getOrCreateCrawlConfig,
    async updateCrawlConfig(
      userId: string,
      input: UpdateNewsCrawlConfigInput,
    ): Promise<NewsCrawlConfig> {
      await getOrCreateCrawlConfig(userId);
      const [row] = await db
        .update(newsCrawlSettings)
        .set({
          sourceType: input.sourceType,
          assetsJson: input.assets,
          refreshIntervalMinutes: input.refreshIntervalMinutes,
        })
        .where(eq(newsCrawlSettings.userId, userId))
        .returning();

      if (!row) throw new Error('The crawl settings are missing.');

      return toConfig(row);
    },
    async setCrawlState(
      userId: string,
      isCrawling: boolean,
      lastCrawlAt?: Date,
    ): Promise<NewsCrawlConfig> {
      await getOrCreateCrawlConfig(userId);
      const [row] = await db
        .update(newsCrawlSettings)
        .set({ isCrawling, ...(lastCrawlAt ? { lastCrawlAt } : {}) })
        .where(eq(newsCrawlSettings.userId, userId))
        .returning();

      if (!row) throw new Error('The crawl settings are missing.');

      return toConfig(row);
    },
    async listSentimentForWindow(input: {
      asset: NewsAsset;
      fromMs: number;
      toMs: number;
    }): Promise<EngineNewsSentimentItem[]> {
      const assetFilter = sql`(${newsArticles.relatedCoins} @> ARRAY[${input.asset}]::text[] OR (cardinality(${newsArticles.relatedCoins}) = 0 AND ${newsArticles.asset} = ${input.asset}))`;
      const rows = await db
        .select({
          publishedAt: newsArticles.publishedAt,
          score: latest.score,
          confidence: latest.confidence,
        })
        .from(newsArticles)
        .innerJoin(latest, eq(latest.newsId, newsArticles.id))
        .where(
          and(
            assetFilter,
            gte(newsArticles.publishedAt, new Date(input.fromMs)),
            lte(newsArticles.publishedAt, new Date(input.toMs)),
          ),
        )
        .orderBy(newsArticles.publishedAt);

      return rows.map((row) => ({
        publishedAtMs: row.publishedAt.getTime(),
        score: Number(row.score),
        confidence: Number(row.confidence),
      }));
    },
  };
}

export type NewsRepository = ReturnType<typeof createNewsRepository>;
