// Injected transport failure, false success, and ignored HTTP status made boundary tests fail.
// Tests News normalization and HTTP adapters against local HTTP servers.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-providers.test.ts
// Expected values: docs/build/feat/news/implementation/plan/task-04-news-providers-and-river-sentiment-analyzer.md.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { rawNewsItemSchema } from '@crypto-force/shared';
import {
  canonicalizeNewsUrl,
  computeNewsContentHash,
  detectNewsAssets,
} from '../src/news/news-normalizer';
import { createNewsProviderRegistry } from '../src/news/news-provider-registry';
import { createRssNewsProvider } from '../src/news/rss-news-provider';
import { createJsonApiNewsProvider } from '../src/news/json-api-news-provider';

afterEach(() => vi.useRealTimers());
it('preserves meaningful query values', () => {
  expect(canonicalizeNewsUrl('https://example.com/story?next=/')).toBe(
    'https://example.com/story?next=/',
  );
});
it('normalizes URLs and content hashes', () => {
  expect(
    canonicalizeNewsUrl(
      'https://EXAMPLE.com/story/?utm_source=x&utm_medium=y&ref=a&fbclid=b&gclid=c&mc_cid=d&mc_eid=e&keep=1#part',
    ),
  ).toBe('https://example.com/story?keep=1');
  expect(computeNewsContentHash(' Bitcoin  News ', 'HELLO\nWORLD')).toBe(
    '6ab9453ace6ad28edccfac78ee48930b65984c8954a6ed085c0a6b14e33c2398',
  );
  expect(computeNewsContentHash('bitcoin news', 'hello world')).toBe(
    '6ab9453ace6ad28edccfac78ee48930b65984c8954a6ed085c0a6b14e33c2398',
  );
  expect(computeNewsContentHash('a', 'b')).toMatch(/^[a-f0-9]{64}$/);
});
it.each([
  ['BTC', '', '', 'BTC'],
  ['Bitcoin', '', '', 'BTC'],
  ['Ethereum', '', '', 'ETH'],
  ['Ether', '', '', 'ETH'],
  ['ETH', '', '', 'ETH'],
  ['Solana', '', '', 'SOL'],
  ['SOL', '', '', 'SOL'],
  ['console ethanol', '', '', null],
  ['Solana', 'Bitcoin', '', 'SOL'],
  ['none', 'Ether', 'Bitcoin', 'ETH'],
  ['none', '', 'Bitcoin', 'BTC'],
])('detects assets in field order: %s %s %s', (title, summary, content, asset) => {
  expect(detectNewsAssets(title, summary, content)[0] ?? null).toBe(asset);
});

it('detects all relatedCoins across title, summary, and content without duplicates', () => {
  expect(
    detectNewsAssets('Bitcoin and Ethereum rally', 'Solana follows BTC higher', 'ETH gains'),
  ).toEqual(['BTC', 'ETH', 'SOL']);
  expect(detectNewsAssets('Weather forecast', 'Sunny day', '')).toEqual([]);
});

it('registers default RSS and JSON API providers via createNewsProviderRegistry and supports custom factories', async () => {
  await withFeed(
    '<rss><channel><item><title>Bitcoin and Ethereum rally</title><link>https://example.com/multi</link><description>BTC and ETH rise</description><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate><guid>m-1</guid></item></channel></rss>',
    200,
    async (rssUrl) => {
      const defaultRegistry = createNewsProviderRegistry([
        {
          sourceKey: 'coindesk-rss',
          name: 'CoinDesk',
          sourceType: 'rss',
          feedUrl: rssUrl,
          assets: ['BTC', 'ETH'],
        },
        {
          sourceKey: 'cv-api',
          name: 'CV',
          sourceType: 'json_api',
          feedUrl: 'https://example.test/api',
          assets: ['ETH'],
        },
        {
          sourceKey: 'unregistered-web',
          name: 'Web',
          sourceType: 'website',
          feedUrl: 'https://example.test/web',
          assets: ['SOL'],
        },
      ]);

      expect([...defaultRegistry.keys()]).toEqual(['coindesk-rss', 'cv-api']);
      expect(defaultRegistry.get('coindesk-rss')?.sourceType).toBe('rss');
      expect(defaultRegistry.get('cv-api')?.sourceType).toBe('json_api');
      const items = await defaultRegistry.get('coindesk-rss')?.fetchLatest({});

      expect(items?.[0]).toMatchObject({
        asset: 'BTC',
        relatedCoins: ['BTC', 'ETH'],
      });

      const customProvider = {
        sourceKey: 'custom-web',
        sourceType: 'website' as const,
        fetchLatest: () => Promise.resolve([]),
      };
      const customRegistry = createNewsProviderRegistry(
        [
          {
            sourceKey: 'custom-web',
            name: 'Custom',
            sourceType: 'website',
            feedUrl: 'https://example.test/web',
            assets: ['SOL'],
          },
        ],
        { website: () => customProvider },
      );

      expect(customRegistry.get('custom-web')).toBe(customProvider);
    },
  );
});

