import { z } from 'zod';

const nonEmptyTextSchema = z.string().trim().min(1);
const httpUrlSchema = z.url({ protocol: /^https?$/ });
const isoDatetimeSchema = z.iso.datetime();
const countSchema = z.number().int().nonnegative();
const percentSchema = z.number().min(0).max(100);

export const newsAssetSchema = z.enum(['BTC', 'ETH', 'SOL']);
export const newsSourceTypeSchema = z.enum(['rss', 'json_api', 'website', 'html']);
export const newsSentimentLabelSchema = z.enum(['positive', 'neutral', 'negative']);
export const newsEventTypeSchema = z.enum([
  'etf_fund_flow',
  'market_trend',
  'protocol_upgrade',
  'regulation',
  'partnership',
  'security_incident',
  'macro',
  'other',
]);
export const newsRefreshIntervalMinutesSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
export const newsSourceHealthSchema = z.enum(['ok', 'degraded', 'down']);

const newsTokenUsageSchema = z.strictObject({
  promptTokens: countSchema,
  completionTokens: countSchema,
  totalTokens: countSchema,
});

export const rawNewsItemSchema = z.strictObject({
  sourceKey: nonEmptyTextSchema,
  externalId: nonEmptyTextSchema.nullable().optional(),
  canonicalUrl: httpUrlSchema,
  asset: newsAssetSchema,
  relatedCoins: z.array(newsAssetSchema).min(1).optional(),
  title: nonEmptyTextSchema,
  summary: nonEmptyTextSchema,
  content: nonEmptyTextSchema,
  publishedAt: isoDatetimeSchema,
  rawPayloadHash: nonEmptyTextSchema,
});

export const newsSentimentResultSchema = z.strictObject({
  sentiment: newsSentimentLabelSchema,
  score: z.number().min(-1).max(1),
  confidence: z.number().min(0).max(1),
  eventType: newsEventTypeSchema,
  summary: nonEmptyTextSchema,
  model: nonEmptyTextSchema,
  promptVersion: nonEmptyTextSchema,
  tokenUsage: newsTokenUsageSchema.nullable().optional(),
});

const newsArticleSentimentSchema = newsSentimentResultSchema.extend({
  analyzedAt: isoDatetimeSchema,
});

export const newsArticleSchema = z.strictObject({
  id: z.uuid(),
  sourceId: z.uuid(),
  sourceKey: nonEmptyTextSchema,
  sourceName: nonEmptyTextSchema,
  sourceType: newsSourceTypeSchema,
  canonicalUrl: httpUrlSchema,
  asset: newsAssetSchema,
  relatedCoins: z.array(newsAssetSchema).min(1).optional(),
  title: nonEmptyTextSchema,
  summary: nonEmptyTextSchema,
  publishedAt: isoDatetimeSchema,
  fetchedAt: isoDatetimeSchema,
  sentiment: newsArticleSentimentSchema.nullable(),
});

export const newsSentimentSummaryQuerySchema = z.strictObject({
  asset: newsAssetSchema.optional(),
});

