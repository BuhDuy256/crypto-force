import { rawNewsItemSchema, type NewsProvider, type RawNewsItem } from '@crypto-force/shared';
import { z } from 'zod';
import { NewsSourceHttpError } from './news-source-error';
import { canonicalizeNewsUrl, computeNewsContentHash, detectNewsAssets } from './news-normalizer';

interface RedditJsonNewsProviderOptions {
  sourceKey: string;
  feedUrl: string;
  timeoutMs?: number;
}

const redditPostSchema = z.object({
  id: z.string(),
  title: z.string(),
  selftext: z.string().optional(),
  url: z.string().optional(),
  permalink: z.string().optional(),
  created_utc: z.number(),
});
const redditListingSchema = z.object({
  data: z.object({
    children: z.array(z.object({ data: redditPostSchema })),
  }),
});

type RedditPost = z.infer<typeof redditPostSchema>;

const REDDIT_ORIGIN = 'https://www.reddit.com';

function cleanText(value: string | undefined): string {
  return (value ?? '').replace(/<[^>]*>/g, '').trim();
}

function resolvePostUrl(post: RedditPost): string | null {
  if (post.url && /^https?:\/\//i.test(post.url)) return post.url;

  if (post.permalink) return new URL(post.permalink, REDDIT_ORIGIN).toString();

  return null;
}

export function createRedditJsonNewsProvider(options: RedditJsonNewsProviderOptions): NewsProvider {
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
        const listing = redditListingSchema.parse(await response.json());
        const rows: RawNewsItem[] = [];

        for (const { data: post } of listing.data.children) {
          const link = resolvePostUrl(post);

          if (!link) continue;
          const body = cleanText(post.selftext) || post.title.trim();
          const relatedCoins = detectNewsAssets(post.title, body, body);
          const asset = relatedCoins[0];

          if (!asset) continue;
          rows.push(
            rawNewsItemSchema.parse({
              sourceKey: options.sourceKey,
              externalId: post.id,
              canonicalUrl: canonicalizeNewsUrl(link),
              asset,
              relatedCoins,
              title: post.title,
              summary: body,
              content: body,
              publishedAt: new Date(post.created_utc * 1000).toISOString(),
              rawPayloadHash: computeNewsContentHash(post.title, body),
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
