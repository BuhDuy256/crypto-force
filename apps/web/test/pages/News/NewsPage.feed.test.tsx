// @vitest-environment happy-dom
/**
 * Checks NewsPage feed table, sentiment filtering, empty states, load error recovery,
 * Sentiment last 24h summary, and ArticleDetailDrawer interaction and focus return.
 * Environment: happy-dom with React Router MemoryRouter, TanStack Query, and MSW HTTP handlers.
 * Fault check: passing false to useReturnFocus in NewsPage caused the Escape focus-return test
 * to fail with document.activeElement on body instead of headlineButton.
 * Run: pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx.
 * Fault check: the original feed failed the pagination and pending-filter tests.
 * The pending-filter test also failed when the busy region contained its status message.
 * Expected results: News use cases and UI conventions for feed, sentiment summary, and article drawer.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  NewsArticle,
  NewsCrawlConfig,
  NewsFeedResponse,
  NewsSentimentSummary24h,
  NewsSourcesResponse,
} from '@crypto-force/shared';
import { NewsPage } from '~/pages/News/NewsPage';

const server = setupServer();

const ARTICLE_BTC: NewsArticle = {
  id: '11111111-1111-4111-8111-111111111111',
  sourceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  sourceKey: 'coindesk-rss',
  sourceName: 'CoinDesk',
  sourceType: 'rss',
  canonicalUrl: 'https://www.coindesk.com/markets/btc-etf-inflows',
  asset: 'BTC',
  title: "BlackRock's Bitcoin ETF sees $200M inflows as BTC holds above $69K",
  summary: 'Raw RSS summary of Bitcoin ETF inflows.',
  publishedAt: '2025-05-18T10:40:00.000Z',
  fetchedAt: '2025-05-18T10:41:00.000Z',
  sentiment: {
    sentiment: 'positive',
    score: 0.72,
    confidence: 0.86,
    eventType: 'etf_fund_flow',
    summary: 'Inflows into US spot Bitcoin ETFs keep rising, led by BlackRock IBIT.',
    model: 'river-v1',
    promptVersion: 'news-sentiment-v1',
    tokenUsage: null,
    analyzedAt: '2025-05-18T10:42:00.000Z',
  },
};

const ARTICLE_ETH: NewsArticle = {
  id: '22222222-2222-4222-8222-222222222222',
  sourceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  sourceKey: 'cointelegraph-rss',
  sourceName: 'Cointelegraph',
  sourceType: 'rss',
  canonicalUrl: 'https://cointelegraph.com/news/eth-roadmap',
  asset: 'ETH',
  title: 'Vitalik outlines roadmap for Ethereum scaling post-Pectra',
  summary: 'Raw RSS summary of Ethereum scaling roadmap.',
  publishedAt: '2025-05-18T10:15:00.000Z',
  fetchedAt: '2025-05-18T10:16:00.000Z',
  sentiment: {
    sentiment: 'neutral',
    score: 0.08,
    confidence: 0.74,
    eventType: 'protocol_upgrade',
    summary: 'Vitalik Buterin shared where Ethereum scaling goes after the Pectra upgrade.',
    model: 'river-v1',
    promptVersion: 'news-sentiment-v1',
    tokenUsage: null,
    analyzedAt: '2025-05-18T10:17:00.000Z',
  },
};

const ARTICLE_SOL: NewsArticle = {
  id: '33333333-3333-4333-8333-333333333333',
  sourceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  sourceKey: 'decrypt-rss',
  sourceName: 'Decrypt',
  sourceType: 'rss',
  canonicalUrl: 'https://decrypt.co/solana-fees-drop',
  asset: 'SOL',
  title: 'Solana network fees drop 60% amid lower memecoin activity',
  summary: 'Raw RSS summary of Solana fee drop.',
  publishedAt: '2025-05-18T10:28:00.000Z',
  fetchedAt: '2025-05-18T10:29:00.000Z',
  sentiment: {
    sentiment: 'negative',
    score: -0.58,
    confidence: 0.81,
    eventType: 'market_trend',
    summary: 'Transaction fees on Solana fell sharply as memecoin trading slowed.',
    model: 'river-v1',
    promptVersion: 'news-sentiment-v1',
    tokenUsage: null,
    analyzedAt: '2025-05-18T10:30:00.000Z',
  },
};

const DEFAULT_FEED: NewsFeedResponse = {
  items: [ARTICLE_BTC, ARTICLE_ETH, ARTICLE_SOL],
  counts: { all: 3, positive: 1, neutral: 1, negative: 1 },
  totalLast24h: 5,
  hiddenByDisabledSources: 2,
  asOf: '2025-05-18T10:45:00.000Z',
  nextCursor: null,
};

const DEFAULT_SUMMARY: NewsSentimentSummary24h = {
  asOf: '2025-05-18T10:45:00.000Z',
  articlesAnalysed: 1248,
  averageConfidence: 0.78,
  distribution: { positivePercent: 58, neutralPercent: 27, negativePercent: 15 },
  deltaVsPrevious24h: { positivePts: 6, negativePts: -4 },
  topEventTypes: [
    { eventType: 'etf_fund_flow', sharePercent: 28 },
    { eventType: 'market_trend', sharePercent: 23 },
    { eventType: 'protocol_upgrade', sharePercent: 22 },
  ],
  sourceCoverage: { respondingCount: 3, activeCount: 4, coveragePercent: 75 },
};

const DEFAULT_SOURCES: NewsSourcesResponse = {
  sources: [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sourceKey: 'coindesk-rss',
      name: 'CoinDesk',
      sourceType: 'rss',
      feedUrl: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
      assets: ['BTC', 'ETH', 'SOL'],
      enabled: true,
      healthStatus: 'ok',
      consecutiveFailures: 0,
      lastSuccessAt: '2025-05-18T10:40:00.000Z',
      lastFailureAt: null,
      lastErrorCode: null,
    },
  ],
  enabledCount: 1,
  totalCount: 1,
  failingEnabledCount: 0,
};

const DEFAULT_CRAWL_CONFIG: NewsCrawlConfig = {
  sourceType: 'rss',
  assets: ['BTC', 'ETH', 'SOL'],
  refreshIntervalMinutes: 1,
  isCrawling: false,
  lastCrawlAt: null,
  updatedAt: '2025-05-18T10:45:00.000Z',
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

function mountNewsPage(): void {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  const router = createMemoryRouter(
    [
      { path: '/news', element: <NewsPage /> },
      { path: '/strategy', element: <div>Strategy Engine Target</div> },
    ],
    { initialEntries: ['/news'] },
  );

  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
}

function findButtonByText(text: string): HTMLButtonElement {
  const buttons = [...document.querySelectorAll('button')];
  const match = buttons.find((button) => button.textContent.trim().startsWith(text));

  if (!match) {
    throw new Error(`Missing button starting with "${text}".`);
  }

  return match;
}

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);

  server.use(
    http.get('/api/news/feed', () => HttpResponse.json(DEFAULT_FEED)),
    http.get('/api/news/sentiment-summary', () => HttpResponse.json(DEFAULT_SUMMARY)),
    http.get('/api/news/sources', () => HttpResponse.json(DEFAULT_SOURCES)),
    http.get('/api/news/crawl-config', () => HttpResponse.json(DEFAULT_CRAWL_CONFIG)),
    http.get('/api/news/articles/:id', ({ params }) => {
      const found = [ARTICLE_BTC, ARTICLE_ETH, ARTICLE_SOL].find((item) => item.id === params.id);

      return found
        ? HttpResponse.json(found)
        : HttpResponse.json(
            { error: { code: 'NEWS_ARTICLE_NOT_FOUND', message: 'Not found.' } },
            { status: 404 },
          );
    }),
  );
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  client.clear();
  server.resetHandlers();
  vi.unstubAllGlobals();
});

describe('NewsPage feed, sentiment rail, and article drawer', () => {
  it('loads the next page, preserves articles on failure, and resets pagination for a new filter', async () => {
    const requests: string[] = [];
    let failNextPage = true;

    server.use(
      http.get('/api/news/feed', ({ request }) => {
        const url = new URL(request.url);

        requests.push(url.search);

        if (url.searchParams.get('sentiment') === 'negative') {
          return HttpResponse.json({ ...DEFAULT_FEED, items: [ARTICLE_SOL], nextCursor: null });
        }

        if (url.searchParams.get('cursor') === 'page-two') {
          if (failNextPage) {
            return HttpResponse.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Failure.' } },
              { status: 500 },
            );
          }

          return HttpResponse.json({
            ...DEFAULT_FEED,
            items: [ARTICLE_BTC, ARTICLE_ETH],
            nextCursor: null,
          });
        }

        return HttpResponse.json({ ...DEFAULT_FEED, items: [ARTICLE_BTC], nextCursor: 'page-two' });
      }),
    );
    mountNewsPage();
    await vi.waitFor(
      () => {
        expect(findButtonByText('Load more')).toBeInstanceOf(HTMLButtonElement);
      },
      { timeout: 5000 },
    );
    await act(async () => {
      findButtonByText('Load more').click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Could not load more articles');
    });
    expect(host.textContent).toContain(ARTICLE_BTC.title);
    failNextPage = false;
    await act(async () => {
      findButtonByText('Retry loading more').click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain(ARTICLE_ETH.title);
    });
    expect(host.querySelectorAll('[aria-labelledby="news-feed-heading"] tbody tr')).toHaveLength(2);
    expect(requests).toContain('?cursor=page-two');
    expect(host.textContent).not.toContain('Load more');
    await act(async () => {
      findButtonByText('Negative').click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain(ARTICLE_SOL.title);
    });
    expect(host.textContent).not.toContain(ARTICLE_BTC.title);
    expect(requests.at(-1)).toBe('?sentiment=negative');
  });

  it('labels previous results while a sentiment filter request is pending', async () => {
    let resolveFilter: ((response: Response) => void) | undefined;

    server.use(
      http.get('/api/news/feed', ({ request }) => {
        if (new URL(request.url).searchParams.get('sentiment') === 'positive') {
          return new Promise<Response>((resolve) => {
            resolveFilter = resolve;
          });
        }

        return HttpResponse.json(DEFAULT_FEED);
      }),
    );
    mountNewsPage();
    await vi.waitFor(() => {
      expect(host.textContent).toContain(ARTICLE_SOL.title);
    });
    await act(async () => {
      findButtonByText('Positive').click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(resolveFilter).toBeDefined();
    });
    const feed = host.querySelector('[aria-labelledby="news-feed-heading"]');

    expect(feed?.querySelector('[role="status"]')?.closest('[aria-busy="true"]')).toBeNull();
    expect(feed?.querySelector('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
    expect(feed?.querySelector('[role="status"]')?.textContent).toContain('previous results');
    expect(feed?.textContent).toContain(ARTICLE_SOL.title);
    await act(async () => {
      resolveFilter?.(HttpResponse.json({ ...DEFAULT_FEED, items: [ARTICLE_BTC] }));
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(feed?.querySelector('[aria-busy]')?.getAttribute('aria-busy')).toBe('false');
    });
    expect(feed?.textContent).not.toContain(ARTICLE_SOL.title);
    expect(feed?.textContent).not.toContain('previous results');
  });

  it('renders Incoming news table with 5 columns and sentiment filter counts', async () => {
    mountNewsPage();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });

    const headers = [
      ...host.querySelectorAll('section[aria-labelledby="news-feed-heading"] thead th'),
    ].map((cell) => cell.textContent.trim());

    expect(headers).toEqual(['Time', 'Asset', 'Headline', 'Sentiment', 'Source']);

    const filterGroup = host.querySelector('[role="group"][aria-label="Filter by sentiment"]');

    expect(filterGroup).not.toBeNull();
    const filterTexts = [...(filterGroup?.querySelectorAll('button') ?? [])].map((btn) =>
      btn.textContent.replace(/\s+/g, ' ').trim(),
    );

    expect(filterTexts).toEqual(['All 3', 'Positive 1', 'Neutral 1', 'Negative 1']);

    const bodyRows = [
      ...host.querySelectorAll('section[aria-labelledby="news-feed-heading"] tbody tr'),
    ];

    expect(bodyRows).toHaveLength(3);
    expect(bodyRows[0]?.textContent).toContain('Positive');
    expect(bodyRows[1]?.textContent).toContain('Neutral');
    expect(bodyRows[2]?.textContent).toContain('Negative');

    expect(host.textContent).toContain('2 articles hidden from sources you turned off');
    expect(findButtonByText('Manage sources')).toBeInstanceOf(HTMLButtonElement);
  });

  it('filters feed when user clicks a sentiment chip', async () => {
    const requestedUrls: string[] = [];

    server.use(
      http.get('/api/news/feed', ({ request }) => {
        const url = new URL(request.url);

        requestedUrls.push(`${url.pathname}${url.search}`);

        if (url.searchParams.get('sentiment') === 'positive') {
          return HttpResponse.json({
            ...DEFAULT_FEED,
            items: [ARTICLE_BTC],
          });
        }

        return HttpResponse.json(DEFAULT_FEED);
      }),
    );

    mountNewsPage();

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Solana network fees drop 60%');
    });

    const positiveButton = findButtonByText('Positive');

    await act(async () => {
      positiveButton.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(requestedUrls).toContain('/api/news/feed?sentiment=positive');
      expect(host.textContent).not.toContain('Solana network fees drop 60%');
    });

    const selectedPositive = findButtonByText('Positive');

    expect(selectedPositive.getAttribute('aria-pressed')).toBe('true');
    expect(selectedPositive.className).toContain('bg-primary');
    expect(selectedPositive.className).toContain('text-primary-foreground');
    expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
  });

  it('renders empty state for all-sources-off and for empty filter result', async () => {
    server.use(
      http.get('/api/news/sources', () =>
        HttpResponse.json({
          sources: [],
          enabledCount: 0,
          totalCount: 1,
          failingEnabledCount: 0,
        } satisfies NewsSourcesResponse),
      ),
      http.get('/api/news/feed', () =>
        HttpResponse.json({
          ...DEFAULT_FEED,
          items: [],
          counts: { all: 0, positive: 0, neutral: 0, negative: 0 },
          totalLast24h: 0,
          hiddenByDisabledSources: 0,
        } satisfies NewsFeedResponse),
      ),
    );

    mountNewsPage();

    await vi.waitFor(() => {
      const status = [...host.querySelectorAll('[role="status"]')].find(
        (item) =>
          item.textContent.includes('All news sources are off') ||
          item.textContent.includes('No negative articles'),
      );

      expect(status?.textContent).toContain('All news sources are off');
      expect(status?.textContent).toContain('Configure sources');
    });

    act(() => {
      root.unmount();
    });
    client.clear();
    root = createRoot(host);

    server.use(
      http.get('/api/news/sources', () => HttpResponse.json(DEFAULT_SOURCES)),
      http.get('/api/news/feed', ({ request }) => {
        const url = new URL(request.url);

        if (url.searchParams.get('sentiment') === 'negative') {
          return HttpResponse.json({
            ...DEFAULT_FEED,
            items: [],
            counts: { all: 2, positive: 1, neutral: 1, negative: 0 },
            hiddenByDisabledSources: 0,
          } satisfies NewsFeedResponse);
        }

        return HttpResponse.json({
          ...DEFAULT_FEED,
          items: [ARTICLE_BTC, ARTICLE_ETH],
          counts: { all: 2, positive: 1, neutral: 1, negative: 0 },
          hiddenByDisabledSources: 0,
        } satisfies NewsFeedResponse);
      }),
    );

    mountNewsPage();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });

    await act(async () => {
      findButtonByText('Negative').click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const status = [...host.querySelectorAll('[role="status"]')].find(
        (item) =>
          item.textContent.includes('All news sources are off') ||
          item.textContent.includes('No negative articles'),
      );

      expect(status?.textContent).toContain('No negative articles from the sources you have on');
      expect(status?.textContent).toContain('Try another sentiment filter');
    });
  });

  it('renders load error state with Retry button without crashing', async () => {
    let attempts = 0;

    server.use(
      http.get('/api/news/feed', () => {
        attempts += 1;

        if (attempts === 1) {
          return HttpResponse.json(
            {
              error: {
                code: 'INTERNAL_ERROR',
                message: 'ECONNREFUSED 127.0.0.1:5432',
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json(DEFAULT_FEED);
      }),
    );

    mountNewsPage();

    await vi.waitFor(() => {
      const alert = host.querySelector('[role="alert"]');

      expect(alert).not.toBeNull();
      expect(alert?.textContent).not.toContain('ECONNREFUSED');
      expect(alert?.textContent).not.toContain('5432');
    });

    const retryButton = findButtonByText('Retry');

    await act(async () => {
      retryButton.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });
    expect(attempts).toBe(2);
  });

  it('renders Sentiment, last 24h without NaN when articlesAnalysed is 0', async () => {
    server.use(
      http.get('/api/news/sentiment-summary', () =>
        HttpResponse.json({
          asOf: '2025-05-18T10:45:00.000Z',
          articlesAnalysed: 0,
          averageConfidence: null,
          distribution: { positivePercent: 0, neutralPercent: 0, negativePercent: 0 },
          deltaVsPrevious24h: { positivePts: 0, negativePts: 0 },
          topEventTypes: [],
          sourceCoverage: { respondingCount: 0, activeCount: 0, coveragePercent: 0 },
        } satisfies NewsSentimentSummary24h),
      ),
    );

    mountNewsPage();

    await vi.waitFor(() => {
      const sentimentSection = host.querySelector(
        'section[aria-labelledby="news-sentiment-heading"]',
      );

      expect(sentimentSection).not.toBeNull();
      expect(sentimentSection?.textContent).toContain('Average confidence');
      expect(sentimentSection?.textContent).toContain('\u2014');
      expect(sentimentSection?.textContent).not.toContain('NaN');
    });

    const sentimentSection = host.querySelector(
      'section[aria-labelledby="news-sentiment-heading"]',
    );
    const dts = [...(sentimentSection?.querySelectorAll('dt') ?? [])];
    const dds = [...(sentimentSection?.querySelectorAll('dd') ?? [])];
    const confidenceIndex = dts.findIndex((dt) => dt.textContent.trim() === 'Average confidence');

    expect(confidenceIndex).toBeGreaterThanOrEqual(0);
    expect(dds[confidenceIndex]?.textContent.trim()).toBe('\u2014');
  });

  it('opens ArticleDetailDrawer on headline click, shows safe external link, and returns focus on Escape', async () => {
    mountNewsPage();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });

    const headlineButton = findButtonByText("BlackRock's Bitcoin ETF sees $200M inflows");

    await act(async () => {
      headlineButton.focus();
      headlineButton.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]');

      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain('Extracted summary');
      expect(dialog?.textContent).toContain('Sentiment score');
      expect(dialog?.textContent).toContain('+0.72');
      expect(dialog?.textContent).toContain('Add BTC sentiment as a condition');
    });

    const dialog = document.querySelector('[role="dialog"]');

    expect(dialog?.contains(document.activeElement)).toBe(true);

    const externalLink = dialog?.querySelector<HTMLAnchorElement>(
      'a[href="https://www.coindesk.com/markets/btc-etf-inflows"]',
    );

    expect(externalLink).not.toBeNull();
    expect(externalLink?.getAttribute('target')).toBe('_blank');
    expect(externalLink?.getAttribute('rel')).toBe('noopener noreferrer');

    await act(async () => {
      const target = document.activeElement ?? dialog ?? document;

      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    expect(document.activeElement).toBe(headlineButton);
  });
});
