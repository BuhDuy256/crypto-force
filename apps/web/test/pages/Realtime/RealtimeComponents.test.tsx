// @vitest-environment happy-dom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CandleHistory, MarketSummary as MarketSummaryData } from '@crypto-force/shared';
import { RealtimeToolbar } from '~/pages/Realtime/components/RealtimeToolbar';
import { CandlestickChart } from '~/pages/Realtime/components/CandlestickChart';
import { MarketChartCard } from '~/pages/Realtime/components/MarketChartCard';
import { MarketSummary } from '~/pages/Realtime/components/MarketSummary';

const chartListeners = vi.hoisted(() => ({
  onCrosshairMove: null as ((param: { time?: number }) => void) | null,
}));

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
    subscribeCrosshairMove: (handler: (param: { time?: number }) => void) => {
      chartListeners.onCrosshairMove = handler;
    },
    setCrosshairPosition: () => undefined,
    clearCrosshairPosition: () => undefined,
    applyOptions: () => undefined,
    remove: () => undefined,
  }),
}));

function sampleHistory(): CandleHistory {
  const baseTime = 1_799_971_200_000;

  return {
    pair: 'BTCUSDT',
    timeframe: '5m',
    warmupCount: 0,
    dataTime: baseTime + 20 * 300_000,
    candles: Array.from({ length: 20 }, (_, index) => ({
      openTime: baseTime + index * 300_000,
      open: 100 + index,
      high: 102 + index,
      low: 99 + index,
      close: 101 + index,
      volume: (index + 1) * 60,
      isClosed: true,
    })),
  };
}

const server = setupServer(
  http.get('/api/market-data/signals', () =>
    HttpResponse.json({ message: 'Signals unavailable.' }, { status: 503 }),
  ),
);
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  chartListeners.onCrosshairMove = null;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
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

describe('RealtimeToolbar', () => {
  it('renders a single Pause/Resume control with English labels, no middle dots, and high-contrast toggles', () => {
    const onToggleLive = vi.fn();

    act(() => {
      root.render(
        <RealtimeToolbar
          pair="BTCUSDT"
          onPairChange={() => undefined}
          chartCount={4}
          onChartCountChange={() => undefined}
          live={true}
          pausedAt={null}
          connectionState="live"
          onToggleLive={onToggleLive}
        />,
      );
    });

    expect(host.textContent).not.toContain('·');
    expect(host.querySelector('[role="switch"]')).toBeNull();

    const status = host.querySelector('[data-testid="realtime-connection-status"]');

    expect(status?.textContent).toContain('Live');
    expect(status?.textContent).toContain('Pause');

    const chartToggle = host.querySelector('button[aria-label="4 charts"]');

    expect(chartToggle?.className).toContain('data-[state=on]:bg-primary');
    expect(chartToggle?.className).toContain('data-[state=on]:text-primary-foreground');
    expect(chartToggle?.className).toContain('h-9');

    act(() => {
      root.render(
        <RealtimeToolbar
          pair="BTCUSDT"
          onPairChange={() => undefined}
          chartCount={4}
          onChartCountChange={() => undefined}
          live={false}
          pausedAt={1_799_971_200_000}
          connectionState="paused"
          onToggleLive={onToggleLive}
        />,
      );
    });

    const resumeButton = [...host.querySelectorAll('button')].find(
      (btn) => btn.textContent.trim() === 'Resume',
    );

    expect(resumeButton).toBeTruthy();
    expect(resumeButton?.className).toContain('bg-primary');
    expect(resumeButton?.className).toContain('text-primary-foreground');
    expect(host.textContent).not.toContain('·');
  });

  it('shows Reconnect and Resync with concise English labels in error states', () => {
    const onReconnect = vi.fn();
    const onResync = vi.fn();

    act(() => {
      root.render(
        <RealtimeToolbar
          pair="BTCUSDT"
          onPairChange={() => undefined}
          chartCount={2}
          onChartCountChange={() => undefined}
          live={true}
          pausedAt={null}
          connectionState="disconnected"
          disconnectedAt={1_799_971_200_000}
          onToggleLive={() => undefined}
          onReconnect={onReconnect}
          onResync={onResync}
        />,
      );
    });

    expect(host.textContent).toContain('Disconnected');
    expect(host.textContent).toContain('Reconnect');
    expect(host.textContent).not.toContain('·');

    act(() => {
      root.render(
        <RealtimeToolbar
          pair="BTCUSDT"
          onPairChange={() => undefined}
          chartCount={2}
          onChartCountChange={() => undefined}
          live={true}
          pausedAt={null}
          connectionState="partial_sync"
          onToggleLive={() => undefined}
          onReconnect={onReconnect}
          onResync={onResync}
        />,
      );
    });

    expect(host.textContent).toContain('Sync incomplete');
    expect(host.textContent).toContain('Resync');
    expect(host.textContent).not.toContain('·');
  });
});

