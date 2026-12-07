// @vitest-environment happy-dom
/**
 * Faults changed evaluation, hid warnings, and created a run during navigation.
 * Checks the Search handoff through Router, Query, and MSW HTTP boundaries.
 * Uses isolated source snapshots. No development database is required.
 * Run the Web test command with this file path.
 * Expected fields follow the Discovery Re-test contract.
 */
import { seedStrategyLibrary } from '../../mocks/fixtures/strategy-backtest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupServer } from 'msw/node';
import { http, HttpResponse, ws } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoveryPage } from '~/pages/Discovery/DiscoveryPage';
import { BacktestPage } from '~/pages/Backtest/BacktestPage';
import { Toaster } from '~/components/ui/sonner';
import { searchBundle } from '../support/search-fixtures';
import { strategyHandlers } from '../../mocks/strategy.handlers';
import { backtestHandlers } from '../../mocks/backtest.handlers';
let emit: (value: string) => void = () => {};
const socket = ws.link('ws://localhost:3000/api/search/ws');
const server = setupServer(
  ...strategyHandlers,
  ...backtestHandlers,
  socket.addEventListener('connection', ({ client }) => {
    emit = (value) => {
      client.send(value);
    };
  }),
);
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
let router: ReturnType<typeof createMemoryRouter>;
let creates: unknown[];
const candidateId = '00000000-0000-4000-8000-000000000004';
const definition = {
  kind: 'rsi' as const,
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};

