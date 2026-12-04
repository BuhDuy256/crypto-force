// @vitest-environment happy-dom
// Faults: removed embedded mode and settings lock, bypassed validation, changed name matching.
// All five initial tests failed on these product faults.
// The terminal-banner test failed when the Completed transition was removed.
// Name-only matching failed the candidate snapshot tests.
// Disabling Library links failed the matching-definition test.
// Removing Score tie-breaks failed the ranking test.
// The old polling implementation failed both late-response tests.
// Checks Discovery UI in happy-dom with real Query, Router, and MSW boundaries.
// The controlled clock advances Search without real-time waits.
// Run: pnpm --filter @crypto-force/web test -- test/pages/Discovery/DiscoveryPage.test.tsx
// Expected results: docs/design/prototype/docs/requirements/discovery.md.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoveryPage } from '~/pages/Discovery/DiscoveryPage';
import type { DiscoverySession } from '~/utils/discovery';

import { discoveryHandlers, resetDiscoveryMockState } from '../../../mocks/discovery.handlers';
import { strategyHandlers } from '../../../mocks/strategy.handlers';
import { backtestHandlers } from '../../../mocks/backtest.handlers';
import { seedDiscoveryCandidates } from '../../../mocks/fixtures/discovery';
import { seedStrategyLibrary } from '../../../mocks/fixtures/strategy-backtest';

const expectedDefinition = {
  kind: 'composite',
  voteMethod: 'majority',
  weights: [1, 1, 1],
  stopLossPercent: null,
  takeProfitPercent: null,
  blocks: [
    {
      kind: 'ma_crossover',
      maType: 'sma',
      fastPeriod: 20,
      slowPeriod: 50,
      signalMode: 'trend',
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
    {
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
    {
      kind: 'support_resistance',
      lookback: 20,
      tolerancePercent: 0.5,
      mode: 'reversion',
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
  ],
};
const expectedRules = [
  'MA, RSI, Support / Resistance each vote BUY, SELL or HOLD on every candle',
  'Majority vote decides the signal; ties hold',
];

function Handoff() {
  const location = useLocation();

  return <pre>{JSON.stringify(location.state)}</pre>;
}

const server = setupServer(...discoveryHandlers, ...strategyHandlers, ...backtestHandlers);
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
let router: ReturnType<typeof createMemoryRouter>;

function button(name: string): HTMLButtonElement {
  const value = [...host.querySelectorAll('button')].find((node) => node.textContent === name);

  if (!value) throw new Error(`Missing button: ${name}`);

  return value;
}

async function click(name: string) {
  await act(async () => {
    await Promise.resolve();
    button(name).click();
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T00:00:00Z'));
  resetDiscoveryMockState();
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
      { path: '/backtest', element: <Handoff /> },
    ],
    { initialEntries: ['/discovery'] },
  );
  await act(async () => {
    await Promise.resolve();
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Nothing ranked yet');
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('renders one page heading and embeds the existing Composite builder', () => {
  expect(host.querySelectorAll('h1').length).toBe(1);
  expect(host.querySelector('#discovery-composite-heading')?.textContent).toBe('Composite builder');
  expect(host.textContent).toContain('Save composite');
});
it('opens invalid settings and focuses the first invalid field', async () => {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Candidates evaluated"]');

  if (!input) throw new Error('Missing candidate limit.');
  await act(async () => {
    await Promise.resolve();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '9');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Search settings');
  await click('Start search');
  await vi.waitFor(() => {
    expect(document.activeElement).toBe(input);
  });
  expect(button('Search settings').getAttribute('aria-expanded')).toBe('true');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(host.textContent).not.toContain('Pause');
});
it('requires at least one enabled stop condition', async () => {
  for (const input of host.querySelectorAll<HTMLInputElement>(
    '#discovery-settings input[type="checkbox"]',
  )) {
    await act(async () => {
      await Promise.resolve();
      input.click();
    });
  }
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Turn on at least one stop condition');
  });
  expect(host.textContent).not.toContain('Pause');
});
it('locks active settings and exposes pause, resume, and stop controls', async () => {
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  expect(host.querySelector('fieldset')?.disabled).toBe(true);
  vi.setSystemTime(new Date(Date.now() + 2000));
  await click('Pause');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Resume');
  });
  expect(host.textContent).toContain('50 / 500');
  await click('Resume');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  await click('Stop');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Stopped by you');
  });
  expect(host.querySelector('fieldset')?.disabled).toBe(false);
  expect(host.textContent).toContain('MA + RSI + S/R');
});
it('shows sortable results and preserves candidate definitions during Re-test', async () => {
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  vi.setSystemTime(new Date(Date.now() + 2000));
  await click('Stop');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Re-test');
  });
  expect(host.querySelector('th[aria-sort="descending"]')?.textContent).toContain('Score');
  await click('Win rate');
  expect(host.querySelector('th[aria-sort="descending"]')?.textContent).toContain('Win rate');
  expect(host.querySelector('tbody tr')?.textContent).toContain('Discovery composite 10');
  await click('Max DD');
  expect(host.querySelector('th[aria-sort="descending"]')?.textContent).toContain('Max DD');
  expect(host.querySelector('tbody tr')?.textContent).toContain('MA + RSI + S/R');
  await click('Return');
  expect(host.querySelector('th[aria-sort="descending"]')?.textContent).toContain('Return');
  expect(host.querySelector('tbody tr')?.textContent).toContain('MA + RSI + S/R');
  await click('Score');
  const select = host.querySelector('select');

  if (!select) throw new Error('Missing Keep top selector.');
  await act(async () => {
    await Promise.resolve();
    select.value = '3';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(host.querySelectorAll('tbody tr').length).toBe(3);
  expect(host.textContent).toContain('few');
  await click('Re-test');
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe('/backtest');
  });
  expect(router.state.location.search).toBe('');
  expect(router.state.location.state).toEqual({
    from: 'the Discovery leaderboard',
    strategyName: 'MA + RSI + S/R',
    unsavedRules: expectedRules,
    unsavedDefinition: expectedDefinition,
  });
  expect(host.textContent).toContain('the Discovery leaderboard');
  await act(async () => {
    await router.navigate('/discovery');
  });
  await vi.waitFor(() => {
    expect(host.querySelectorAll('tbody tr').length).toBe(5);
  });
  const retests = [...host.querySelectorAll<HTMLButtonElement>('tbody button')];

  await act(async () => {
    await Promise.resolve();
    retests[1]?.click();
  });
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe('/backtest');
  });
  expect(router.state.location.search).toBe('');
  expect(host.textContent).toContain('Discovery composite 2');
});

