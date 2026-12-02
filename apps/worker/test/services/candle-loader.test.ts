// Behaviour of the historical candle loader used by Backtest worker runs: it reads the
// requested date range in 1,000-candle pages, prepends the warmup candles that start before
// the From date, removes duplicate page boundaries, and rejects ranges above the run limit.
// The tests use an injected batch source, so no test calls Binance.
//
// How these tests run: `pnpm --filter @crypto-force/worker test -- test/services/candle-loader.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-24-ssrf-fetcher-and-candle-loader.md`
// and the Backtest rules BT-76, BT-77, BT-96 and BT-98 in `docs/UCs/backtest.md`. Mutation
// evidence is in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-24-ssrf-fetcher-and-candle-loader.md`.
import type { BacktestTimeframe, EngineCandle, MarketPair } from '@crypto-force/shared';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import {
  createBinanceKlineBatchSource,
  createCachedCandleBatchSource,
  loadHistoricalCandles,
  type CandleBatchSource,
} from '../../src/services/candle-loader';

const STEP_MS = 60_000;
const FROM_MS = Date.parse('2025-01-02T00:00:00.000Z');
const END_MS = Date.parse('2025-01-02T23:59:59.999Z');
const TRADING_CANDLES = 1_440;

function candleAt(openTime: number, price = 100): EngineCandle {
  return {
    openTime,
    open: price,
    high: price + 1,
    low: price - 1,
    close: price,
    volume: 1,
    isClosed: true,
  };
}

function candlesFrom(startTimeMs: number, count: number): EngineCandle[] {
  return Array.from({ length: count }, (_, index) => candleAt(startTimeMs + index * STEP_MS));
}

function expectedCount(startTimeMs: number, endTimeMs: number): number {
  return Math.floor((endTimeMs - startTimeMs) / STEP_MS) + 1;
}

function load(
  source: CandleBatchSource,
  overrides: Partial<{
    pair: MarketPair;
    timeframe: BacktestTimeframe;
    fromDate: string;
    toDate: string;
    warmupCount: number;
  }> = {},
) {
  return loadHistoricalCandles({
    source,
    pair: overrides.pair ?? 'BTCUSDT',
    timeframe: overrides.timeframe ?? '1m',
    fromDate: overrides.fromDate ?? '2025-01-02',
    toDate: overrides.toDate ?? '2025-01-02',
    warmupCount: overrides.warmupCount ?? 5,
    maxCandles: 500_000,
  });
}

