// @vitest-environment happy-dom
/**
 * Faults bypassed preview, controls, fallback, and Builder embedding.
 * Checks Discovery settings, lifecycle, and atomic Search bundles.
 * Uses Router, Query, MSW, and isolated Search snapshots in happy-dom.
 * Run the Web test command with this file path.
 * Expected results follow the Discovery Search contract.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupServer } from 'msw/node';
import { http, HttpResponse, ws } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SearchDetailResponse, SearchPreflightResponse } from '@crypto-force/shared';
import { DiscoveryPage } from '~/pages/Discovery/DiscoveryPage';
import { searchBundle } from '../../support/search-fixtures';
import { strategyHandlers } from '../../../mocks/strategy.handlers';
const socket = ws.link('ws://localhost:3000/api/search/ws');
const server = setupServer(
  ...strategyHandlers,
  socket.addEventListener('connection', () => {}),
);
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
let router: ReturnType<typeof createMemoryRouter>;
let bundle: SearchDetailResponse | null;
let detailStatus: number;
let starts: number;
let reads: number;
let previews: unknown[];

function button(name: string) {
  const item = [...host.querySelectorAll('button')].find((node) => node.textContent === name);

  if (!item) throw new Error(`Missing button: ${name}`);

  return item;
}

async function click(name: string) {
  await act(async () => {
    await Promise.resolve();
    button(name).click();
    await Promise.resolve();
  });
}

async function setInput(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"],input[id="${label}"]`,
  );

  if (!input) throw new Error(`Missing input: ${label}`);
  await act(async () => {
    await Promise.resolve();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function ready() {
  await vi.waitFor(() => {
    expect(button('Preview search').disabled).toBe(false);
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  bundle = null;
  detailStatus = 200;
  starts = 0;
  reads = 0;
  previews = [];
  server.use(
    http.get('/api/search/sessions/active', () => {
      reads++;

      return HttpResponse.json({
        session: bundle?.session ?? null,
        asOf: '2026-01-01T00:00:00.000Z',
      });
    }),
    http.get('/api/search/sessions', () =>
      HttpResponse.json({
        items: bundle ? [bundle.session] : [],
        nextCursor: null,
        asOf: '2026-01-01T00:00:00.000Z',
      }),
    ),
    http.get('/api/search/notifications', () =>
      HttpResponse.json({ items: [], nextCursor: null, asOf: '2026-01-01T00:00:00.000Z' }),
    ),
    http.get('/api/search/sessions/:id', () => {
      reads++;

      return detailStatus === 200
        ? HttpResponse.json(bundle)
        : HttpResponse.json(
            { error: { code: 'SEARCH_TEMPORARILY_UNAVAILABLE', message: 'Offline.' } },
            { status: 503 },
          );
    }),
    http.post('/api/search/preflight', async ({ request }) => {
      const raw = (await request.json()) as {
        configuration: Omit<SearchPreflightResponse['configuration'], 'seed'> & { seed?: number };
        evaluation: SearchPreflightResponse['evaluation'];
      };

      previews.push(raw);

      return HttpResponse.json({
        ...raw,
        configuration: { ...raw.configuration, seed: raw.configuration.seed ?? 123 },
        domainSize: '1000',
        excludedCount: '0',
        requiredWarmupBars: 30,
        versions: searchBundle('1').session.input.versions,
        preflightDigest: 'checked',
      });
    }),
    http.post('/api/search/sessions', async ({ request }) => {
      starts++;
      const raw = (await request.json()) as {
        configuration: SearchPreflightResponse['configuration'];
        evaluation: SearchPreflightResponse['evaluation'];
      };

      bundle = searchBundle('1');
      bundle.session.configuration = raw.configuration;
      bundle.session.evaluation = raw.evaluation;

      return HttpResponse.json(
        {
          session: bundle.session,
          operationKey: request.headers.get('idempotency-key'),
          replayed: false,
        },
        { status: 201 },
      );
    }),
    ...(['pause', 'resume', 'stop'] as const).map((action) =>
      http.post(`/api/search/sessions/:id/${action}`, () => {
        if (!bundle) throw new Error('Missing session.');
        bundle.session.status =
          action === 'pause' ? 'pausing' : action === 'resume' ? 'running' : 'stopped';
        bundle.session.activity = null;
        bundle.session.eventRevision = String(BigInt(bundle.session.eventRevision) + 1n);
        bundle.leaderboard.eventRevision = bundle.session.eventRevision;

        return HttpResponse.json({ session: bundle.session });
      }),
    ),
  );
  server.listen({ onUnhandledFrame: 'error' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  router = createMemoryRouter([{ path: '/discovery', element: <DiscoveryPage /> }], {
    initialEntries: ['/discovery'],
  });
  await act(async () => {
    await Promise.resolve();
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
  await ready();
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
  Reflect.deleteProperty(document, 'visibilityState');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('renders one heading and preserves the embedded Composite Builder', () => {
  expect(host.querySelectorAll('h1')).toHaveLength(1);
  expect(host.textContent).toContain('Save composite');
  expect(host.querySelector('#discovery-composite-heading')?.textContent).toBe('Composite builder');
});
it('requires a matching preview and preserves seed after edits', async () => {
  expect(button('Start search').disabled).toBe(true);
  await click('Preview search');
  await vi.waitFor(() => {
    expect(button('Start search').disabled).toBe(false);
  });
  expect(host.textContent).toContain('Valid domain 1000');
  expect(host.textContent).toContain('Warm-up 30');
  await setInput('search-top-k', '20');
  expect(button('Start search').disabled).toBe(true);
  expect(host.querySelector<HTMLInputElement>('#search-seed')?.value).toBe('7');
  expect(starts).toBe(0);
});
it('requests a new seed only after an explicit New seed action', async () => {
  await click('New seed');
  await click('Preview search');
  await vi.waitFor(() => {
    expect(button('Start search').disabled).toBe(false);
  });
  expect(JSON.stringify(previews[0])).not.toContain('"seed"');
  expect(host.querySelector<HTMLInputElement>('#search-seed')?.value).toBe('123');
});
it('blocks invalid settings before creating a session', async () => {
  await setInput('candidates', '9');
  await click('Preview search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Check the search settings');
  });
  expect(previews).toEqual([]);
  expect(starts).toBe(0);
});
it('keeps Pausing until the checked bundle reports Paused', async () => {
  await click('Preview search');
  await vi.waitFor(() => {
    expect(button('Start search').disabled).toBe(false);
  });
  await click('Start search');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pause');
  });
  expect(host.querySelector('fieldset')?.disabled).toBe(true);
  await click('Pause');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Pausing');
  });
  expect(button('Pausing').disabled).toBe(true);

  if (!bundle) throw new Error('Missing session.');
  bundle.session.status = 'paused';
  bundle.session.eventRevision = '3';
  bundle.leaderboard.eventRevision = '3';
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(button('Resume').disabled).toBe(false);
  });
  await click('Resume');
  await vi.waitFor(() => {
    expect(button('Pause').disabled).toBe(false);
  });
  await click('Stop');
  await vi.waitFor(() => {
    expect(host.querySelector('[data-search-status="stopped"]')).not.toBeNull();
  });
});
it('keeps the last bundle but disables controls after a failed refresh', async () => {
  await click('Preview search');
  await vi.waitFor(() => {
    expect(button('Start search').disabled).toBe(false);
  });
  await click('Start search');
  await vi.waitFor(() => {
    expect(button('Pause').disabled).toBe(false);
  });
  detailStatus = 503;
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(host.textContent).toContain('Search is stale');
  });
  expect(button('Pause').disabled).toBe(true);
  expect(
    host.querySelector('[data-search-session="00000000-0000-4000-8000-000000000001"]'),
  ).not.toBeNull();
});
it('resynchronizes immediately on focus', async () => {
  const before = reads;

  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(reads).toBeGreaterThan(before);
  });
});
it('sorts Score ties by drawdown and return before the display limit', async () => {
  bundle = searchBundle('10');
  bundle.session.status = 'completed';
  bundle.session.activity = null;
  const base = {
    sessionId: bundle.session.id,
    sequence: 1,
    name: 'Candidate',
    score: 80,
    netReturnPercent: 10,
    maxDrawdownPercent: -5,
    winRatePercent: 60,
    totalTrades: 12,
    fewTrades: false,
  };

  bundle.leaderboard.items = [
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000011',
      name: 'Worse drawdown',
      netReturnPercent: 40,
      maxDrawdownPercent: -10,
    },
    { ...base, id: '00000000-0000-4000-8000-000000000012', name: 'Lower return' },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000013',
      name: 'Higher return',
      netReturnPercent: 20,
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-000000000014',
      name: 'Higher score',
      score: 90,
      maxDrawdownPercent: -20,
      netReturnPercent: 5,
    },
  ];
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(host.querySelectorAll('tbody tr')).toHaveLength(4);
  });
  const keep = host.querySelector<HTMLSelectElement>('label select');

  if (!keep) throw new Error('Missing display limit.');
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
});
it('discards a preview response after settings change during the request', async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.post('/api/search/preflight', async ({ request }) => {
      const raw: unknown = await request.json();

      await gate;

      return HttpResponse.json({
        ...(typeof raw === 'object' && raw !== null ? raw : {}),
        domainSize: '1000',
        excludedCount: '0',
        requiredWarmupBars: 30,
        versions: searchBundle('1').session.input.versions,
        preflightDigest: 'old',
      });
    }),
  );
  await click('Preview search');
  await setInput('search-top-k', '20');
  await act(async () => {
    await Promise.resolve();
    release?.();
  });
  await vi.waitFor(() => {
    expect(button('Preview search').disabled).toBe(false);
  });
  expect(button('Start search').disabled).toBe(true);
  expect(host.querySelector<HTMLInputElement>('#search-seed')?.value).toBe('7');
});
it('reuses the exact Start operation after a network failure', async () => {
  const requests: { key: string | null; body: unknown }[] = [];

  server.use(
    http.post('/api/search/sessions', async ({ request }) => {
      requests.push({ key: request.headers.get('idempotency-key'), body: await request.json() });

      if (requests.length === 1) return HttpResponse.error();
      bundle = searchBundle('1');

      return HttpResponse.json({
        session: bundle.session,
        operationKey: request.headers.get('idempotency-key'),
        replayed: true,
      });
    }),
  );
  await click('Preview search');
  await vi.waitFor(() => {
    expect(button('Start search').disabled).toBe(false);
  });
  await click('Start search');
  await vi.waitFor(() => {
    expect(button('Retry Start').disabled).toBe(false);
  });
  expect(host.querySelector('fieldset')?.disabled).toBe(true);
  await click('Retry Start');
  await vi.waitFor(() => {
    expect(requests).toHaveLength(2);
  });
  expect(requests[1]).toEqual(requests[0]);
});
it('polls while visible with a live socket and stops reads while hidden', async () => {
  const initial = reads;

  await act(async () => {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(5000);
  });
  await vi.waitFor(() => {
    expect(reads).toBeGreaterThan(initial);
  });
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  const hidden = reads;

  await act(async () => {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10000);
  });
  expect(reads).toBe(hidden);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  await act(async () => {
    await Promise.resolve();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(() => {
    expect(reads).toBeGreaterThan(hidden);
  });
});
it('shows the selected session configuration and evaluation after a resync', async () => {
  bundle = searchBundle('12');
  bundle.session.status = 'completed';
  bundle.session.activity = null;
  bundle.session.configuration.seed = 123;
  bundle.session.configuration.topK = 20;
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
  });
  await vi.waitFor(() => {
    expect(host.querySelector<HTMLInputElement>('#search-seed')?.value).toBe('123');
  });
  expect(host.querySelector<HTMLInputElement>('#search-top-k')?.value).toBe('20');
  expect(host.querySelector<HTMLInputElement>('input[aria-label="timeframe"]')?.value).toBe('1h');
});
it('selects history without stopping the active session and can return to it', async () => {
  const old = searchBundle('10');

  old.session.status = 'completed';
  old.session.activity = null;
  const active = searchBundle('1');

  active.session.id = '00000000-0000-4000-8000-000000000003';
  active.leaderboard.sessionId = active.session.id;
  const commands: string[] = [];

  server.use(
    http.get('/api/search/sessions/active', () =>
      HttpResponse.json({ session: active.session, asOf: active.asOf }),
    ),
    http.get('/api/search/sessions', () =>
      HttpResponse.json({ items: [old.session, active.session], nextCursor: null, asOf: old.asOf }),
    ),
    http.get('/api/search/sessions/:id', ({ params }) =>
      HttpResponse.json(params.id === old.session.id ? old : active),
    ),
    http.post('/api/search/sessions/:id/stop', () => {
      commands.push('stop');

      return HttpResponse.json({ session: active.session });
    }),
  );
  await act(async () => {
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
    await client.invalidateQueries({ queryKey: ['search', 'history'] });
  });
  await vi.waitFor(() => {
    expect(
      host.querySelector('[data-search-session="00000000-0000-4000-8000-000000000003"]'),
    ).not.toBeNull();
  });
  await click('00000000-0000-4000-8000-000000000001 · completed');
  await vi.waitFor(() => {
    expect(
      host.querySelector('[data-search-session="00000000-0000-4000-8000-000000000001"]'),
    ).not.toBeNull();
  });
  expect(commands).toEqual([]);
  await click('Return to active search');
  await vi.waitFor(() => {
    expect(
      host.querySelector('[data-search-session="00000000-0000-4000-8000-000000000003"]'),
    ).not.toBeNull();
  });
  expect(active.session.status).toBe('running');
  expect(commands).toEqual([]);
});