async function click(text: string) {
  await act(async () => {
    await Promise.resolve();
    const button = [...document.querySelectorAll('button')].find(
      (item) => item.textContent === text,
    );

    if (!button) throw new Error(`Missing button: ${text}`);
    button.click();
    await Promise.resolve();
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  creates = [];
  const bundle = searchBundle('10', '20');

  bundle.session.status = 'completed';
  bundle.session.activity = null;
  const summary = {
    id: candidateId,
    sessionId: bundle.session.id,
    sequence: 1,
    name: 'RSI 14',
    score: 80,
    netReturnPercent: 10,
    maxDrawdownPercent: -5,
    winRatePercent: 60,
    profitFactor: 1.85,
    sharpeRatio: 1.42,
    totalTrades: 12,
    fewTrades: false,
  };

  bundle.leaderboard.items = [summary];
  server.use(
    http.get('/api/backtests', () => HttpResponse.json({ runs: [] })),
    http.get('/api/backtests/active', () => HttpResponse.json({ run: null })),
    http.get('/api/search/sessions/active', () =>
      HttpResponse.json({ session: bundle.session, asOf: bundle.asOf }),
    ),
    http.get('/api/search/sessions', () =>
      HttpResponse.json({ items: [bundle.session], nextCursor: null, asOf: bundle.asOf }),
    ),
    http.get('/api/search/notifications', () =>
      HttpResponse.json({ items: [], nextCursor: null, asOf: bundle.asOf }),
    ),
    http.post('/api/search/preflight', async ({ request }) => {
      const raw = (await request.json()) as {
        configuration: typeof bundle.session.configuration;
        evaluation: typeof bundle.session.evaluation;
      };

      return HttpResponse.json({
        ...raw,
        domainSize: '1000',
        excludedCount: '0',
        requiredWarmupBars: 30,
        versions: bundle.session.input.versions,
        preflightDigest: 'checked',
      });
    }),
    http.get('/api/search/sessions/:id', ({ request }) =>
      HttpResponse.json({
        ...bundle,
        candidate: new URL(request.url).searchParams.has('candidateId')
          ? {
              id: candidateId,
              sessionId: bundle.session.id,
              sequence: 1,
              identity: 'rsi14',
              definition,
              state: 'accepted_success',
              metrics: summary,
              failure: null,
              acceptedAt: bundle.asOf,
              inTopK: true,
              eventRevision: '10',
              expiresAt: null,
            }
          : null,
      }),
    ),
    http.post('/api/search/sessions/:id/candidates/:candidateId/retest', () =>
      HttpResponse.json({
        sourceSessionId: bundle.session.id,
        sourceCandidateId: candidateId,
        strategyName: 'RSI 14',
        rules: ['BUY when RSI is at or below 30.'],
        libraryMatch: null,
        definition,
        evaluation: bundle.session.evaluation,
        versions: bundle.session.input.versions,
        candleDigest: 'a'.repeat(64),
        warningCode: 'SEARCH_RANGE_OVERLAP',
      }),
    ),
    http.get('/api/search/sessions/:id/audit', () =>
      HttpResponse.json(
        { error: { code: 'SEARCH_UNAVAILABLE', message: 'Audit unavailable.' } },
        { status: 404 },
      ),
    ),
    http.get('/api/search/sessions/:id/candidates/:candidateId/attempts', () =>
      HttpResponse.json({
        sessionId: bundle.session.id,
        eventRevision: '10',
        items: [],
        nextCursor: null,
        asOf: bundle.asOf,
      }),
    ),
    http.post('/api/backtests', async ({ request }) => {
      creates.push(await request.json());

      return HttpResponse.json(
        { error: { code: 'INVALID_REQUEST', message: 'Recorded input.' } },
        { status: 400 },
      );
    }),
  );
  server.listen({ onUnhandledFrame: 'error' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  router = createMemoryRouter(
    [
      { path: '/discovery', element: <DiscoveryPage /> },
      { path: '/backtest', element: <BacktestPage /> },
    ],
    { initialEntries: ['/discovery'] },
  );
  await act(async () => {
    await Promise.resolve();
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>,
    );
  });
});
afterEach(async () => {
  await act(async () => {
    await Promise.resolve();
    root.unmount();
  });
  client.clear();
  router.dispose();
  host.remove();
  server.close();
  server.resetHandlers();
  vi.unstubAllGlobals();
});
it('opens a pinned source form without creating a manual Backtest', async () => {
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Inspect RSI 14');
  });
  await click('Inspect RSI 14');
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Re-test');
  });
  await click('Re-test');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Search range overlap');
  });
  expect(creates).toEqual([]);
  expect(host.textContent).toContain('Source session and candidate');
  const values = [
    ...host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select'),
  ].map((input) => input.value);

  expect(values).toEqual(
    expect.arrayContaining(['BTCUSDT', '1h', '2026-01-01', '2026-01-02', '10000', '0.1', '5']),
  );
  expect(host.textContent).toContain('RSI 14');
  const to = host.querySelector<HTMLInputElement>('#backtest-to');

  if (!to) throw new Error('Missing validation end date.');
  await act(async () => {
    await Promise.resolve();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      to,
      '2026-01-03',
    );
    to.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(host.textContent).toContain('Search range overlap');
  expect(
    host.querySelector('a[href*="candidate=00000000-0000-4000-8000-000000000004"]'),
  ).not.toBeNull();
  await click('Run backtest');
  await vi.waitFor(() => {
    expect(creates).toHaveLength(1);
  });
  expect(creates[0]).toMatchObject({
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-03',
    capitalUsd: 10000,
    feePercent: 0.1,
    slippageBps: 5,
    unsavedDefinition: {
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
  });
});
it('requires reload confirmation and selects the newly returned Retry session', async () => {
  const failed = searchBundle('11');

  failed.session.status = 'failed';
  failed.session.activity = null;
  failed.session.failure = { code: 'INPUT_LOAD_FAILED', message: 'Input failed.' };
  failed.session.retryInputMode = 'reload_input';
  const retried = searchBundle('1');

  retried.session.id = '00000000-0000-4000-8000-000000000003';
  retried.leaderboard.sessionId = retried.session.id;
  retried.session.retryOfSessionId = failed.session.id;
  const requests: unknown[] = [];

  server.use(
    http.get('/api/search/sessions/active', () =>
      HttpResponse.json({ session: failed.session, asOf: failed.asOf }),
    ),
    http.get('/api/search/sessions/:id', ({ params }) =>
      HttpResponse.json(params.id === retried.session.id ? retried : failed),
    ),
    http.post('/api/search/sessions/:id/retry', async ({ request }) => {
      requests.push(await request.json());

      return HttpResponse.json(
        {
          session: retried.session,
          operationKey: request.headers.get('idempotency-key'),
          replayed: false,
        },
        { status: 201 },
      );
    }),
  );
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Retry with the same settings');
  });
  const retry = [...host.querySelectorAll('button')].find(
    (item) => item.textContent === 'Retry with the same settings',
  );

  if (!retry) throw new Error('Missing Retry.');
  expect(retry.disabled).toBe(true);
  const confirmation = [...host.querySelectorAll('label')]
    .find((item) => item.textContent.includes('I accept that candles can differ'))
    ?.querySelector('input');

  if (!confirmation) throw new Error('Missing reload confirmation.');
  await act(async () => {
    await Promise.resolve();
    confirmation.click();
  });
  await click('Retry with the same settings');
  await vi.waitFor(() => {
    expect(
      host.querySelector('[data-search-session="00000000-0000-4000-8000-000000000003"]'),
    ).not.toBeNull();
  });
  expect(requests).toEqual([{ expectedCommandRevision: '1', inputMode: 'reload_input' }]);
});
it('deduplicates terminal hints and keeps server notification read state after remount', async () => {
  const notification = {
    eventId: '00000000-0000-4000-8000-000000000009',
    sessionId: '00000000-0000-4000-8000-000000000001',
    terminalStatus: 'completed',
    eventRevision: '10',
    createdAt: '2026-01-01T00:00:00.000Z',
    readAt: null as string | null,
    href: '/discovery?session=00000000-0000-4000-8000-000000000001',
  };
  let reads = 0;

  server.use(
    http.get('/api/search/notifications', () => {
      reads++;

      return HttpResponse.json({
        items: [notification],
        nextCursor: null,
        asOf: notification.createdAt,
      });
    }),
    http.post('/api/search/notifications/:eventId/read', () => {
      notification.readAt = '2026-01-01T01:00:00.000Z';

      return HttpResponse.json({ notification });
    }),
  );
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Unread');
  });
  await act(async () => {
    await Promise.resolve();
    emit(
      JSON.stringify({
        type: 'search_terminal',
        eventId: notification.eventId,
        sessionId: notification.sessionId,
        eventRevision: '10',
        commandRevision: '1',
        terminalStatus: 'completed',
        occurredAt: notification.createdAt,
      }),
    );
  });
  await vi.waitFor(() => {
    expect(reads).toBeGreaterThan(1);
  });
  expect(
    [...document.querySelectorAll('[data-sonner-toast]')].filter((item) =>
      item.textContent.includes('Search completed.'),
    ),
  ).toHaveLength(1);
  expect(notification.readAt).toBeNull();
  await click('Open');
  await vi.waitFor(() => {
    expect(host.textContent).not.toContain('Unread');
  });
  await act(async () => {
    await Promise.resolve();
    root.unmount();
  });
  client.clear();
  router.dispose();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  router = createMemoryRouter([{ path: '/discovery', element: <DiscoveryPage /> }], {
    initialEntries: [notification.href],
  });
  root = createRoot(host);
  await act(async () => {
    await Promise.resolve();
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Open');
  });
  expect(host.textContent).not.toContain('Unread');
});
it('sends only a Library-valid name and refreshes the resulting Library item', async () => {
  const base = seedStrategyLibrary()[0];

  if (!base) throw new Error('Missing Library fixture.');
  let saved = false;
  let libraryReads = 0;
  const requests: unknown[] = [];
  const strategy = {
    ...base,
    id: '00000000-0000-4000-8000-000000000005',
    name: 'Saved Search',
    executableDefinition: definition,
  };

  server.use(
    http.post('/api/search/sessions/:id/candidates/:candidateId/save', async ({ request }) => {
      requests.push(await request.json());
      saved = true;

      return HttpResponse.json({ strategy });
    }),
    http.get('/api/strategies', () => {
      libraryReads++;

      return HttpResponse.json({ items: saved ? [strategy] : [], totalCount: saved ? 1 : 0 });
    }),
  );
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Inspect RSI 14');
  });
  await click('Inspect RSI 14');
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Save to Library');
  });
  const input = document.querySelector<HTMLInputElement>('#candidate-save-name');

  if (!input) throw new Error('Missing Library name.');
  const save = [...document.querySelectorAll('button')].find(
    (item) => item.textContent === 'Save to Library',
  );

  if (!save) throw new Error('Missing Save.');
  expect(save.disabled).toBe(true);
  await act(async () => {
    await Promise.resolve();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      'Saved Search',
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const readsBeforeSave = libraryReads;

  await click('Save to Library');
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Saved Saved Search.');
  });
  expect(requests).toEqual([{ name: 'Saved Search' }]);
  await vi.waitFor(() => {
    expect(libraryReads).toBeGreaterThan(readsBeforeSave);
  });
  expect(JSON.stringify(client.getQueriesData({ queryKey: ['strategies'] }))).toContain(
    'Saved Search',
  );
  expect(document.querySelector('a[href="/library"]')).not.toBeNull();
});
it('opens the immutable candidate from a source deep link', async () => {
  await act(async () => {
    await Promise.resolve();
    await router.navigate(
      '/discovery?session=00000000-0000-4000-8000-000000000001&candidate=00000000-0000-4000-8000-000000000004',
    );
  });
  await vi.waitFor(() => {
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('RSI 14');
  });
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Period: 14');
});
it('keeps the source definition pinned when its matched Library item changed', async () => {
  const base = seedStrategyLibrary()[0];

  if (!base) throw new Error('Missing Library fixture.');
  const item = {
    ...base,
    id: '00000000-0000-4000-8000-000000000005',
    name: 'Changed Library RSI',
    version: '1.0.3',
    executableDefinition: { ...definition, period: 21 },
  };
  const bundle = searchBundle('10', '20');

  server.use(
    http.get('/api/strategies', () => HttpResponse.json({ items: [item], totalCount: 1 })),
    http.post('/api/search/sessions/:id/candidates/:candidateId/retest', () =>
      HttpResponse.json({
        sourceSessionId: bundle.session.id,
        sourceCandidateId: candidateId,
        strategyName: 'RSI 14',
        rules: ['BUY when RSI is at or below 30.'],
        libraryMatch: { strategyId: item.id, version: '1.0.2' },
        definition,
        evaluation: bundle.session.evaluation,
        versions: bundle.session.input.versions,
        candleDigest: 'a'.repeat(64),
        warningCode: 'SEARCH_RANGE_OVERLAP',
      }),
    ),
  );
  await act(async () => {
    await Promise.resolve();
    await client.invalidateQueries({ queryKey: ['strategies'] });
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Inspect RSI 14');
  });
  await click('Inspect RSI 14');
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Re-test');
  });
  await click('Re-test');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('The Library item changed.');
  });
  expect(router.state.location.search).toBe('?strategy=00000000-0000-4000-8000-000000000005');
  expect(creates).toEqual([]);
  await click('Run backtest');
  await vi.waitFor(() => {
    expect(creates).toHaveLength(1);
  });
  expect(creates[0]).toMatchObject({
    strategyName: 'RSI 14',
    strategyId: null,
    unsavedDefinition: { kind: 'rsi', period: 14 },
  });
});

