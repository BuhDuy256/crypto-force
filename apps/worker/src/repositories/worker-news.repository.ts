import {
  DEFAULT_NEWS_SOURCES,
  rawNewsItemSchema,
  newsSentimentResultSchema,
  type RawNewsItem,
  type EngineNewsSentimentItem,
  type NewsAsset,
  type NewsSentimentResult,
} from '@crypto-force/shared';
import type { Pool } from 'pg';
import { z } from 'zod';

const sourceSchema = z.object({ id: z.uuid(), enabled: z.boolean() });
const articleSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  summary: z.string(),
  content: z.string(),
  asset: rawNewsItemSchema.shape.asset,
});

export function createWorkerNewsRepository(pool: Pool) {
  return {
    async listSentimentForBacktest(input: {
      asset: NewsAsset;
      fromMs: number;
      toMs: number;
      model?: string | undefined;
      promptVersion?: string | undefined;
    }): Promise<EngineNewsSentimentItem[]> {
      const hasPinnedVersion =
        input.model !== undefined &&
        input.model.length > 0 &&
        input.promptVersion !== undefined &&
        input.promptVersion.length > 0;
      const result = hasPinnedVersion
        ? await pool.query<EngineNewsSentimentItem>(
            `SELECT "publishedAtMs", score, confidence FROM (
              SELECT DISTINCT ON (a.id) a.id, a.published_at,
                (extract(epoch FROM a.published_at) * 1000)::float8 AS "publishedAtMs",
                s.score::float8 AS score, s.confidence::float8 AS confidence
              FROM news_articles a JOIN news_sentiments s ON s.news_id = a.id
              WHERE (a.related_coins @> ARRAY[$1]::text[] OR (cardinality(a.related_coins) = 0 AND a.asset = $1))
                AND a.published_at >= to_timestamp($2 / 1000.0)
                AND a.published_at <= to_timestamp($3 / 1000.0)
              ORDER BY a.id,
                CASE WHEN s.model = $4 AND s.prompt_version = $5 THEN 0 ELSE 1 END,
                s.analyzed_at DESC, s.id DESC
            ) latest ORDER BY published_at ASC, id ASC`,
            [input.asset, input.fromMs, input.toMs, input.model, input.promptVersion],
          )
        : await pool.query<EngineNewsSentimentItem>(
            `SELECT "publishedAtMs", score, confidence FROM (
              SELECT DISTINCT ON (a.id) a.id, a.published_at,
                (extract(epoch FROM a.published_at) * 1000)::float8 AS "publishedAtMs",
                s.score::float8 AS score, s.confidence::float8 AS confidence
              FROM news_articles a JOIN news_sentiments s ON s.news_id = a.id
              WHERE (a.related_coins @> ARRAY[$1]::text[] OR (cardinality(a.related_coins) = 0 AND a.asset = $1))
                AND a.published_at >= to_timestamp($2 / 1000.0)
                AND a.published_at <= to_timestamp($3 / 1000.0)
              ORDER BY a.id, s.analyzed_at DESC, s.id DESC
            ) latest ORDER BY published_at ASC, id ASC`,
            [input.asset, input.fromMs, input.toMs],
          );

      return result.rows;
    },
    async findPendingAnalysis(sourceId: string): Promise<string[]> {
      const result = await pool.query<{ id: string }>(
        'SELECT id FROM news_articles WHERE source_id = $1 AND analysis_enqueued_at IS NULL ORDER BY created_at, id LIMIT 100',
        [sourceId],
      );

      return result.rows.map((row) => row.id);
    },
    async markAnalysisPending(newsId: string) {
      await pool.query('UPDATE news_articles SET analysis_enqueued_at = null WHERE id = $1', [
        newsId,
      ]);
    },
    async markAnalysisEnqueued(newsId: string) {
      await pool.query('UPDATE news_articles SET analysis_enqueued_at = now() WHERE id = $1', [
        newsId,
      ]);
    },
    async ensureDefaultSources() {
      for (const source of DEFAULT_NEWS_SOURCES)
        await pool.query(
          'INSERT INTO news_sources (source_key, name, source_type, feed_url, assets_json) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (source_key) DO NOTHING',
          [
            source.sourceKey,
            source.name,
            source.sourceType,
            source.feedUrl,
            JSON.stringify(source.assets),
          ],
        );
    },
    async findSourceByKey(sourceKey: string) {
      const result = await pool.query<Record<string, unknown>>(
        'SELECT id, enabled FROM news_sources WHERE source_key = $1',
        [sourceKey],
      );

      return result.rows[0] ? sourceSchema.parse(result.rows[0]) : null;
    },
    async recordSourceSuccess(sourceKey: string) {
      await pool.query(
        "UPDATE news_sources SET health_status = 'ok', consecutive_failures = 0, last_success_at = now(), last_error_code = null, updated_at = now() WHERE source_key = $1",
        [sourceKey],
      );
    },
    async recordSourceFailure(sourceKey: string, errorCode: string) {
      await pool.query(
        "UPDATE news_sources SET consecutive_failures = consecutive_failures + 1, health_status = CASE WHEN consecutive_failures + 1 >= 3 THEN 'down' ELSE 'degraded' END, last_failure_at = now(), last_error_code = $2, updated_at = now() WHERE source_key = $1",
        [sourceKey, errorCode],
      );
    },
    async insertArticleIfNew(sourceId: string, item: RawNewsItem): Promise<string | null> {
      const article = rawNewsItemSchema.parse(item);
      const relatedCoins = article.relatedCoins ?? [article.asset];
      const result = await pool.query<{ id: string }>(
        'INSERT INTO news_articles (source_id, external_id, canonical_url, content_hash, asset, related_coins, title, summary, content, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id',
        [
          sourceId,
          article.externalId ?? null,
          article.canonicalUrl,
          article.rawPayloadHash,
          article.asset,
          relatedCoins,
          article.title,
          article.summary,
          article.content,
          article.publishedAt,
        ],
      );

      return result.rows[0]?.id ?? null;
    },
    async findArticleById(newsId: string) {
      const result = await pool.query<Record<string, unknown>>(
        'SELECT id, title, summary, content, asset FROM news_articles WHERE id = $1',
        [newsId],
      );

      return result.rows[0] ? articleSchema.parse(result.rows[0]) : null;
    },
    async findCachedSentiment(
      newsId: string,
      model: string,
      promptVersion: string,
    ): Promise<NewsSentimentResult | null> {
      const result = await pool.query<Record<string, unknown>>(
        'SELECT sentiment, score::float8 AS score, confidence::float8 AS confidence, event_type AS "eventType", summary, model, prompt_version AS "promptVersion", token_usage_json AS "tokenUsage" FROM news_sentiments WHERE news_id = $1 AND model = $2 AND prompt_version = $3',
        [newsId, model, promptVersion],
      );

      return result.rows[0] ? newsSentimentResultSchema.parse(result.rows[0]) : null;
    },
    async saveSentiment(newsId: string, input: NewsSentimentResult) {
      const result = newsSentimentResultSchema.parse(input);

      await pool.query(
        'INSERT INTO news_sentiments (news_id, sentiment, score, confidence, event_type, summary, model, prompt_version, token_usage_json) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (news_id, model, prompt_version) DO NOTHING',
        [
          newsId,
          result.sentiment,
          result.score,
          result.confidence,
          result.eventType,
          result.summary,
          result.model,
          result.promptVersion,
          result.tokenUsage ? JSON.stringify(result.tokenUsage) : null,
        ],
      );
    },
  };
}

export type WorkerNewsRepository = ReturnType<typeof createWorkerNewsRepository>;
