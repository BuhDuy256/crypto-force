// Historical candle loader for Backtest worker runs. It reads a UTC date range from a
// `CandleBatchSource` in 1,000-candle pages, prepends the warmup candles that start before
// the From date, removes duplicate page boundaries, and keeps the candles in open-time order.
// The engine never calls this module: `apps/worker` owns the network access.
import { BacktestEngineError } from '@crypto-force/engine';
import type { BacktestTimeframe, EngineCandle, MarketPair } from '@crypto-force/shared';
import type { Logger } from 'pino';
import { z } from 'zod';

const DAY_MS = 86_400_000;
const BATCH_LIMIT = 1_000;

const TIMEFRAME_MS: Record<BacktestTimeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

export interface CandleBatchRequest {
  pair: MarketPair;
  timeframe: BacktestTimeframe;
  startTimeMs: number;
  endTimeMs: number;
  limit: number;
  signal?: AbortSignal | undefined;
}

export interface CandleBatchSource {
  fetchKlineBatch(params: CandleBatchRequest): Promise<EngineCandle[]>;
}

export interface LoadHistoricalCandlesParams {
  source: CandleBatchSource;
  pair: MarketPair;
  timeframe: BacktestTimeframe;
  fromDate: string;
  toDate: string;
  warmupCount: number;
  maxCandles: number;
  signal?: AbortSignal | undefined;
}

export interface LoadedCandles {
  candles: EngineCandle[];
  tradingStartTimeMs: number;
}

const decimal = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/)
  .transform(Number)
  .pipe(z.number());
const klineSchema = z.tuple([
  z.number().int().nonnegative(),
  decimal,
  decimal,
  decimal,
  decimal,
  decimal,
  z.number().int().nonnegative(),
  z.unknown(),
  z.unknown(),
  z.unknown(),
  z.unknown(),
  z.unknown(),
]);

function parseUtcDate(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    throw new BacktestEngineError('INVALID_MARKET_DATA', 'The date range is not valid.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const parsed = new Date(time);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BacktestEngineError('INVALID_MARKET_DATA', 'The date range is not valid.');
  }
  return time;
}

export async function loadHistoricalCandles({
  source,
  pair,
  timeframe,
  fromDate,
  toDate,
  warmupCount,
  maxCandles,
  signal,
}: LoadHistoricalCandlesParams): Promise<LoadedCandles> {
  const fromMs = parseUtcDate(fromDate);
  const toMs = parseUtcDate(toDate);
  if (toMs < fromMs) {
    throw new BacktestEngineError('INVALID_MARKET_DATA', 'The date range is not valid.');
  }
  const stepMs = TIMEFRAME_MS[timeframe];
  const endTimeMs = toMs + DAY_MS - 1;
  const tradingCandleCount = Math.ceil((endTimeMs - fromMs + 1) / stepMs);

  if (tradingCandleCount > maxCandles) {
    throw new BacktestEngineError(
      'CANDLE_LIMIT_EXCEEDED',
      `Candle count ${tradingCandleCount} exceeds maximum limit of ${maxCandles}.`,
    );
  }

  const startTimeMs = fromMs - warmupCount * stepMs;
  const byOpenTime = new Map<number, EngineCandle>();
  let cursor = startTimeMs;

  while (cursor <= endTimeMs) {
    const batch = await source.fetchKlineBatch({
      pair,
      timeframe,
      startTimeMs: cursor,
      endTimeMs,
      limit: BATCH_LIMIT,
      signal,
    });
    if (batch.length === 0) break;

    let furthestOpenTime = cursor - stepMs;
    for (const candle of batch) {
      if (candle.openTime < startTimeMs || candle.openTime > endTimeMs) continue;
      byOpenTime.set(candle.openTime, candle);
      furthestOpenTime = Math.max(furthestOpenTime, candle.openTime);
    }
    if (batch.length < BATCH_LIMIT) break;
    const nextCursor = furthestOpenTime + stepMs;
    if (nextCursor <= cursor) break;
    cursor = nextCursor;
  }

  const candles = [...byOpenTime.values()].sort((left, right) => left.openTime - right.openTime);
  return {
    candles,
    tradingStartTimeMs: candles[warmupCount]?.openTime ?? fromMs,
  };
}

export function createBinanceKlineBatchSource({
  fetch,
  timeoutMs,
  logger,
}: {
  fetch: typeof globalThis.fetch;
  timeoutMs: number;
  logger: Logger;
}): CandleBatchSource {
  return {
    async fetchKlineBatch({ pair, timeframe, startTimeMs, endTimeMs, limit, signal }) {
      const url = new URL('https://api.binance.com/api/v3/klines');
      url.search = new URLSearchParams({
        symbol: pair,
        interval: timeframe,
        startTime: String(startTimeMs),
        endTime: String(endTimeMs),
        limit: String(limit),
      }).toString();

      const controller = new AbortController();
      const timeout = setTimeout(() => {
        controller.abort();
      }, timeoutMs);
      const requestSignal =
        signal === undefined ? controller.signal : AbortSignal.any([signal, controller.signal]);

      try {
        const response = await fetch(url, { signal: requestSignal });
        const usedWeight = response.headers.get('X-MBX-USED-WEIGHT-1M');
        if (usedWeight !== null) {
          logger.debug({ usedWeight }, 'Binance returned the kline batch request weight.');
        }
        if (!response.ok) {
          throw new Error(`The candle source answered with status ${response.status}.`);
        }
        const payload: unknown = await response.json();
        const parsed = z.array(klineSchema).max(limit).safeParse(payload);
        if (!parsed.success) {
          throw new Error('The candle source returned invalid kline rows.', {
            cause: parsed.error,
          });
        }
        return parsed.data.map(([openTime, open, high, low, close, volume]) => ({
          openTime,
          open,
          high,
          low,
          close,
          volume,
          isClosed: true,
        }));
      } catch (error) {
        if (controller.signal.aborted) {
          throw new Error('The candle source timed out.', { cause: error });
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
