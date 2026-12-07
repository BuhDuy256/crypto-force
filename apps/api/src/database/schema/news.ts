// News ingestion, sentiment caching, and per-user crawl settings tables (ADR-031, ADR-032,
// ADR-033). `news_articles` deduplicates by canonical URL and content hash; `news_sentiments`
// caches scores by `(news_id, model, prompt_version)`.
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const newsSources = pgTable(
  'news_sources',
  {
    id: uuid().primaryKey().defaultRandom(),
    sourceKey: text().notNull(),
    name: text().notNull(),
    sourceType: text().notNull(),
    feedUrl: text().notNull(),
    assetsJson: jsonb().$type<string[]>().notNull(),
    enabled: boolean().notNull().default(true),
    healthStatus: text().notNull().default('ok'),
    consecutiveFailures: integer().notNull().default(0),
    lastSuccessAt: timestamp({ withTimezone: true }),
    lastFailureAt: timestamp({ withTimezone: true }),
    lastErrorCode: text(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('uq_news_sources_source_key').on(table.sourceKey),
    check(
      'chk_news_sources_type',
      sql`${table.sourceType} in ('rss', 'json_api', 'website', 'html')`,
    ),
    check('chk_news_sources_health', sql`${table.healthStatus} in ('ok', 'degraded', 'down')`),
  ],
);

export const newsArticles = pgTable(
  'news_articles',
  {
    id: uuid().primaryKey().defaultRandom(),
    sourceId: uuid()
      .notNull()
      .references(() => newsSources.id, { onDelete: 'cascade' }),
    externalId: text(),
    canonicalUrl: text().notNull(),
    contentHash: text().notNull(),
    asset: text().notNull(),
    relatedCoins: text('related_coins')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    title: text().notNull(),
    summary: text().notNull(),
    content: text().notNull(),
    publishedAt: timestamp({ withTimezone: true }).notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    analysisEnqueuedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_news_articles_canonical_url').on(table.canonicalUrl),
    uniqueIndex('uq_news_articles_content_hash').on(table.contentHash),
    check('chk_news_articles_asset', sql`${table.asset} in ('BTC', 'ETH', 'SOL')`),
    index('idx_news_articles_asset_published_at').on(table.asset, table.publishedAt.desc()),
    index('idx_news_articles_related_coins').using('gin', table.relatedCoins),
    index('idx_news_articles_source_published_at').on(table.sourceId, table.publishedAt.desc()),
  ],
);

export const newsSentiments = pgTable(
  'news_sentiments',
  {
    id: uuid().primaryKey().defaultRandom(),
    newsId: uuid()
      .notNull()
      .references(() => newsArticles.id, { onDelete: 'cascade' }),
    sentiment: text().notNull(),
    score: numeric({ precision: 5, scale: 4 }).notNull(),
    confidence: numeric({ precision: 5, scale: 4 }).notNull(),
    eventType: text().notNull(),
    summary: text().notNull(),
    model: text().notNull(),
    promptVersion: text().notNull(),
    tokenUsageJson: jsonb().$type<{
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    } | null>(),
    analyzedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_news_sentiments_news_model_prompt').on(
      table.newsId,
      table.model,
      table.promptVersion,
    ),
    check(
      'chk_news_sentiments_label',
      sql`${table.sentiment} in ('positive', 'neutral', 'negative')`,
    ),
    check('chk_news_sentiments_score', sql`${table.score} >= -1 and ${table.score} <= 1`),
    check(
      'chk_news_sentiments_confidence',
      sql`${table.confidence} >= 0 and ${table.confidence} <= 1`,
    ),
    index('idx_news_sentiments_analyzed_at').on(table.analyzedAt.desc()),
  ],
);

export const newsCrawlSettings = pgTable(
  'news_crawl_settings',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sourceType: text().notNull().default('rss'),
    assetsJson: jsonb().$type<string[]>().notNull().default(['BTC', 'ETH', 'SOL']),
    refreshIntervalMinutes: integer().notNull().default(5),
    isCrawling: boolean().notNull().default(false),
    lastCrawlAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('uq_news_crawl_settings_user_id').on(table.userId),
    check(
      'chk_news_crawl_settings_source_type',
      sql`${table.sourceType} in ('rss', 'json_api', 'website', 'html')`,
    ),
    check(
      'chk_news_crawl_settings_interval',
      sql`${table.refreshIntervalMinutes} in (1, 2, 3, 4, 5)`,
    ),
  ],
);
