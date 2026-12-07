// @vitest-environment happy-dom
/**
 * Checks NewsPage crawl settings controls, start/stop crawl mutations, double-click guard,
 * 503 queue error recovery without focus theft, NewsSourcesDrawer toggles and warnings,
 * SourcesExtractionPanel unavailable template controls without simulated metrics, the informational
 * boundary, and StrategyEnginePage sentiment handoff (append and new modes).
 * Environment: happy-dom with React Router MemoryRouter, TanStack Query, Sonner Toaster,
 * and MSW HTTP handlers.
 * Fault checks:
 * - The original UI failed the unavailable-template and ETH/SOL condition tests.
 * - Product mutant: removing the in-flight crawlActionInFlightRef guard in NewsPage.tsx caused the
 *   rapid double-click test to fail with expected 2 to be 1 for POST /api/news/crawl/start.
 * - Simulated MSW fault: returning HTTP 500 from the PATCH /api/news/sources/:id MSW handler
 *   failed the NewsSourcesDrawer toggle test (toggleCalls remained [] and the CoinDesk article
 *   stayed visible).
 * Run: pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx.
 * Expected results: docs/UCs/news.md (NW-08 to NW-14, NW-17, NW-34, NW-36 to NW-43, NW-45, NW-46, NW-49, NW-59, NW-61).
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  NewsArticle,
  NewsCrawlConfig,
  NewsFeedResponse,
  NewsSentimentSummary24h,
  NewsSourceItem,
  NewsSourcesResponse,
  StartCrawlResponse,
  UpdateNewsCrawlConfigInput,
} from '@crypto-force/shared';
import { Toaster } from '~/components/ui/sonner';
import { NewsPage } from '~/pages/News/NewsPage';
import { StrategyEnginePage } from '~/pages/StrategyEngine/StrategyEnginePage';
import { writeStrategyDraft } from '~/utils/strategy-draft';

const server = setupServer();

const TEST_USER = { id: 'user-news-1', name: 'News Tester', email: 'news@example.com' };

const SOURCE_COINDESK: NewsSourceItem = {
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
};

const SOURCE_BLOCKWORKS: NewsSourceItem = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  sourceKey: 'blockworks-rss',
  name: 'Blockworks',
  sourceType: 'rss',
  feedUrl: 'https://blockworks.co/feed',
  assets: ['BTC', 'ETH'],
  enabled: true,
  healthStatus: 'down',
  consecutiveFailures: 3,
  lastSuccessAt: '2025-05-18T08:00:00.000Z',
  lastFailureAt: '2025-05-18T10:35:00.000Z',
  lastErrorCode: 'UPSTREAM_TIMEOUT',
};

const ARTICLE_BTC: NewsArticle = {
  id: '11111111-1111-4111-8111-111111111111',
  sourceId: SOURCE_COINDESK.id,
  sourceKey: SOURCE_COINDESK.sourceKey,
  sourceName: SOURCE_COINDESK.name,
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
  sourceId: SOURCE_BLOCKWORKS.id,
  sourceKey: SOURCE_BLOCKWORKS.sourceKey,
  sourceName: SOURCE_BLOCKWORKS.name,
  sourceType: 'rss',
  canonicalUrl: 'https://blockworks.co/news/eth-pectra-upgrade',
  asset: 'ETH',
  title: 'Ethereum Pectra testnet upgrade live, developers eye final launch',
  summary: 'Raw RSS summary of Ethereum Pectra testnet.',
  publishedAt: '2025-05-18T10:32:00.000Z',
  fetchedAt: '2025-05-18T10:33:00.000Z',
  sentiment: {
    sentiment: 'positive',
    score: 0.64,
    confidence: 0.82,
    eventType: 'protocol_upgrade',
    summary: 'Pectra has run stably on Sepolia testnet; mainnet is targeted for late May.',
    model: 'river-v1',
    promptVersion: 'news-sentiment-v1',
    tokenUsage: null,
    analyzedAt: '2025-05-18T10:34:00.000Z',
  },
};

const DEFAULT_SUMMARY: NewsSentimentSummary24h = {
  asOf: '2025-05-18T10:45:00.000Z',
  articlesAnalysed: 1248,
  averageConfidence: 0.78,
  distribution: { positivePercent: 58, neutralPercent: 27, negativePercent: 15 },
  deltaVsPrevious24h: { positivePts: 6, negativePts: -4 },
  topEventTypes: [{ eventType: 'etf_fund_flow', sharePercent: 28 }],
  sourceCoverage: { respondingCount: 1, activeCount: 2, coveragePercent: 50 },
};

const DEFAULT_CRAWL_CONFIG: NewsCrawlConfig = {
  sourceType: 'website',
  assets: ['BTC', 'ETH', 'SOL'],
  refreshIntervalMinutes: 1,
  isCrawling: false,
  lastCrawlAt: null,
  updatedAt: '2025-05-18T10:45:00.000Z',
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

function makeSourcesResponse(sources: NewsSourceItem[]): NewsSourcesResponse {
  const enabled = sources.filter((source) => source.enabled);

  return {
    sources,
    enabledCount: enabled.length,
    totalCount: sources.length,
    failingEnabledCount: enabled.filter((source) => source.healthStatus !== 'ok').length,
  };
}

function makeFeedResponse(articles: NewsArticle[], hiddenByDisabledSources = 0): NewsFeedResponse {
  const positive = articles.filter((item) => item.sentiment?.sentiment === 'positive').length;
  const neutral = articles.filter((item) => item.sentiment?.sentiment === 'neutral').length;
  const negative = articles.filter((item) => item.sentiment?.sentiment === 'negative').length;

  return {
    items: articles,
    counts: { all: articles.length, positive, neutral, negative },
    totalLast24h: articles.length + hiddenByDisabledSources,
    hiddenByDisabledSources,
    asOf: '2025-05-18T10:45:00.000Z',
    nextCursor: null,
  };
}

function mountApp(initialPath: '/news' | '/strategy' = '/news') {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  const router = createMemoryRouter(
    [
      {
        id: 'routes/workspace-layout',
        loader: () => ({ user: TEST_USER }),
        HydrateFallback: () => null,
        children: [
          { path: '/news', element: <NewsPage /> },
          { path: '/strategy', element: <StrategyEnginePage /> },
        ],
      },
    ],
    { initialEntries: [initialPath] },
  );

  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toaster position="bottom-right" />
      </QueryClientProvider>,
    );
  });

  return router;
}

function findButtonByExactText(text: string, container: ParentNode = document): HTMLButtonElement {
  const buttons = [...container.querySelectorAll('button')];
  const match = buttons.find((button) => button.textContent.replace(/\s+/g, ' ').trim() === text);

  if (!match) {
    throw new Error(`Missing button with exact text "${text}".`);
  }

  return match;
}

function findButtonStartingWith(text: string, container: ParentNode = document): HTMLButtonElement {
  const buttons = [...container.querySelectorAll('button')];
  const match = buttons.find((button) =>
    button.textContent.replace(/\s+/g, ' ').trim().startsWith(text),
  );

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
  localStorage.clear();
  toast.dismiss();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);

  server.use(
    http.get('/api/news/feed', () =>
      HttpResponse.json(makeFeedResponse([ARTICLE_BTC, ARTICLE_ETH])),
    ),
    http.get('/api/news/sentiment-summary', () => HttpResponse.json(DEFAULT_SUMMARY)),
    http.get('/api/news/sources', () =>
      HttpResponse.json(makeSourcesResponse([SOURCE_COINDESK, SOURCE_BLOCKWORKS])),
    ),
    http.get('/api/news/crawl-config', () => HttpResponse.json(DEFAULT_CRAWL_CONFIG)),
    http.get('/api/news/articles/:id', ({ params }) => {
      const found = [ARTICLE_BTC, ARTICLE_ETH].find((item) => item.id === params.id);

      return found
        ? HttpResponse.json(found)
        : HttpResponse.json(
            { error: { code: 'NEWS_ARTICLE_NOT_FOUND', message: 'Not found.' } },
            { status: 404 },
          );
    }),
    http.get('/api/strategies', () => HttpResponse.json({ items: [], totalCount: 0 })),
  );
});

afterEach(() => {
  toast.dismiss();
  act(() => {
    root.unmount();
  });
  host.remove();
  client.clear();
  server.resetHandlers();
  vi.unstubAllGlobals();
});

describe('NewsPage controls, sources drawer, extraction panel, and strategy handoff', () => {
  it('updates crawl settings and sends only one start request on rapid double-click (NW-09 to NW-12, NW-59)', async () => {
    let currentConfig: NewsCrawlConfig = { ...DEFAULT_CRAWL_CONFIG };
    const configUpdates: UpdateNewsCrawlConfigInput[] = [];
    let startRequests = 0;
    let resolveStart: ((response: Response) => void) | null = null;

    server.use(
      http.get('/api/news/crawl-config', () => HttpResponse.json(currentConfig)),
      http.put('/api/news/crawl-config', async ({ request }) => {
        const body = (await request.json()) as UpdateNewsCrawlConfigInput;

        configUpdates.push(body);
        currentConfig = {
          ...currentConfig,
          sourceType: body.sourceType,
          assets: body.assets,
          refreshIntervalMinutes: body.refreshIntervalMinutes,
          updatedAt: '2025-05-18T10:46:00.000Z',
        };

        return HttpResponse.json(currentConfig);
      }),
      http.post('/api/news/crawl/start', () => {
        startRequests += 1;

        return new Promise<Response>((resolve) => {
          resolveStart = resolve;
        });
      }),
    );

    mountApp('/news');

    await vi.waitFor(
      () => {
        expect(findButtonByExactText('RSS', host)).toBeInstanceOf(HTMLButtonElement);
        expect(findButtonByExactText('Start crawl', host)).toBeInstanceOf(HTMLButtonElement);
      },
      { timeout: 5000 },
    );

    await act(async () => {
      findButtonByExactText('RSS', host).click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(configUpdates).toHaveLength(1);
      expect(findButtonByExactText('RSS', host).getAttribute('aria-pressed')).toBe('true');
    });

    expect(configUpdates[0]).toEqual({
      sourceType: 'rss',
      assets: ['BTC', 'ETH', 'SOL'],
      refreshIntervalMinutes: 1,
    });

    const assetsSelect = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Assets"], #news-crawl-assets',
    );

    expect(assetsSelect).not.toBeNull();

    await act(async () => {
      if (assetsSelect !== null) {
        assetsSelect.value = 'BTC';
        assetsSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(configUpdates).toHaveLength(2);
      expect(assetsSelect?.value).toBe('BTC');
    });

    expect(configUpdates[1]).toEqual({
      sourceType: 'rss',
      assets: ['BTC'],
      refreshIntervalMinutes: 1,
    });

    await act(async () => {
      findButtonByExactText('3', host).click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(configUpdates).toHaveLength(3);
      expect(findButtonByExactText('3', host).getAttribute('aria-pressed')).toBe('true');
    });

    expect(configUpdates[2]).toEqual({
      sourceType: 'rss',
      assets: ['BTC'],
      refreshIntervalMinutes: 3,
    });

    const startButton = findButtonByExactText('Start crawl', host);

    await act(async () => {
      startButton.click();
      startButton.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const busyButton = findButtonStartingWith('Starting', host);

      expect(busyButton.textContent.trim()).toBe('Starting\u2026');
      expect(busyButton.disabled).toBe(true);
      expect(busyButton.getAttribute('aria-busy')).toBe('true');
    });

    expect(startRequests).toBe(1);

    await act(async () => {
      currentConfig = {
        ...currentConfig,
        isCrawling: true,
        lastCrawlAt: '2025-05-18T10:47:00.000Z',
        updatedAt: '2025-05-18T10:47:00.000Z',
      };
      resolveStart?.(
        HttpResponse.json({
          config: currentConfig,
          enqueuedJobIds: ['job-1'],
        } satisfies StartCrawlResponse),
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const stopButton = findButtonByExactText('Stop crawl', host);

      expect(stopButton.disabled).toBe(false);
    });
  });

  it('stops crawl while keeping loaded articles visible (NW-13)', async () => {
    let stopRequests = 0;
    let currentConfig: NewsCrawlConfig = { ...DEFAULT_CRAWL_CONFIG, isCrawling: true };

    server.use(
      http.get('/api/news/crawl-config', () => HttpResponse.json(currentConfig)),
      http.post('/api/news/crawl/stop', () => {
        stopRequests += 1;
        currentConfig = { ...currentConfig, isCrawling: false };

        return HttpResponse.json(currentConfig);
      }),
    );

    mountApp('/news');

    await vi.waitFor(() => {
      expect(findButtonByExactText('Stop crawl', host)).toBeInstanceOf(HTMLButtonElement);
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
      expect(host.textContent).toContain('Ethereum Pectra testnet upgrade live');
    });

    await act(async () => {
      findButtonByExactText('Stop crawl', host).click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(stopRequests).toBe(1);
      expect(findButtonByExactText('Start crawl', host)).toBeInstanceOf(HTMLButtonElement);
    });

    expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    expect(host.textContent).toContain('Ethereum Pectra testnet upgrade live');
  });

  it('recovers cleanly on HTTP 503 queue failure without leaking internal text or stealing focus (NW-08, NW-17, NW-49)', async () => {
    let resolveStart: ((response: Response) => void) | null = null;

    server.use(
      http.post(
        '/api/news/crawl/start',
        () =>
          new Promise<Response>((resolve) => {
            resolveStart = resolve;
          }),
      ),
    );

    mountApp('/news');

    await vi.waitFor(() => {
      expect(findButtonByExactText('Start crawl', host)).toBeInstanceOf(HTMLButtonElement);
      expect(findButtonByExactText('Configure sources', host)).toBeInstanceOf(HTMLButtonElement);
    });

    const configureButton = findButtonByExactText('Configure sources', host);

    await act(async () => {
      findButtonByExactText('Start crawl', host).click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(resolveStart).not.toBeNull();
    });

    await act(async () => {
      configureButton.focus();
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(configureButton);

    await act(async () => {
      resolveStart?.(
        HttpResponse.json(
          { error: { code: 'NEWS_QUEUE_UNAVAILABLE', message: 'Redis down' } },
          { status: 503 },
        ),
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const startButton = findButtonByExactText('Start crawl', host);
      const alert = host.querySelector('[role="alert"]');

      expect(startButton.disabled).toBe(false);
      expect(alert?.textContent).toContain(
        'News crawl service is temporarily unavailable. Try again shortly.',
      );
    });

    expect(document.activeElement).toBe(configureButton);
    expect(document.body.textContent).not.toContain('Redis down');
  });

  it('toggles sources in NewsSourcesDrawer, warns when all are off, and shows down note (NW-14, NW-34, NW-36 to NW-40, NW-61)', async () => {
    let sourcesState: NewsSourceItem[] = [{ ...SOURCE_COINDESK }, { ...SOURCE_BLOCKWORKS }];
    const toggleCalls: Array<{ id: string; enabled: boolean }> = [];

    server.use(
      http.get('/api/news/sources', () => HttpResponse.json(makeSourcesResponse(sourcesState))),
      http.get('/api/news/feed', () => {
        const enabledIds = new Set(
          sourcesState.filter((source) => source.enabled).map((source) => source.id),
        );
        const allArticles = [ARTICLE_BTC, ARTICLE_ETH];
        const visible = allArticles.filter((article) => enabledIds.has(article.sourceId));

        return HttpResponse.json(makeFeedResponse(visible, allArticles.length - visible.length));
      }),
      http.patch('/api/news/sources/:id', async ({ params, request }) => {
        const body = (await request.json()) as { enabled: boolean };
        const id = String(params.id);

        toggleCalls.push({ id, enabled: body.enabled });
        sourcesState = sourcesState.map((source) =>
          source.id === id ? { ...source, enabled: body.enabled } : source,
        );
        const updated = sourcesState.find((source) => source.id === id);

        if (!updated) {
          return HttpResponse.json(
            { error: { code: 'NEWS_SOURCE_NOT_FOUND', message: 'Missing source' } },
            { status: 404 },
          );
        }

        return HttpResponse.json(updated);
      }),
    );

    mountApp('/news');

    await vi.waitFor(() => {
      expect(findButtonByExactText('Configure sources', host)).toBeInstanceOf(HTMLButtonElement);
      expect(host.textContent).toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });

    const configureButton = findButtonByExactText('Configure sources', host);

    await act(async () => {
      configureButton.focus();
      configureButton.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]');

      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain('News sources');
      expect(dialog?.textContent).toContain(
        'Didn\u2019t respond on the last crawl. It is retried automatically.',
      );
    });

    const dialog = document.querySelector('[role="dialog"]');

    expect(dialog).not.toBeNull();
    const sourceRows = [...(dialog?.querySelectorAll('li') ?? [])];

    expect(sourceRows).toHaveLength(2);
    expect(sourceRows[0]?.textContent).toContain('CoinDesk');
    expect(sourceRows[0]?.textContent).toContain('RSS');
    expect(sourceRows[0]?.textContent).toContain('BTC, ETH, SOL');
    expect(sourceRows[1]?.textContent).toContain('Blockworks');
    expect(sourceRows[1]?.textContent).toContain('RSS');
    expect(sourceRows[1]?.textContent).toContain('BTC, ETH');

    expect(dialog?.querySelector('input[type="url"], input[type="text"]')).toBeNull();
    const dialogButtons = [...(dialog?.querySelectorAll('button') ?? [])];

    expect(
      dialogButtons.some((button) => /add.*(url|website|source)/i.test(button.textContent.trim())),
    ).toBe(false);

    const switches = [...(dialog?.querySelectorAll<HTMLButtonElement>('[role="switch"]') ?? [])];

    expect(switches).toHaveLength(2);
    expect(switches[0]?.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      switches[0]?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(toggleCalls).toEqual([{ id: SOURCE_COINDESK.id, enabled: false }]);
      expect(host.textContent).not.toContain("BlackRock's Bitcoin ETF sees $200M inflows");
    });

    const updatedSwitches = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="switch"]'),
    ];

    await act(async () => {
      updatedSwitches[1]?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const alert = document.querySelector('[role="dialog"] [role="alert"]');

      expect(alert).not.toBeNull();
      expect(alert?.textContent).toContain(
        'All sources are off. News stays empty until you turn at least one back on.',
      );
    });

    await act(async () => {
      const target =
        document.activeElement ?? document.querySelector('[role="dialog"]') ?? document;

      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    expect(document.activeElement).toBe(configureButton);
  });

  it('shows source health without simulated template metrics or an active Restore action', async () => {
    mountApp('/news');
    await vi.waitFor(
      () => {
        expect(host.textContent).toContain('2 of 2 sources on');
      },
      { timeout: 5000 },
    );
    await act(async () => {
      findButtonByExactText('Show details', host).click();
      await Promise.resolve();
    });
    const panel = host.querySelector('[aria-labelledby="news-sources-extraction-heading"]');

    expect(panel?.textContent).toContain('2 of 2 sources on');
    expect(panel?.textContent).toContain('1 not responding');
    expect(panel?.textContent).toContain('not available yet');
    expect(findButtonByExactText('Restore', panel ?? host).disabled).toBe(true);
    expect(panel?.querySelector('pre')).toBeNull();
    expect(panel?.textContent).not.toContain('v1.4.2');
    expect(panel?.textContent).not.toContain('11.9%');
    expect(panel?.textContent).not.toContain('active');
    await act(async () => {
      findButtonByExactText('Hide details', host).click();
      await Promise.resolve();
    });
    expect(panel?.querySelector('#news-sources-extraction-body')).toBeNull();
  });

  it.each(['ETH', 'SOL'])(
    'uses the selected %s asset for the strategy condition',
    async (asset) => {
      server.use(
        http.get('/api/news/crawl-config', () =>
          HttpResponse.json({ ...DEFAULT_CRAWL_CONFIG, assets: [asset] }),
        ),
      );
      const router = mountApp('/news');

      await vi.waitFor(() => {
        expect(host.textContent).toContain(`Add ${asset} sentiment condition`);
      });
      const link = [...host.querySelectorAll<HTMLAnchorElement>('a')].find(
        (item) => item.textContent.trim() === `Add ${asset} sentiment condition`,
      );

      await act(async () => {
        link?.click();
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe('/strategy');
      });
      expect(host.querySelector<HTMLTextAreaElement>('#strategy-prompt')?.value).toBe(
        `Only enter when the 24-hour news sentiment for ${asset} is positive.`,
      );
    },
  );
  it('hands off sentiment condition and sample strategy to StrategyEnginePage (NW-41, NW-42, NW-43)', async () => {
    writeStrategyDraft(
      window.localStorage,
      {
        editId: null,
        inputMode: 'prompt',
        prompt: 'Go LONG BTC when RSI(14) < 30.',
        url: '',
        tags: [],
        saveName: '',
        hasShort: false,
        savedAt: '10:30',
      },
      TEST_USER.id,
    );

    const appendRouter = mountApp('/news');

    await vi.waitFor(() => {
      expect(findButtonByExactText('Add sentiment condition', host).disabled).toBe(true);
    });

    await act(async () => {
      const select = host.querySelector<HTMLSelectElement>('#news-condition-asset');

      if (select !== null) {
        select.value = 'BTC';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await Promise.resolve();
    });

    const addConditionLink = [...host.querySelectorAll<HTMLAnchorElement>('a')].find(
      (link) => link.textContent.trim() === 'Add BTC sentiment condition',
    );

    expect(addConditionLink).toBeDefined();

    await act(async () => {
      addConditionLink?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(appendRouter.state.location.pathname).toBe('/strategy');
      const textarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

      expect(textarea?.value).toBe(
        'Go LONG BTC when RSI(14) < 30. Only enter when the 24-hour news sentiment for BTC is positive.',
      );
      expect(window.localStorage.getItem('cf.condition')).toBeNull();
    });

    act(() => {
      root.unmount();
    });
    client.clear();
    root = createRoot(host);

    const router = mountApp('/news');

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Start BTC sample strategy');
    });

    const sampleLink = [...host.querySelectorAll<HTMLAnchorElement>('a')].find(
      (link) => link.textContent.trim() === 'Start BTC sample strategy',
    );

    expect(sampleLink).toBeDefined();

    await act(async () => {
      sampleLink?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/strategy');
      const textarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

      expect(textarea?.value).toBe(
        'Go LONG BTC when the 24-hour news sentiment turns positive and the price closes above MA(50). Exit when sentiment turns negative. Stop loss 2%.',
      );
      expect(window.localStorage.getItem('cf.condition')).toBeNull();
    });

    act(() => {
      root.unmount();
    });
    client.clear();
    root = createRoot(host);
    localStorage.clear();

    const routerFromDrawer = mountApp('/news');

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Ethereum Pectra testnet upgrade live');
    });

    const ethHeadline = findButtonStartingWith('Ethereum Pectra testnet upgrade live', host);

    await act(async () => {
      ethHeadline.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]');

      expect(dialog?.textContent).toContain('Add ETH sentiment as a condition');
    });

    const addEthLink = [...document.querySelectorAll<HTMLAnchorElement>('[role="dialog"] a')].find(
      (link) => link.textContent.trim() === 'Add ETH sentiment as a condition',
    );

    expect(addEthLink).toBeDefined();

    await act(async () => {
      addEthLink?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(routerFromDrawer.state.location.pathname).toBe('/strategy');
      const textarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

      expect(textarea?.value).toBe(
        'Only enter when the 24-hour news sentiment for ETH is positive.',
      );
      expect(window.localStorage.getItem('cf.condition')).toBeNull();
    });
  });

  it('tracks concurrent source toggles independently without locking switches or dropping errors', async () => {
    const pendingResolvers = new Map<string, (response: Response) => void>();

    server.use(
      http.patch('/api/news/sources/:id', ({ params }) => {
        const id = String(params.id);

        return new Promise<Response>((resolve) => {
          pendingResolvers.set(id, resolve);
        });
      }),
    );

    mountApp('/news');

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Configure sources');
    });

    await act(async () => {
      findButtonByExactText('Configure sources', host).click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="dialog"] [role="switch"]')).toHaveLength(2);
    });

    const switches = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="switch"]'),
    ];

    await act(async () => {
      switches[0]?.click();
      switches[1]?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(pendingResolvers.size).toBe(2);
      const currentSwitches = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="switch"]'),
      ];

      expect(currentSwitches[0]?.disabled).toBe(true);
      expect(currentSwitches[1]?.disabled).toBe(true);
    });

    await act(async () => {
      pendingResolvers.get(SOURCE_COINDESK.id)?.(
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Database write failed' } },
          { status: 500 },
        ),
      );
      pendingResolvers.get(SOURCE_BLOCKWORKS.id)?.(
        HttpResponse.json({ ...SOURCE_BLOCKWORKS, enabled: false }),
      );
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const currentSwitches = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [role="switch"]'),
      ];

      expect(currentSwitches[0]?.disabled).toBe(false);
      expect(currentSwitches[1]?.disabled).toBe(false);
      const alert = document.querySelector('[role="dialog"] [role="alert"]');

      expect(alert?.textContent).toContain('Could not update news source. Try again.');
    });
  });
});