it('keeps uncertain Retry operations separate for each source session', async () => {
  const first = searchBundle('11');

  first.session.status = 'failed';
  first.session.activity = null;
  first.session.retryInputMode = 'retained_snapshot';
  const second = structuredClone(first);

  second.session.id = '00000000-0000-4000-8000-000000000003';
  second.leaderboard.sessionId = second.session.id;
  const attempts: { id: string; key: string | null; body: unknown }[] = [];

  server.use(
    http.get('/api/search/sessions/:id', ({ params }) =>
      HttpResponse.json(params.id === second.session.id ? second : first),
    ),
    http.post('/api/search/sessions/:id/retry', async ({ params, request }) => {
      attempts.push({
        id: String(params.id),
        key: request.headers.get('idempotency-key'),
        body: await request.json(),
      });

      return HttpResponse.error();
    }),
  );

  for (const id of [first.session.id, second.session.id, first.session.id]) {
    await act(async () => {
      await router.navigate('/discovery?session=' + id);
    });
    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-search-session]')?.getAttribute('data-search-session'),
      ).toBe(id);
    });
    await click('Retry with the same settings');
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Network error');
    });
  }
  expect(attempts.map((item) => item.id)).toEqual([
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001',
  ]);
  expect(attempts[0]?.key).not.toBe(attempts[1]?.key);
  expect(attempts[2]?.key).toBe(attempts[0]?.key);
  expect(attempts[2]?.body).toEqual(attempts[0]?.body);
});