describe('historical candle loader', () => {
  it('loads warmup candles before the From date in 1,000-candle pages', async () => {
    const calls: Array<{ startTimeMs: number; endTimeMs: number; limit: number }> = [];
    const source: CandleBatchSource = {
      fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        calls.push({ startTimeMs, endTimeMs, limit });
        return Promise.resolve(
          candlesFrom(startTimeMs, Math.min(limit, expectedCount(startTimeMs, endTimeMs))),
        );
      },
    };

    const result = await load(source);

    expect(result.candles).toHaveLength(5 + TRADING_CANDLES);
    expect(result.candles[0]?.openTime).toBe(FROM_MS - 5 * STEP_MS);
    expect(result.candles[5]?.openTime).toBe(FROM_MS);
    expect(result.candles.at(-1)?.openTime).toBe(END_MS - (END_MS % STEP_MS));
    expect(result.tradingStartTimeMs).toBe(FROM_MS);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.limit).toBe(1_000);
    expect(calls[1]?.startTimeMs).toBe(FROM_MS - 5 * STEP_MS + 1_000 * STEP_MS);
  });

  it('continues after the last candle of a page that has a data gap', async () => {
    const calls: Array<{ startTimeMs: number; limit: number }> = [];
    const source: CandleBatchSource = {
      fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        calls.push({ startTimeMs, limit });
        if (calls.length === 1) {
          const page = Array.from({ length: 1_000 }, (_, index) =>
            candleAt(startTimeMs + (index < 500 ? index : index + 10) * STEP_MS),
          );
          return Promise.resolve(page);
        }
        return Promise.resolve(
          candlesFrom(startTimeMs, Math.min(limit, expectedCount(startTimeMs, endTimeMs))),
        );
      },
    };

    const result = await load(source, { warmupCount: 0 });

    expect(calls[1]?.startTimeMs).toBe(FROM_MS + 1_010 * STEP_MS);
    expect(result.candles).toHaveLength(TRADING_CANDLES - 10);
  });

  it('starts trading at the first candle after a short warmup', async () => {
    const source: CandleBatchSource = {
      fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        const begin = Math.max(startTimeMs, FROM_MS);
        return Promise.resolve(
          candlesFrom(begin, Math.min(limit, expectedCount(begin, endTimeMs))),
        );
      },
    };

    const result = await load(source);

    expect(result.candles[0]?.openTime).toBe(FROM_MS);
    expect(result.tradingStartTimeMs).toBe(FROM_MS + 5 * STEP_MS);
  });

  it('rejects a range whose end date is before its start date', async () => {
    const source: CandleBatchSource = {
      fetchKlineBatch() {
        return Promise.resolve([]);
      },
    };

    await expect(
      load(source, { fromDate: '2025-01-02', toDate: '2025-01-01' }),
    ).rejects.toMatchObject({ code: 'INVALID_MARKET_DATA' });
  });

  it('rejects a range above 500,000 candles before reading any candle', async () => {
    let called = false;
    const source: CandleBatchSource = {
      fetchKlineBatch() {
        called = true;
        return Promise.resolve([]);
      },
    };

    await expect(
      load(source, { fromDate: '2025-01-01', toDate: '2025-12-31', warmupCount: 0 }),
    ).rejects.toMatchObject({ code: 'CANDLE_LIMIT_EXCEEDED' });
    expect(called).toBe(false);
  });

  it('removes duplicate boundary candles between pages', async () => {
    let page = 0;
    const source: CandleBatchSource = {
      fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        page += 1;
        const begin = page === 1 ? startTimeMs : startTimeMs - STEP_MS;
        return Promise.resolve(
          candlesFrom(begin, Math.min(limit, expectedCount(begin, endTimeMs))),
        );
      },
    };

    const result = await load(source);
    const openTimes = result.candles.map((candle) => candle.openTime);

    expect(result.candles).toHaveLength(5 + TRADING_CANDLES);
    expect(new Set(openTimes).size).toBe(5 + TRADING_CANDLES);
    expect(
      openTimes.every(
        (openTime, index) => index === 0 || openTime === (openTimes[index - 1] ?? 0) + STEP_MS,
      ),
    ).toBe(true);
  });

  it('loads ranges above two pages via bounded parallel batches in ascending open-time order', async () => {
    let fetchCalls = 0;
    const source: CandleBatchSource = {
      fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        fetchCalls += 1;
        return Promise.resolve(
          candlesFrom(startTimeMs, Math.min(limit, expectedCount(startTimeMs, endTimeMs))),
        );
      },
    };

    const result = await load(source, {
      fromDate: '2025-01-01',
      toDate: '2025-01-03',
      warmupCount: 0,
    });

    expect(fetchCalls).toBe(5);
    expect(result.candles).toHaveLength(4_320);
    expect(result.candles[0]?.openTime).toBe(Date.parse('2025-01-01T00:00:00.000Z'));
    expect(result.candles.at(-1)?.openTime).toBe(Date.parse('2025-01-03T23:59:00.000Z'));
    expect(
      result.candles.every(
        (candle, index) =>
          index === 0 || candle.openTime === (result.candles[index - 1]?.openTime ?? 0) + STEP_MS,
      ),
    ).toBe(true);
  });
});

function createCachedSource(source: CandleBatchSource) {
  return createCachedCandleBatchSource({ source });
}

describe('burst-scoped cached candle batch source', () => {
  it('deduplicates aligned buckets during a burst, isolates caller abort, and clears cache on endBurst', async () => {
    let upstreamCalls = 0;
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const source: CandleBatchSource = {
      async fetchKlineBatch({ startTimeMs, endTimeMs, limit }) {
        upstreamCalls += 1;
        if (upstreamCalls === 1) await firstGate;
        return candlesFrom(startTimeMs, Math.min(limit, expectedCount(startTimeMs, endTimeMs)));
      },
    };
    const cached = createCachedSource(source);

    cached.beginBurst();
    const controller = new AbortController();
    const firstPromise = cached.fetchKlineBatch({
      pair: 'BTCUSDT',
      timeframe: '1m',
      startTimeMs: FROM_MS,
      endTimeMs: FROM_MS + 10 * STEP_MS,
      limit: 1_000,
      signal: controller.signal,
    });
    const secondPromise = cached.fetchKlineBatch({
      pair: 'BTCUSDT',
      timeframe: '1m',
      startTimeMs: FROM_MS + 2 * STEP_MS,
      endTimeMs: FROM_MS + 12 * STEP_MS,
      limit: 1_000,
    });

    controller.abort(new Error('caller cancelled'));
    await expect(firstPromise).rejects.toThrow('caller cancelled');

    releaseFirst?.();
    const secondCandles = await secondPromise;
    expect(secondCandles).toHaveLength(11);
    expect(upstreamCalls).toBe(1);

    cached.endBurst();
    await cached.fetchKlineBatch({
      pair: 'BTCUSDT',
      timeframe: '1m',
      startTimeMs: FROM_MS,
      endTimeMs: FROM_MS + 10 * STEP_MS,
      limit: 1_000,
    });
    expect(upstreamCalls).toBe(2);
  });
});

