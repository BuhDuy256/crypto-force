// @vitest-environment happy-dom
// Faults: removed embedded mode and settings lock, bypassed validation, changed name matching.
// All five initial tests failed on these product faults.
// The terminal-banner test failed when the Completed transition was removed.
// Checks Discovery UI in happy-dom with real Query, Router, and MSW boundaries.
// The controlled clock advances Search without real-time waits.
// Run: pnpm --filter @crypto-force/web test -- test/pages/Discovery/DiscoveryPage.test.tsx
// Expected results: docs/design/prototype/docs/requirements/discovery.md.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupServer } from 'msw/node';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoveryPage } from '~/pages/Discovery/DiscoveryPage';

import { discoveryHandlers, resetDiscoveryMockState } from '../../../mocks/discovery.handlers';
import { strategyHandlers } from '../../../mocks/strategy.handlers';
import { backtestHandlers } from '../../../mocks/backtest.handlers';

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
  vi.useRealTimers();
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
it('shows sortable results and hands both saved and unsaved candidates to Backtest', async () => {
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
    expect(router.state.location.search).toBe('?strategy=cp-ma-rsi-sr');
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