it.each(['same', 'vote', 'parameters', 'risk'] as const)(
  'links a Library candidate only when its definition matches: %s',
  async (difference) => {
    const candidate = seedDiscoveryCandidates()[0];

    if (!candidate || candidate.definition.kind !== 'composite')
      throw new Error('Missing composite candidate.');
    const definition = structuredClone(candidate.definition);

    if (difference === 'vote') definition.voteMethod = 'weighted';

    if (difference === 'risk') definition.stopLossPercent = 2;

    if (difference === 'parameters') {
      const block = definition.blocks[0];

      if (!block || block.kind !== 'ma_crossover') throw new Error('Missing MA block.');
      block.fastPeriod = 10;
    }
    const items = seedStrategyLibrary().map((item) =>
      item.name === candidate.name ? { ...item, executableDefinition: definition } : item,
    );

    server.use(
      http.get('/api/strategies', () => HttpResponse.json({ items, totalCount: items.length })),
    );
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['strategies'] });
    });
    await click('Start search');
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Pause');
    });
    vi.setSystemTime(new Date(Date.now() + 2000));
    await click('Stop');
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Re-test');
    });
    await click('Re-test');
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/backtest');
    });

    if (difference === 'same') {
      expect(router.state.location.search).toBe('?strategy=cp-ma-rsi-sr');
      expect(router.state.location.state).toEqual({ from: 'the Discovery leaderboard' });
    } else {
      expect(router.state.location.search).toBe('');
      expect(router.state.location.state).toEqual({
        from: 'the Discovery leaderboard',
        strategyName: 'MA + RSI + S/R',
        unsavedRules: expectedRules,
        unsavedDefinition: expectedDefinition,
      });
    }
  },
);