export const newsFeedQuerySchema = z.strictObject({
  asset: newsAssetSchema.optional(),
  sentiment: z.enum(['all', 'positive', 'neutral', 'negative']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: nonEmptyTextSchema.optional(),
});

export const newsFeedResponseSchema = z.strictObject({
  items: z.array(newsArticleSchema),
  counts: z.strictObject({
    all: countSchema,
    positive: countSchema,
    neutral: countSchema,
    negative: countSchema,
  }),
  totalLast24h: countSchema,
  hiddenByDisabledSources: countSchema,
  asOf: isoDatetimeSchema,
  nextCursor: nonEmptyTextSchema.nullable(),
});

const newsEventShareSchema = z.strictObject({
  eventType: newsEventTypeSchema,
  sharePercent: percentSchema,
});

export const newsSentimentSummary24hSchema = z.strictObject({
  asOf: isoDatetimeSchema,
  articlesAnalysed: countSchema,
  averageConfidence: z.number().min(0).max(1).nullable(),
  distribution: z.strictObject({
    positivePercent: percentSchema,
    neutralPercent: percentSchema,
    negativePercent: percentSchema,
  }),
  deltaVsPrevious24h: z.strictObject({
    positivePts: z.number(),
    negativePts: z.number(),
  }),
  topEventTypes: z.array(newsEventShareSchema).max(5),
  sourceCoverage: z.strictObject({
    respondingCount: countSchema,
    activeCount: countSchema,
    coveragePercent: percentSchema,
  }),
});

export const newsSourceItemSchema = z.strictObject({
  id: z.uuid(),
  sourceKey: nonEmptyTextSchema,
  name: nonEmptyTextSchema,
  sourceType: newsSourceTypeSchema,
  feedUrl: httpUrlSchema,
  assets: z.array(newsAssetSchema).min(1),
  enabled: z.boolean(),
  healthStatus: newsSourceHealthSchema,
  consecutiveFailures: countSchema,
  lastSuccessAt: isoDatetimeSchema.nullable(),
  lastFailureAt: isoDatetimeSchema.nullable(),
  lastErrorCode: nonEmptyTextSchema.nullable(),
});

export const newsSourcesResponseSchema = z.strictObject({
  sources: z.array(newsSourceItemSchema),
  enabledCount: countSchema,
  totalCount: countSchema,
  failingEnabledCount: countSchema,
});

export const toggleNewsSourceInputSchema = z.strictObject({
  enabled: z.boolean(),
});

const newsCrawlConfigFields = {
  sourceType: newsSourceTypeSchema,
  assets: z.array(newsAssetSchema).min(1),
  refreshIntervalMinutes: newsRefreshIntervalMinutesSchema,
};

export const newsCrawlConfigSchema = z.strictObject({
  ...newsCrawlConfigFields,
  isCrawling: z.boolean(),
  lastCrawlAt: isoDatetimeSchema.nullable(),
  updatedAt: isoDatetimeSchema,
});

export const updateNewsCrawlConfigInputSchema = z.strictObject(newsCrawlConfigFields);

export const startCrawlResponseSchema = z.strictObject({
  config: newsCrawlConfigSchema,
  enqueuedJobIds: z.array(nonEmptyTextSchema),
});

export const newsCollectJobPayloadSchema = z.strictObject({
  sourceKey: nonEmptyTextSchema,
  triggeredBy: z.enum(['schedule', 'manual']),
  requestedAt: isoDatetimeSchema,
  userId: nonEmptyTextSchema.optional(),
});

export const newsAnalyzeJobPayloadSchema = z.strictObject({
  newsId: z.uuid(),
  model: nonEmptyTextSchema,
  promptVersion: nonEmptyTextSchema,
  requestedAt: isoDatetimeSchema,
});

export type NewsAsset = z.infer<typeof newsAssetSchema>;
export type NewsSourceType = z.infer<typeof newsSourceTypeSchema>;
export type NewsSentimentLabel = z.infer<typeof newsSentimentLabelSchema>;
export type NewsEventType = z.infer<typeof newsEventTypeSchema>;
export type NewsRefreshIntervalMinutes = z.infer<typeof newsRefreshIntervalMinutesSchema>;
export type NewsSourceHealth = z.infer<typeof newsSourceHealthSchema>;
export type RawNewsItem = z.infer<typeof rawNewsItemSchema>;
export type NewsSentimentResult = z.infer<typeof newsSentimentResultSchema>;
export type NewsArticle = z.infer<typeof newsArticleSchema>;
export type NewsFeedQuery = z.infer<typeof newsFeedQuerySchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
export type NewsSentimentSummary24h = z.infer<typeof newsSentimentSummary24hSchema>;
export type NewsSourceItem = z.infer<typeof newsSourceItemSchema>;
export type NewsSourcesResponse = z.infer<typeof newsSourcesResponseSchema>;
export type ToggleNewsSourceInput = z.infer<typeof toggleNewsSourceInputSchema>;
export type NewsCrawlConfig = z.infer<typeof newsCrawlConfigSchema>;
export type UpdateNewsCrawlConfigInput = z.infer<typeof updateNewsCrawlConfigInputSchema>;
export type StartCrawlResponse = z.infer<typeof startCrawlResponseSchema>;
export type NewsCollectJobPayload = z.infer<typeof newsCollectJobPayloadSchema>;
export type NewsAnalyzeJobPayload = z.infer<typeof newsAnalyzeJobPayloadSchema>;
