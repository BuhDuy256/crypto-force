// @vitest-environment happy-dom
// Checks revision ownership through the real Library and Strategy Engine screens.
// A real QueryClient receives a newer item as a refetch would provide.
// The HTTP boundary accepts only the server revision and records submitted values.
// Run: pnpm --filter @crypto-force/web exec vitest run test/hooks/useStrategies.revision.test.tsx.
// Expected results: Task 33 expectedRevision integration and optimistic concurrency.
// Old revision and editor snapshot mutations made the regression tests fail.
// An HTTP 409 fault made the successful Rename test fail.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StrategyLibraryItem } from '@crypto-force/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrategyEnginePage } from '~/pages/StrategyEngine/StrategyEnginePage';
import { StrategyLibraryPage } from '~/pages/StrategyLibrary/StrategyLibraryPage';
import { CompositeBuilderPage } from '~/pages/CompositeBuilder/CompositeBuilderPage';

const original: StrategyLibraryItem = {
  id: 'strategy-1',
  kind: 'strategy',
  name: 'Original name',
  source: 'Written by you',
  inputMode: 'prompt',
  prompt: 'Use MA crossover.',
  url: null,
  tags: [],
  version: '1.0.0',
  revision: 1,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  rules: ['LONG after MA crossover'],
  blocks: null,
  voteMethod: null,
  weights: null,
  lastRunSummary: null,
  executableDefinition: {
    kind: 'ma_crossover',
    maType: 'sma',
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'crossover',
    allowShort: false,
    stopLossPercent: 2,
    takeProfitPercent: 5,
  },
};
const listKey = ['strategies', 'list', {}];
let serverItem: StrategyLibraryItem;
let submitted: { name?: string; expectedRevision?: number }[];
let client: QueryClient;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  serverItem = { ...original };
  submitted = [];
  localStorage.clear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('The request body is not a string.');
      const body = JSON.parse(init.body) as { name?: string; expectedRevision?: number };

      submitted.push(body);

      if (body.expectedRevision !== serverItem.revision)
        return Promise.resolve(
          Response.json(
            { error: { code: 'CONFLICT', message: 'The strategy changed.' } },
            { status: 409 },
          ),
        );
      serverItem = { ...serverItem, name: body.name ?? serverItem.name, revision: 3 };

      return Promise.resolve(Response.json(serverItem));
    }
    const url =
      typeof _input === 'string' ? _input : _input instanceof URL ? _input.href : _input.url;

    return Promise.resolve(
      Response.json(
        url.includes('/strategy-1')
          ? { ...serverItem, recentRuns: [] }
          : { items: [serverItem], totalCount: 1 },
      ),
    );
  });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  client.setQueryData(listKey, { items: [original], totalCount: 1 });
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

async function render(path: string) {
  const router = createMemoryRouter(
    [
      {
        id: 'routes/workspace-layout',
        path: '/',
        HydrateFallback: () => null,
        loader: () => ({ user: { id: 'user-1', name: 'User', email: 'user@example.test' } }),
        children: [
          { path: 'strategy', element: <StrategyEnginePage /> },
          { path: 'library', element: <StrategyLibraryPage /> },
          { path: 'composite', element: <CompositeBuilderPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );

  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
}

async function refresh() {
  serverItem = { ...original, name: 'New server name', revision: 2 };
  await publishServerItem();
}

async function publishServerItem() {
  vi.useFakeTimers();

  try {
    await act(async () => {
      client.setQueryData(listKey, { items: [serverItem], totalCount: 1 });
      await vi.runOnlyPendingTimersAsync();
    });
  } finally {
    vi.useRealTimers();
  }
}

async function click(label: string) {
  const button = [...document.querySelectorAll('button')].find(
    (element) => element.textContent.trim() === label,
  );

  if (!button) throw new Error('The requested button is absent.');
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

describe('Strategy revision ownership', () => {
  it('uses the current revision when Rename starts after a list refresh', async () => {
    await render('/library?open=strategy-1');
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    await refresh();
    await click('Rename');
    expect(document.querySelector<HTMLInputElement>('#strategy-rename')?.value).toBe(
      'New server name',
    );
    await click('Save');
    await vi.waitFor(() => {
      expect(submitted).toEqual([{ name: 'New server name', expectedRevision: 2 }]);
    });
    await vi.waitFor(() => {
      expect(serverItem.revision).toBe(3);
    });
  });
  it('keeps the editor baseline and revision together after a list refresh', async () => {
    await render('/strategy?edit=strategy-1');
    await vi.waitFor(() => {
      expect(host.querySelector<HTMLInputElement>('#strategy-save-name')?.value).toBe(
        'Original name',
      );
    });
    await refresh();
    await vi.waitFor(() => {
      expect(host.textContent).toContain('New server name');
    });
    expect(host.querySelector<HTMLInputElement>('#strategy-save-name')?.value).toBe(
      'Original name',
    );
    await click('Save changes');
    await vi.waitFor(() => {
      expect(submitted[0]?.expectedRevision).toBe(1);
    });
    await vi.waitFor(() => {
      expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    expect(serverItem.name).toBe('New server name');
  });
  it('rejects a Rename when the server changes after Rename starts', async () => {
    await render('/library?open=strategy-1');
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    await refresh();
    await click('Rename');
    serverItem = { ...serverItem, name: 'Changed during Rename', revision: 3 };
    await publishServerItem();
    expect(document.querySelector<HTMLInputElement>('#strategy-rename')?.value).toBe(
      'New server name',
    );
    await click('Save');
    await vi.waitFor(() => {
      expect(submitted).toEqual([{ name: 'New server name', expectedRevision: 2 }]);
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('The strategy changed.');
    });
    expect(serverItem.name).toBe('Changed during Rename');
  });
  it('keeps the Composite baseline and revision together after a list refresh', async () => {
    serverItem = {
      ...original,
      kind: 'composite',
      blocks: ['MA', 'RSI'],
      voteMethod: 'weighted',
      weights: [0.7, 0.3],
    };
    client.setQueryData(listKey, { items: [serverItem], totalCount: 1 });
    await render('/composite?edit=strategy-1');
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Editing Original name');
    });
    serverItem = { ...serverItem, name: 'New server name', revision: 2, voteMethod: 'majority' };
    await publishServerItem();
    expect(host.textContent).toContain('Editing Original name');
    await click('Save changes');
    await vi.waitFor(() => {
      expect(submitted[0]?.expectedRevision).toBe(1);
    });
    await vi.waitFor(() => {
      expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    expect(serverItem.voteMethod).toBe('majority');
  });
});