describe('CandlestickChart', () => {
  it('renders OHLCV below the chart with details and switches values in-place on selection', () => {
    const history = sampleHistory();

    act(() => {
      root.render(<CandlestickChart history={history} chartId={1} describedBy="chart-1-values" />);
    });

    const readout = host.querySelector('#chart-1-values');

    expect(readout).toBeTruthy();
    const canvas = host.querySelector('[role="group"]');

    expect(canvas?.compareDocumentPosition(readout ?? host)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(readout?.querySelector('summary')?.textContent).toBe('Details');
    expect(readout?.className).toContain('tabular-nums');
    expect(readout?.getAttribute('aria-label')).toBe('Chart 1 values');
    expect(readout?.textContent).not.toContain('·');
    expect(readout?.textContent).toContain('120.00');

    const firstOpenTimeSec = (history.candles[0]?.openTime ?? 0) / 1000;

    act(() => {
      chartListeners.onCrosshairMove?.({ time: firstOpenTimeSec });
    });

    const selectedReadout = host.querySelector('#chart-1-values');

    expect(selectedReadout).toBe(readout);
    expect(selectedReadout?.getAttribute('aria-label')).toBe('Selected candle');
    expect(selectedReadout?.textContent).toContain('101.00');
    expect(selectedReadout?.textContent).not.toContain('·');
  });
});

function renderWithProviders(element: ReactElement) {
  const router = createMemoryRouter([{ path: '/', element }]);

  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
}

describe('MarketChartCard and MarketSummary', () => {
  it('renders MarketChartCard without middle dots and shows pending Retrying state', async () => {
    const history = sampleHistory();

    server.use(http.get('/api/market-data/candles', () => HttpResponse.json(history)));

    renderWithProviders(
      <MarketChartCard
        chartId={1}
        pair="BTCUSDT"
        timeframe="5m"
        onTimeframeChange={() => undefined}
        live={true}
      />,
    );

    await vi.waitFor(() => {
      expect(host.querySelector('[aria-label="Chart 1 values"]')).toBeTruthy();
    });

    expect(host.textContent).not.toContain('·');
    expect(host.querySelector('[data-slot="badge"]')?.textContent).toBe('Chart 1');

    let releaseRetry: (() => void) | undefined;
    let attempt = 0;

    client.clear();
    server.use(
      http.get('/api/market-data/candles', async () => {
        attempt += 1;

        if (attempt === 1) {
          return HttpResponse.json({ message: 'fail' }, { status: 503 });
        }
        await new Promise<void>((resolve) => {
          releaseRetry = resolve;
        });

        return HttpResponse.json(history);
      }),
    );

    renderWithProviders(
      <MarketChartCard
        chartId={2}
        pair="BTCUSDT"
        timeframe="15m"
        onTimeframeChange={() => undefined}
        live={true}
      />,
    );

    await vi.waitFor(() => {
      const btn = [...host.querySelectorAll('button')].find(
        (item) => item.textContent.trim() === 'Retry chart 2',
      );

      expect(btn).toBeTruthy();
    });

    const retryBtn = [...host.querySelectorAll('button')].find(
      (item) => item.textContent.trim() === 'Retry chart 2',
    );

    act(() => {
      retryBtn?.click();
    });

    await vi.waitFor(() => {
      const pendingBtn = [...host.querySelectorAll('button')].find(
        (item) => item.textContent.trim() === 'Retrying…',
      );

      expect(pendingBtn).toBeTruthy();
      expect(pendingBtn?.getAttribute('aria-disabled')).toBe('true');
      expect(pendingBtn?.className).toContain('aria-disabled:opacity-50');
      expect(pendingBtn?.className).toContain('aria-disabled:pointer-events-none');
    });

    releaseRetry?.();
  });

  it('renders MarketSummary with aligned framing, pair badge, tabular-nums, and semantic 24h change color', async () => {
    const positiveSummary: MarketSummaryData = {
      pair: 'BTCUSDT',
      lastPrice: 123_456.78,
      change24hPercent: 2.45,
      dataTime: 1_799_971_200_000,
    };

    server.use(http.get('/api/market-data/summary', () => HttpResponse.json(positiveSummary)));

    renderWithProviders(<MarketSummary pair="BTCUSDT" live={true} />);

    await vi.waitFor(() => {
      expect(host.querySelector('dd[aria-label="Change 24h"]')).toBeTruthy();
    });

    expect(host.textContent).not.toContain('·');
    expect(host.querySelector('[data-slot="badge"]')?.textContent).toBe('BTCUSDT');

    const card = host.querySelector('[data-slot="card"]');

    expect(card?.className).toContain('py-4');
    expect(card?.className).toContain('gap-3');

    const dl = host.querySelector('dl');

    expect(dl?.className).toContain('grid-cols-[auto_1fr]');

    const change = host.querySelector('dd[aria-label="Change 24h"]');

    expect(change?.className).toContain('tabular-nums');
    expect(change?.className).toContain('whitespace-nowrap');
    expect(change?.className).toContain('text-success');

    const negativeSummary: MarketSummaryData = {
      pair: 'ETHUSDT',
      lastPrice: 3_456.78,
      change24hPercent: -1.35,
      dataTime: 1_799_971_200_000,
    };

    server.use(http.get('/api/market-data/summary', () => HttpResponse.json(negativeSummary)));

    renderWithProviders(<MarketSummary pair="ETHUSDT" live={true} />);

    await vi.waitFor(() => {
      expect(host.querySelector('dd[aria-label="Change 24h"]')?.textContent).toBe('-1.35%');
    });

    expect(host.querySelector('dd[aria-label="Change 24h"]')?.className).toContain(
      'text-destructive',
    );
  });
});