function batchSource(fetch: typeof globalThis.fetch, timeoutMs = 1_000): CandleBatchSource {
  return createBinanceKlineBatchSource({
    fetch,
    timeoutMs,
    logger: pino({ level: 'silent' }),
  });
}

const KLINE_ROW = [
  1_700_000_000_000,
  '100',
  '101',
  '99',
  '100.5',
  '12',
  1_700_000_059_999,
  '0',
  '0',
  '0',
  '0',
  '0',
];

describe('Binance kline batch source', () => {
  it('requests the requested window and maps the kline rows', async () => {
    const requested: URL[] = [];
    const fetch: typeof globalThis.fetch = (input) => {
      requested.push(new URL(input instanceof Request ? input.url : String(input)));
      return Promise.resolve(Response.json([KLINE_ROW]));
    };
    const source = batchSource(fetch);

    const candles = await source.fetchKlineBatch({
      pair: 'BTCUSDT',
      timeframe: '1m',
      startTimeMs: 1_700_000_000_000,
      endTimeMs: 1_700_000_060_000,
      limit: 1_000,
    });

    expect(candles).toEqual([
      {
        openTime: 1_700_000_000_000,
        open: 100,
        high: 101,
        low: 99,
        close: 100.5,
        volume: 12,
        isClosed: true,
      },
    ]);
    const url = requested[0];
    expect(url?.origin).toBe('https://api.binance.com');
    expect(url?.pathname).toBe('/api/v3/klines');
    expect(url?.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(url?.searchParams.get('interval')).toBe('1m');
    expect(url?.searchParams.get('startTime')).toBe('1700000000000');
    expect(url?.searchParams.get('endTime')).toBe('1700000060000');
    expect(url?.searchParams.get('limit')).toBe('1000');
  });

  it('rejects a failed HTTP response that still contains kline rows', async () => {
    const fetch: typeof globalThis.fetch = () =>
      Promise.resolve(Response.json([KLINE_ROW], { status: 503 }));
    const source = batchSource(fetch);

    await expect(
      source.fetchKlineBatch({
        pair: 'BTCUSDT',
        timeframe: '1m',
        startTimeMs: 1_700_000_000_000,
        endTimeMs: 1_700_000_060_000,
        limit: 1_000,
      }),
    ).rejects.toThrow();
  });

  it('rejects rows that do not match the kline contract', async () => {
    const fetch: typeof globalThis.fetch = () =>
      Promise.resolve(Response.json([[1_700_000_000_000, '100']]));
    const source = batchSource(fetch);

    await expect(
      source.fetchKlineBatch({
        pair: 'BTCUSDT',
        timeframe: '1m',
        startTimeMs: 1_700_000_000_000,
        endTimeMs: 1_700_000_060_000,
        limit: 1_000,
      }),
    ).rejects.toThrow();
  });

  it('rejects rows with non-decimal price strings or more rows than limit', async () => {
    const invalidPriceRow = [...KLINE_ROW];
    invalidPriceRow[1] = 'NaN';
    const invalidSource = batchSource(() => Promise.resolve(Response.json([invalidPriceRow])));

    await expect(
      invalidSource.fetchKlineBatch({
        pair: 'BTCUSDT',
        timeframe: '1m',
        startTimeMs: 1_700_000_000_000,
        endTimeMs: 1_700_000_060_000,
        limit: 1_000,
      }),
    ).rejects.toThrow();

    const oversizedSource = batchSource(() =>
      Promise.resolve(Response.json([KLINE_ROW, KLINE_ROW])),
    );
    await expect(
      oversizedSource.fetchKlineBatch({
        pair: 'BTCUSDT',
        timeframe: '1m',
        startTimeMs: 1_700_000_000_000,
        endTimeMs: 1_700_000_060_000,
        limit: 1,
      }),
    ).rejects.toThrow();
  });

  it('rejects when the HTTP response exceeds the timeout', async () => {
    const fetch: typeof globalThis.fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(new DOMException('The request was aborted.', 'AbortError'));
          },
          { once: true },
        );
      });
    const source = batchSource(fetch, 10);

    await expect(
      source.fetchKlineBatch({
        pair: 'BTCUSDT',
        timeframe: '1m',
        startTimeMs: 1_700_000_000_000,
        endTimeMs: 1_700_000_060_000,
        limit: 1_000,
      }),
    ).rejects.toThrow();
  });
});
