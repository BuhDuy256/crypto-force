import { NewsSourceHttpError } from './news-source-error';
import { rawNewsItemSchema, type NewsProvider, type RawNewsItem } from '@crypto-force/shared';
import { z } from 'zod';
import { canonicalizeNewsUrl, computeNewsContentHash, detectNewsAssets } from './news-normalizer';

interface JsonApiNewsProviderOptions {
  sourceKey: string;
  feedUrl: string;
  timeoutMs?: number;
}

const articleSchema = z.object({
  title: z.string(),
  url: z.string(),
  description: z.string().optional(),
  summary: z.string().optional(),
  content: z.string().optional(),
  publishedAt: z.string().optional(),
  published_at: z.string().optional(),
  pubDate: z.string().optional(),
  id: z.union([z.string(), z.number()]).optional(),
});
const articlesSchema = z.array(articleSchema);
const feedSchema = z.union([
  articlesSchema,
  z.object({ articles: articlesSchema }),
  z.object({ data: articlesSchema }),
  z.object({ news: articlesSchema }),
]);

export function createJsonApiNewsProvider(options: JsonApiNewsProviderOptions): NewsProvider {
  return {
    sourceKey: options.sourceKey,
    sourceType: 'json_api',
    async fetchLatest({ signal }) {
      const controller = new AbortController();
      const abort = () => {
        controller.abort();
      };

      signal?.throwIfAborted();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, options.timeoutMs ?? 10_000);

      try {
        const response = await fetch(options.feedUrl, { signal: controller.signal });

        if (!response.ok) throw new NewsSourceHttpError(response.status);
        const parsed = feedSchema.parse(await response.json());
        const articles = Array.isArray(parsed)
          ? parsed
          : 'articles' in parsed
            ? parsed.articles
            : 'data' in parsed
              ? parsed.data
              : parsed.news;
        const rows: RawNewsItem[] = [];

        for (const article of articles) {
          const summary = (
            article.summary ??
            article.description ??
            article.content ??
            article.title
          )
            .replace(/<[^>]*>/g, '')
            .trim();
          const content = (article.content ?? summary).replace(/<[^>]*>/g, '').trim();
          const relatedCoins = detectNewsAssets(article.title, summary, content);
          const asset = relatedCoins[0];

          if (!asset) continue;
          rows.push(
            rawNewsItemSchema.parse({
              sourceKey: options.sourceKey,
              externalId: article.id === undefined ? null : String(article.id),
              canonicalUrl: canonicalizeNewsUrl(article.url),
              asset,
              relatedCoins,
              title: article.title,
              summary,
              content,
              publishedAt: new Date(
                article.publishedAt ?? article.published_at ?? article.pubDate ?? '',
              ).toISOString(),
              rawPayloadHash: computeNewsContentHash(article.title, content),
            }),
          );
        }

        return rows;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}
