/**
 * Service tests for RealtimeSignalService: built-in MA Crossover, Bollinger Bands, and
 * Support/Resistance overlays, closed-candle markers, deleted-strategy fallback, and cached live
 * candle re-evaluation.
 * Environment: Vitest with in-memory MarketDataProvider and StrategyService stubs (avoids live
 * Binance/DB I/O). Fault verified: passing an invalid strategy definition field (`signalMode`
 * instead of `mode`) caused the Bollinger Bands and Support/Resistance tests to fail by falling
 * back to `MA(20)`/`MA(50)`.
 * Run: `pnpm --filter @crypto-force/api exec vitest run test/market-data/realtime-signal.service.test.ts`.
 * Expected values come from docs/architecture/10-market-data.md and docs/open-questions.md (OQ-031, OQ-033).
 */
import type { Candle, ExecutableStrategyDefinition } from '@crypto-force/shared';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/errors/app-error';
import type { MarketDataProvider } from '../../src/providers/market-data/market-data-provider';
import { createRealtimeSignalService } from '../../src/services/realtime-signal.service';
import type { StrategyService } from '../../src/services/strategy.service';

const BASE_TIME = 1_700_000_100_000;
const STEP_MS = 300_000;

function makeCandles(closes: number[], lastClosed = true): Candle[] {
  return closes.map((close, index) => ({
    openTime: BASE_TIME + index * STEP_MS,
    open: close - 0.5,
    high: close + 2,
    low: close - 2,
    close,
    volume: 10 + index,
    isClosed: index < closes.length - 1 ? true : lastClosed,
  }));
}

function createStubStrategyService(
  id: string,
  name: string,
  kind: 'strategy' | 'composite',
  executableDefinition: ExecutableStrategyDefinition,
): StrategyService {
  return {
    getDetail: vi.fn().mockResolvedValue({
      id,
      name,
      kind,
      executableDefinition,
    }),
  } as unknown as StrategyService;
}

