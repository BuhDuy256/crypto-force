// @vitest-environment happy-dom
// Checks unsaved run recovery through the real Backtest screen and HTTP client.
// A real QueryClient holds stored detail. The HTTP boundary records the new snapshot.
// Run: pnpm --filter @crypto-force/web exec vitest run test/hooks/useBacktests.rerun.test.tsx.
// Expected results: Task 33 run settings must retain the executable snapshot.
// Both recovery tests failed when settings omitted the stored executable definition.
// An HTTP 500 fault made both recovery tests fail at the success assertion.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BacktestPage } from '~/pages/Backtest/BacktestPage';

const definition = {
  kind: 'composite',
  voteMethod: 'majority',
  weights: [0.5, 0.5],
  blocks: [
    {
      kind: 'ma_crossover',
      maType: 'sma',
      fastPeriod: 20,
      slowPeriod: 50,
      signalMode: 'crossover',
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
  ],
  stopLossPercent: null,
  takeProfitPercent: null,
};
const run = {
  id: 'stored-run',
  status: 'completed',
  progressPercent: 100,
  strategyId: null,
  strategyName: 'Unsaved composite',
  strategyKind: 'composite',
  strategyVersion: 'unsaved',
  rules: ['MA and RSI vote'],
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2025-01-01',
  to: '2025-02-01',
  capitalUsd: 100,
  feePercent: 0.08,
  slippageBps: 5,
  startedAt: '2025-02-02T00:00:00Z',
  endedAt: '2025-02-02T00:01:00Z',
  resultLabel: 'Completed',
  failureReason: null,
};
const detail = {
  ...run,
  executableDefinition: definition,
  result: null,
  drift: { deletedFromLibrary: false, currentName: null, currentVersion: null },
};
let client: QueryClient;
let root: Root;
let host: HTMLDivElement;
let submitted: unknown;

beforeEach(() => {
  submitted = undefined;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (init?.method === 'POST') {
      if (typeof init.body !== 'string') throw new Error('The request body is not a string.');
      submitted = JSON.parse(init.body) as unknown;

      return Promise.resolve(
        Response.json(
          {
            ...run,
            id: 'new-run',
            status: 'running',
            progressPercent: 0,
            endedAt: null,
            resultLabel: 'Running',
          },
          { status: 201 },
        ),
      );
    }

    return Promise.resolve(
      Response.json(
        url.endsWith('/active')
          ? { run: null }
          : url.endsWith('/api/backtests')
            ? { runs: [run] }
            : url.includes('/api/strategies')
              ? { items: [], totalCount: 0 }
              : detail,
      ),
    );
  });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(['strategies', 'list', {}], { items: [], totalCount: 0 });
  client.setQueryData(['backtests', 'active'], { run: null });
  client.setQueryData(['backtests', 'list'], { runs: [run] });
  client.setQueryData(['backtests', 'detail', 'stored-run'], detail);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
});

async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(
    (element) => element.textContent.trim() === label,
  );

  if (!button) throw new Error('The requested button is absent.');
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

describe('Unsaved Backtest snapshot recovery', () => {
  it.each(['Run again with these settings', 'Copy settings to a new backtest'])(
    'retains the executable definition through %s',
    async (action) => {
      const router = createMemoryRouter([{ path: '/backtest', element: <BacktestPage /> }], {
        initialEntries: ['/backtest?run=stored-run'],
      });

      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <RouterProvider router={router} />
          </QueryClientProvider>,
        );
        await Promise.resolve();
      });
      await click(action);

      if (action === 'Copy settings to a new backtest') await click('Run backtest');
      await vi.waitFor(() => {
        expect(submitted).toMatchObject({ unsavedDefinition: definition });
      });
      await vi.waitFor(() => {
        expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success');
      });
    },
  );
});