async function withFeed(body: string, status: number, action: (url: string) => Promise<void>) {
  const server = createServer((_request, response) => {
    response.writeHead(status);
    response.end(body);
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('The test server has no TCP address.');

  try {
    await action(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      }),
    );
  }
}

it('parses RSS and removes HTML and unsupported assets', async () => {
  await withFeed(
    '<rss><channel><item><title>Bitcoin rises</title><link>https://example.com/a/</link><description><![CDATA[<p>Bitcoin market</p>]]></description><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate><guid>rss-1</guid></item><item><title>Weather</title></item></channel></rss>',
    200,
    async (feedUrl) => {
      const rows = await createRssNewsProvider({ sourceKey: 'rss', feedUrl }).fetchLatest({});

      expect(rows).toHaveLength(1);
      expect(rawNewsItemSchema.parse(rows[0])).toMatchObject({
        asset: 'BTC',
        summary: 'Bitcoin market',
        externalId: 'rss-1',
        publishedAt: '2025-12-01T00:00:00.000Z',
      });
    },
  );
});
it('parses Atom entries', async () => {
  await withFeed(
    '<feed><entry><title>Ethereum update</title><link href="https://example.com/eth"/><summary>Ether update</summary><updated>2025-12-01T00:00:00Z</updated><id>atom-1</id></entry></feed>',
    200,
    async (feedUrl) => {
      expect(await createRssNewsProvider({ sourceKey: 'atom', feedUrl }).fetchLatest({})).toEqual([
        expect.objectContaining({
          asset: 'ETH',
          externalId: 'atom-1',
          canonicalUrl: 'https://example.com/eth',
        }),
      ]);
    },
  );
});
const article = {
  title: 'Solana update',
  url: 'https://example.com/sol',
  description: 'SOL market',
  publishedAt: '2025-12-01T00:00:00Z',
};

it.each([
  JSON.stringify([article]),
  ...['articles', 'data', 'news'].map((key) => JSON.stringify({ [key]: [article] })),
])('parses JSON feed %s', async (body) => {
  await withFeed(body, 200, async (feedUrl) => {
    const rows = await createJsonApiNewsProvider({ sourceKey: 'json', feedUrl }).fetchLatest({});

    expect(rows).toHaveLength(1);
    expect(rawNewsItemSchema.parse(rows[0])).toMatchObject({
      asset: 'SOL',
      title: 'Solana update',
    });
  });
});
it.each(['rss', 'json'] as const)('rejects HTTP errors and malformed %s', async (kind) => {
  const create = kind === 'rss' ? createRssNewsProvider : createJsonApiNewsProvider;

  const validBody =
    kind === 'rss'
      ? '<rss><channel><item><title>Bitcoin</title><link>https://example.com/a</link><description>Bitcoin market</description><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate></item></channel></rss>'
      : '[]';

  await withFeed(validBody, 500, async (feedUrl) => {
    await expect(create({ sourceKey: kind, feedUrl }).fetchLatest({})).rejects.toThrow();
  });
  await withFeed('<broken', 200, async (feedUrl) => {
    await expect(create({ sourceKey: kind, feedUrl }).fetchLatest({})).rejects.toThrow();
  });
});
it.each(['rss', 'json'] as const)('times out a stalled %s request', async (kind) => {
  const server = createServer(() => {
    /* The server deliberately does not send headers. */
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('The test server has no TCP address.');
  const create = kind === 'rss' ? createRssNewsProvider : createJsonApiNewsProvider;

  try {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const promise = create({
      sourceKey: kind,
      feedUrl: `http://127.0.0.1:${address.port}`,
      timeoutMs: 50,
    }).fetchLatest({});
    const assertion = expect(promise).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(51);
    await assertion;
  } finally {
    vi.useRealTimers();
    server.closeAllConnections();
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  }
});