it('breaks Score ties by lower drawdown, then higher return before Keep top', async () => {
  const candidate = seedDiscoveryCandidates()[0];

  if (!candidate) throw new Error('Missing candidate.');
  const candidates = [
    {
      ...candidate,
      id: 'a',
      name: 'Worse drawdown',
      score: 80,
      maxDrawdownPct: -10,
      returnPct: 40,
    },
    { ...candidate, id: 'b', name: 'Lower return', score: 80, maxDrawdownPct: -5, returnPct: 10 },
    { ...candidate, id: 'c', name: 'Higher return', score: 80, maxDrawdownPct: -5, returnPct: 20 },
    { ...candidate, id: 'd', name: 'Higher score', score: 90, maxDrawdownPct: -20, returnPct: 5 },
  ];

  server.use(http.get('/api/discovery/leaderboard', () => HttpResponse.json(candidates)));
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['discovery', 'leaderboard'] });
  });
  const keep = host.querySelector('select');

  if (!keep) throw new Error('Missing Keep top selector.');
  await act(async () => {
    await Promise.resolve();
    keep.value = '3';
    keep.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(
    [...host.querySelectorAll('tbody th')].map((node) => node.querySelector('span')?.textContent),
  ).toEqual(['Higher score', 'Higher return', 'Lower return']);
  expect([...host.querySelectorAll('article h3')].map((node) => node.textContent)).toEqual([
    'Higher score',
    'Higher return',
    'Lower return',
  ]);
  await click('Return');
  await click('Score');
  expect(
    [...host.querySelectorAll('tbody th')].map((node) => node.querySelector('span')?.textContent),
  ).toEqual(['Higher score', 'Higher return', 'Lower return']);
});

it.each(['pause', 'stop'] as const)('rejects old polling responses after %s', async (action) => {
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  vi.setSystemTime(new Date(Date.now() + 2000));
  const staleSession = client.getQueryData<DiscoverySession>(['discovery', 'session']);

  if (!staleSession) throw new Error('Missing running session.');
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  const originalFetch = globalThis.fetch;

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;

    if (path === '/api/discovery/session' || path === '/api/discovery/leaderboard') {
      requests++;
      await gate;

      return Response.json(path.endsWith('/session') ? staleSession : []);
    }

    return originalFetch(input, init);
  });
  const polls = client.refetchQueries({ queryKey: ['discovery'] });

  try {
    await vi.waitFor(() => {
      expect(requests).toBe(2);
    });
    vi.stubGlobal('fetch', originalFetch);
    await click(action === 'pause' ? 'Pause' : 'Stop');
    await vi.waitFor(() => {
      expect(client.getQueryData(['discovery', 'session'])).toMatchObject({
        status: action === 'pause' ? 'paused' : 'stopped',
        evaluated: 50,
      });
    });
    await act(async () => {
      release();
      await polls;
    });
    expect(client.getQueryData(['discovery', 'session'])).toMatchObject({
      status: action === 'pause' ? 'paused' : 'stopped',
      evaluated: 50,
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain('MA + RSI + S/R');
    });
    expect(client.getQueryData(['discovery', 'leaderboard'])).toHaveLength(10);
    expect(host.textContent).not.toContain('Pause');
  } finally {
    release();
    await polls;
  }
});

it('shows completion and failure banners and retries the failed settings', async () => {
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  vi.setSystemTime(new Date(Date.now() + 20000));
  await act(async () => {
    await client.refetchQueries({ queryKey: ['discovery', 'session'] });
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Search completed');
  });
  expect(host.textContent).toContain('Reached 500 candidates evaluated.');
  const genetic = host.querySelector<HTMLInputElement>('input[value="genetic"]');
  const limit = host.querySelector<HTMLInputElement>('input[aria-label="Candidates evaluated"]');

  if (!genetic || !limit) throw new Error('Missing search controls.');
  await act(async () => {
    await Promise.resolve();
    genetic.click();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(limit, '50');
    limit.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Start new search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  vi.setSystemTime(new Date(Date.now() + 1000));
  await act(async () => {
    await client.refetchQueries({ queryKey: ['discovery', 'session'] });
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Search failed');
  });
  await act(async () => {
    await Promise.resolve();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(limit, '200');
    limit.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Retry with the same settings');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  expect(limit.value).toBe('50');
  expect(host.textContent).toContain('0 / 50');
});