it('renders Sharpe, Profit factor, average job duration, and currently backtesting candidates', async () => {
  const bundle = searchBundle('15', '12');

  bundle.session.status = 'running';
  bundle.session.activity = null;
  bundle.session.progress.avgJobDurationMs = 250;
  bundle.session.progress.runningCandidates = [
    {
      id: '00000000-0000-4000-8000-000000000088',
      sequence: 13,
      name: 'MA 10/50 + RSI 14',
    },
  ];
  bundle.leaderboard.items = [
    {
      id: candidateId,
      sessionId: bundle.session.id,
      sequence: 1,
      name: 'RSI 14',
      score: 80,
      netReturnPercent: 10,
      maxDrawdownPercent: -5,
      winRatePercent: 60,
      profitFactor: 1.85,
      sharpeRatio: 1.42,
      totalTrades: 12,
      fewTrades: false,
    },
  ];
  server.use(
    http.get('/api/search/sessions/active', () =>
      HttpResponse.json({ session: bundle.session, asOf: bundle.asOf }),
    ),
    http.get('/api/search/sessions/:id', ({ request }) =>
      HttpResponse.json({
        ...bundle,
        candidate: new URL(request.url).searchParams.has('candidateId')
          ? {
              id: candidateId,
              sessionId: bundle.session.id,
              sequence: 1,
              identity: 'rsi14',
              definition,
              state: 'accepted_success',
              metrics: bundle.leaderboard.items[0],
              failure: null,
              acceptedAt: bundle.asOf,
              inTopK: true,
              eventRevision: bundle.session.eventRevision,
              expiresAt: null,
            }
          : null,
      }),
    ),
  );
  await act(async () => {
    await router.navigate('/discovery?session=' + bundle.session.id);
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Currently backtesting (1)');
  });
  expect(host.textContent).toContain('#13 MA 10/50 + RSI 14');
  expect(host.textContent).toContain('Avg 250 ms / job');
  const headers = [...host.querySelectorAll('thead th')].map((th) => th.textContent.trim());
  const sharpeIdx = headers.indexOf('Sharpe');
  const pfIdx = headers.indexOf('Profit factor');
  const firstRowCells = [...host.querySelectorAll('tbody tr:first-child > *')];

  expect(sharpeIdx).toBeGreaterThan(-1);
  expect(pfIdx).toBeGreaterThan(-1);
  expect(firstRowCells[sharpeIdx]?.textContent.trim()).toBe('1.42');
  expect(firstRowCells[pfIdx]?.textContent.trim()).toBe('1.85');
  await click('Inspect RSI 14');
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain('Sharpe ratio');
  });
  const dialogMetrics = new Map(
    [...document.querySelectorAll('[role="dialog"] dl > div')].map((item) => [
      item.querySelector('dt')?.textContent.trim() ?? '',
      item.querySelector('dd')?.textContent.trim() ?? '',
    ]),
  );

  expect(dialogMetrics.get('Sharpe ratio')).toBe('1.42');
  expect(dialogMetrics.get('Profit factor')).toBe('1.85');
});
