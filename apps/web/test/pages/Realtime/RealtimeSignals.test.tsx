// @vitest-environment happy-dom
/**
 * Component tests for SignalSourcePanel and MarketChartCard realtime signal badges/readouts.
 * Environment: happy-dom with MSW HTTP handlers for `/api/market-data/*` and a `lightweight-charts`
 * mock because happy-dom has no Canvas 2D renderer. Fault verified: omitting `createSeriesMarkers`
 * or `removeSeries` from the chart mock fails chart mount; omitting `/api/market-data/signals`
 * prevents the `BUY (provisional)` badge and overlay readout assertions from passing.
 * Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/Realtime/RealtimeSignals.test.tsx`.
 * Expected values come from docs/design/prototype/docs/requirements/realtime.md and
 * docs/open-questions.md (OQ-031, OQ-033).
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CandleHistory,
  RealtimeSignalSnapshot,
  StrategyLibraryItem,
} from '@crypto-force/shared';
import { MarketChartCard } from '~/pages/Realtime/components/MarketChartCard';
import { SignalSourcePanel } from '~/pages/Realtime/components/SignalSourcePanel';

vi.mock('lightweight-charts', () => ({
  CandlestickSeries: 'CandlestickSeries',
  ColorType: { Solid: 'solid' },
  HistogramSeries: 'HistogramSeries',
  LineSeries: 'LineSeries',
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
  createSeriesMarkers: () => ({ setMarkers: () => undefined }),
  createChart: () => ({
    addSeries: () => ({
      priceScale: () => ({ applyOptions: () => undefined }),
      applyOptions: () => undefined,
      setData: () => undefined,
    }),
    removeSeries: () => undefined,
    timeScale: () => ({
      getVisibleRange: () => null,
      getVisibleLogicalRange: () => null,
      setVisibleLogicalRange: () => undefined,
      setVisibleRange: () => undefined,
      fitContent: () => undefined,
    }),
    subscribeCrosshairMove: () => undefined,
    setCrosshairPosition: () => undefined,
    clearCrosshairPosition: () => undefined,
    applyOptions: () => undefined,
    remove: () => undefined,
  }),
}));

const BASE_TIME = 1_799_971_200_000;

function sampleHistory(): CandleHistory {
  return {
    pair: 'BTCUSDT',
    timeframe: '5m',
    warmupCount: 0,
    dataTime: BASE_TIME + 20 * 300_000,
    candles: Array.from({ length: 20 }, (_, index) => ({
      openTime: BASE_TIME + index * 300_000,
      open: 100 + index,
      high: 102 + index,
      low: 99 + index,
      close: 101 + index,
      volume: 10 + index,
      isClosed: index < 19,
    })),
  };
}

function sampleSignal(overrides: Partial<RealtimeSignalSnapshot> = {}): RealtimeSignalSnapshot {
  return {
    pair: 'BTCUSDT',
    timeframe: '5m',
    strategyId: null,
    strategyName: 'MA Crossover (built-in)',
    strategyKind: 'builtin',
    latestSignal: 'BUY',
    provisional: true,
    lastEvaluatedOpenTime: BASE_TIME + 19 * 300_000,
    markers: [{ openTime: BASE_TIME + 10 * 300_000, signal: 'BUY' }],
    overlays: [
      {
        id: 'ma-20',
        label: 'MA(20)',
        tone: 'primary',
        points: [{ openTime: BASE_TIME + 19 * 300_000, value: 110.5 }],
      },
      {
        id: 'ma-50',
        label: 'MA(50)',
        tone: 'secondary',
        points: [{ openTime: BASE_TIME + 19 * 300_000, value: 108.2 }],
      },
    ],
    dataTime: BASE_TIME + 20 * 300_000,
    ...overrides,
  };
}

const server = setupServer();
let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  server.listen();
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  server.resetHandlers();
  vi.unstubAllGlobals();
});

afterAll(() => {
  server.close();
});

function renderWithRouter(element: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const router = createMemoryRouter([{ path: '*', element }]);

  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
}

describe('SignalSourcePanel', () => {
  it('links Backtest this strategy to the selected strategy and renders fallback notice', () => {
    const strategyId = '11111111-1111-4111-8111-111111111111';
    const items: StrategyLibraryItem[] = [
      {
        id: strategyId,
        kind: 'composite',
        name: 'MA + RSI',
        source: 'Written by you',
        tags: [],
        version: 'v1.0.0',
        revision: 1,
        isSignalSource: true,
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:00.000Z',
        rules: ['MA(20/50)', 'RSI(14)'],
        blocks: ['MA', 'RSI'],
        voteMethod: 'majority',
        inputMode: null,
        prompt: null,
        url: null,
        weights: [0.5, 0.5],
        lastRunSummary: null,
      },
    ];

    renderWithRouter(
      <SignalSourcePanel
        items={items}
        selectedId={strategyId}
        pending={false}
        fallbackNotice="Old strategy was deleted."
        onSelect={() => undefined}
      />,
    );

    const manageLink = container.querySelector('a[href="/library"]');
    const backtestLink = container.querySelector(`a[href="/backtest?strategy=${strategyId}"]`);

    expect(manageLink?.textContent).toBe('Manage in library');
    expect(backtestLink?.textContent).toBe('Backtest this strategy');
    expect(container.textContent).toContain('Old strategy was deleted.');
  });
});

describe('MarketChartCard realtime signals', () => {
  it('shows the BUY provisional badge and dynamic overlay readout from the signals endpoint', async () => {
    server.use(
      http.get('/api/market-data/candles', () => HttpResponse.json(sampleHistory())),
      http.get('/api/market-data/signals', () => HttpResponse.json(sampleSignal())),
    );

    renderWithRouter(
      <MarketChartCard
        chartId={1}
        pair="BTCUSDT"
        timeframe="5m"
        onTimeframeChange={() => undefined}
        live={true}
      />,
    );

    await vi.waitFor(() => {
      expect(container.textContent).toContain('BUY (provisional)');
      expect(container.textContent).toContain('MA(20)');
      expect(container.textContent).toContain('MA(50)');
    });
  });

  it('shows Signals paused badge and hides the BUY badge when signalsPaused is true', async () => {
    server.use(
      http.get('/api/market-data/candles', () => HttpResponse.json(sampleHistory())),
      http.get('/api/market-data/signals', () => HttpResponse.json(sampleSignal())),
    );

    renderWithRouter(
      <MarketChartCard
        chartId={1}
        pair="BTCUSDT"
        timeframe="5m"
        onTimeframeChange={() => undefined}
        live={true}
        signalsPaused={true}
      />,
    );

    await vi.waitFor(() => {
      expect(container.textContent).toContain('MA(50)');
      expect(container.textContent).toContain('Signals paused');
      expect(container.textContent).not.toContain('BUY (provisional)');
    });
  });
});

describe('Realtime signal feedback', () => {
  it('hides the active signal when the user pauses live updates', async () => {
    server.use(
      http.get('/api/market-data/candles', () => HttpResponse.json(sampleHistory())),
      http.get('/api/market-data/signals', () => HttpResponse.json(sampleSignal())),
    );
    renderWithRouter(
      <MarketChartCard
        chartId={1}
        pair="BTCUSDT"
        timeframe="5m"
        onTimeframeChange={() => undefined}
        live={false}
      />,
    );
    await vi.waitFor(() => {
      expect(container.textContent).toContain('MA(50)');
    });
    expect(container.querySelector('[aria-label="Chart 1 signal paused"]')?.textContent).toBe(
      'Signals paused',
    );
    expect(container.querySelector('[aria-label="Chart 1 signal BUY"]')).toBeNull();
    expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).toContain(
      'signals paused',
    );
    expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).not.toContain(
      'signal BUY',
    );
  });

  it('retries a failed signal request and shows the recovered signal', async () => {
    let failed = true;

    server.use(
      http.get('/api/market-data/candles', () => HttpResponse.json(sampleHistory())),
      http.get('/api/market-data/signals', () =>
        failed
          ? HttpResponse.json({ message: 'Unavailable' }, { status: 503 })
          : HttpResponse.json(sampleSignal()),
      ),
    );
    renderWithRouter(
      <MarketChartCard
        chartId={1}
        pair="BTCUSDT"
        timeframe="5m"
        onTimeframeChange={() => undefined}
        live={true}
      />,
    );
    await vi.waitFor(() => {
      expect(container.textContent).toContain('Cannot update signals.');
      expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).toContain(
        'signals unavailable',
      );
    });
    const retry = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Retry signals',
    );

    expect(retry).toBeTruthy();
    failed = false;
    act(() => retry?.click());
    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label="Chart 1 signal BUY"]')?.textContent).toContain(
        'BUY',
      );
    });
    expect(container.textContent).not.toContain('Cannot update signals.');
  });

  it('shows a Library load error with retry instead of an available source selector', () => {
    const retry = vi.fn();

    renderWithRouter(
      <SignalSourcePanel
        items={[]}
        selectedId={null}
        pending={false}
        loadError={true}
        onRetry={retry}
        onSelect={() => undefined}
      />,
    );
    expect(container.textContent).toContain('Cannot load strategies.');
    expect(container.querySelector('button[role="combobox"]')?.hasAttribute('disabled')).toBe(true);
    act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Retry strategies')
        ?.click(),
    );
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
