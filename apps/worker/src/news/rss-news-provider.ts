import { NewsSourceHttpError } from './news-source-error';
import { rawNewsItemSchema, type NewsProvider, type RawNewsItem } from '@crypto-force/shared';
import { XMLParser } from 'fast-xml-parser';
import { SyntaxValidator } from 'fast-xml-validator';
import { z } from 'zod';
import { canonicalizeNewsUrl, computeNewsContentHash, detectNewsAssets } from './news-normalizer';

interface RssNewsProviderOptions {
  sourceKey: string;
  feedUrl: string;
  timeoutMs?: number;
}

const recordSchema = z.record(z.string(), z.unknown());

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  const object = recordSchema.safeParse(value);

  return object.success ? text(object.data['#text']) : '';
}

export function createRssNewsProvider(options: RssNewsProviderOptions): NewsProvider {
  return {
    sourceKey: options.sourceKey,
    sourceType: 'rss',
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
        const xml = await response.text();

        SyntaxValidator.validate(xml);

        const root = recordSchema.parse(
          new XMLParser({ ignoreAttributes: false, processEntities: false }).parse(xml),
        );
        const atom = root['feed'] !== undefined;
        const container = atom
          ? recordSchema.parse(root['feed'])
          : recordSchema.parse(recordSchema.parse(root['rss'])['channel']);
        const items = container[atom ? 'entry' : 'item'];
        const rows: RawNewsItem[] = [];

        for (const value of items === undefined ? [] : Array.isArray(items) ? items : [items]) {
          const item = recordSchema.parse(value);
          const title = text(item['title']);
          const summary = text(item['summary'] ?? item['description'] ?? item['content'] ?? title)
            .replace(/<[^>]*>/g, '')
            .trim();
          const content = text(item['content:encoded'] ?? item['content'] ?? summary)
            .replace(/<[^>]*>/g, '')
            .trim();
          const relatedCoins = detectNewsAssets(title, summary, content);
          const asset = relatedCoins[0];

          if (!asset) continue;
          const links = Array.isArray(item['link']) ? item['link'] : [item['link']];
          const link = atom
            ? links
                .map((value) => recordSchema.parse(value))
                .find((value) => !value['@_rel'] || value['@_rel'] === 'alternate')?.['@_href']
            : item['link'];

          rows.push(
            rawNewsItemSchema.parse({
              sourceKey: options.sourceKey,
              externalId: text(item['id'] ?? item['guid']) || null,
              canonicalUrl: canonicalizeNewsUrl(text(link)),
              asset,
              relatedCoins,
              title,
              summary,
              content,
              publishedAt: new Date(
                text(item['pubDate'] ?? item['published'] ?? item['updated']),
              ).toISOString(),
              rawPayloadHash: computeNewsContentHash(title, content),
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