describe('createRealtimeSignalService', () => {
  it('computes MA Crossover overlays and places markers only on closed candles', async () => {
    // 60 flat bars then a sharp rally so MA(20) crosses above MA(50).
    const closes = [
      ...Array.from({ length: 60 }, () => 100),
      ...Array.from({ length: 15 }, (_, index) => 100 + (index + 1) * 5),
    ];
    const candles = makeCandles(closes, false);
    const provider: MarketDataProvider = {
      getCandles: vi.fn().mockResolvedValue({
        candles,
        dataTime: BASE_TIME + closes.length * STEP_MS,
      }),
      getSummary: vi.fn(),
    };
    const service = createRealtimeSignalService({
      provider,
      logger: pino({ enabled: false }),
    });

    const snapshot = await service.getSignalSnapshot({
      userId: 'user-1',
      pair: 'BTCUSDT',
      timeframe: '5m',
    });

    expect(snapshot.overlays.map((overlay) => overlay.label)).toEqual(['MA(20)', 'MA(50)']);
    expect(snapshot.provisional).toBe(true);
    expect(snapshot.markers.some((marker) => marker.signal === 'BUY')).toBe(true);
    const lastOpenTime = candles.at(-1)?.openTime;

    expect(snapshot.markers.every((marker) => marker.openTime !== lastOpenTime)).toBe(true);
  });

  it('builds Bollinger Bands overlays with Upper, Mid, and Lower series', async () => {
    const closes = Array.from({ length: 40 }, (_, index) => 100 + Math.sin(index / 3) * 5);
    const strategyId = '11111111-1111-4111-8111-111111111111';
    const provider: MarketDataProvider = {
      getCandles: vi.fn().mockResolvedValue({
        candles: makeCandles(closes, true),
        dataTime: BASE_TIME + 40 * STEP_MS,
      }),
      getSummary: vi.fn(),
    };
    const strategyService = createStubStrategyService(strategyId, 'BB Mean Reversion', 'strategy', {
      kind: 'bollinger_bands',
      period: 20,
      stdDevMultiplier: 2,
      mode: 'reversion',
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    });
    const service = createRealtimeSignalService({
      provider,
      strategyService,
      logger: pino({ enabled: false }),
    });

    const snapshot = await service.getSignalSnapshot({
      userId: 'user-1',
      pair: 'ETHUSDT',
      timeframe: '15m',
      strategyId,
    });

    expect(snapshot.overlays.map((overlay) => overlay.id)).toEqual([
      'bb-upper',
      'bb-middle',
      'bb-lower',
    ]);
    expect(snapshot.overlays[0]?.points.length).toBeGreaterThan(0);
    expect(snapshot.provisional).toBe(false);
  });

  it('builds Support and Resistance overlays', async () => {
    const closes = Array.from({ length: 40 }, (_, index) => 100 + (index % 7));
    const strategyId = '22222222-2222-4222-8222-222222222222';
    const provider: MarketDataProvider = {
      getCandles: vi.fn().mockResolvedValue({
        candles: makeCandles(closes, true),
        dataTime: BASE_TIME + 40 * STEP_MS,
      }),
      getSummary: vi.fn(),
    };
    const strategyService = createStubStrategyService(strategyId, 'SR Bounce', 'strategy', {
      kind: 'support_resistance',
      lookback: 14,
      mode: 'reversion',
      tolerancePercent: 1,
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    });
    const service = createRealtimeSignalService({
      provider,
      strategyService,
      logger: pino({ enabled: false }),
    });

    const snapshot = await service.getSignalSnapshot({
      userId: 'user-1',
      pair: 'SOLUSDT',
      timeframe: '1h',
      strategyId,
    });

    expect(snapshot.overlays.map((overlay) => overlay.id)).toEqual(['sr-resistance', 'sr-support']);
    expect(snapshot.overlays[0]?.points.length).toBe(26);
  });

  it('falls back to built-in MA Crossover when the saved strategy was deleted', async () => {
    const candles = makeCandles(
      Array.from({ length: 60 }, () => 100),
      true,
    );
    const provider: MarketDataProvider = {
      getCandles: vi.fn().mockResolvedValue({ candles, dataTime: BASE_TIME + 60 * STEP_MS }),
      getSummary: vi.fn(),
    };
    const strategyService = {
      getDetail: vi
        .fn()
        .mockRejectedValue(new AppError(404, 'STRATEGY_NOT_FOUND', 'Strategy not found.')),
    } as unknown as StrategyService;
    const service = createRealtimeSignalService({
      provider,
      strategyService,
      logger: pino({ enabled: false }),
    });

    const snapshot = await service.getSignalSnapshot({
      userId: 'user-1',
      pair: 'BTCUSDT',
      timeframe: '5m',
      strategyId: '33333333-3333-4333-8333-333333333333',
    });

    expect(snapshot.strategyId).toBeNull();
    expect(snapshot.strategyKind).toBe('builtin');
    expect(snapshot.fallbackNotice).toContain('deleted from your library');
  });

  it('re-evaluates from cached candles after onLiveCandle without calling the REST provider again', async () => {
    const closes = Array.from({ length: 550 }, () => 100);
    const candles = makeCandles(closes, true);
    const getCandles = vi.fn().mockResolvedValue({
      candles,
      dataTime: BASE_TIME + closes.length * STEP_MS,
    });
    const provider: MarketDataProvider = { getCandles, getSummary: vi.fn() };
    const service = createRealtimeSignalService({
      provider,
      logger: pino({ enabled: false }),
    });

    await service.getSignalSnapshot({ userId: 'user-1', pair: 'BTCUSDT', timeframe: '5m' });
    expect(getCandles).toHaveBeenCalledTimes(1);

    const nextOpenTime = BASE_TIME + closes.length * STEP_MS;

    service.onLiveCandle({
      pair: 'BTCUSDT',
      timeframe: '5m',
      candle: {
        openTime: nextOpenTime,
        open: 100,
        high: 120,
        low: 99,
        close: 118,
        volume: 50,
        isClosed: false,
      },
      dataTime: nextOpenTime + 1_000,
    });

    const liveSnapshot = await service.evaluateFromCache({
      userId: 'user-1',
      pair: 'BTCUSDT',
      timeframe: '5m',
    });

    expect(getCandles).toHaveBeenCalledTimes(1);
    expect(liveSnapshot.provisional).toBe(true);
    expect(liveSnapshot.lastEvaluatedOpenTime).toBe(nextOpenTime);
  });
});
