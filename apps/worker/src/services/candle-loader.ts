// Historical candle loader for Backtest worker runs. It reads a UTC date range from a
// `CandleBatchSource` in 1,000-candle pages, prepends the warmup candles that start before
// the From date, removes duplicate page boundaries, and keeps the candles in open-time order.
// The engine never calls this module: `apps/worker` owns the network access.
import { BacktestEngineError } from '@crypto-force/engine';
import type { BacktestTimeframe, EngineCandle, MarketPair } from '@crypto-force/shared';
import type { Logger } from 'pino';

const DAY_MS = 86_400_000;
const BATCH_LIMIT = 1_000;
const PARALLEL_BATCH_CONCURRENCY = 4;
const DECIMAL_RE = /^-?\d+(?:\.\d+)?$/;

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

function parseDecimalField(value: unknown): number | null {
  if (typeof value !== 'string' || !DECIMAL_RE.test(value)) return null;
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function parseKlineBatch(payload: unknown, limit: number): EngineCandle[] {
  if (!Array.isArray(payload) || payload.length > limit) {
    throw new Error('The candle source returned invalid kline rows.');
  }

  const candles: EngineCandle[] = new Array<EngineCandle>(payload.length);

  for (let index = 0; index < payload.length; index += 1) {
    const row: unknown = payload[index];

    if (!Array.isArray(row) || row.length !== 12) {
      throw new Error('The candle source returned invalid kline rows.');
    }
    const openTime: unknown = row[0];
    const closeTime: unknown = row[6];
    const open = parseDecimalField(row[1]);
    const high = parseDecimalField(row[2]);
    const low = parseDecimalField(row[3]);
    const close = parseDecimalField(row[4]);
    const volume = parseDecimalField(row[5]);

    if (
      !isNonNegativeInt(openTime) ||
      !isNonNegativeInt(closeTime) ||
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      volume === null
    ) {
      throw new Error('The candle source returned invalid kline rows.');
    }
    candles[index] = {
      openTime,
      open,
      high,
      low,
      close,
      volume,
      isClosed: true,
    };
  }

  return candles;
}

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
  const pageSpanMs = BATCH_LIMIT * stepMs;
  const estimatedPages = Math.ceil((endTimeMs - startTimeMs + 1) / pageSpanMs);
  const candles: EngineCandle[] = [];
  let lastOpenTime = -Infinity;
  let needsDedupSort = false;

  if (estimatedPages > 2) {
    const pageStarts: number[] = [];

    for (let cursor = startTimeMs; cursor <= endTimeMs; cursor += pageSpanMs) {
      pageStarts.push(cursor);
    }
    const pageResults: EngineCandle[][] = new Array<EngineCandle[]>(pageStarts.length);
    let nextPageIndex = 0;

    async function runPageWorker(): Promise<void> {
      while (nextPageIndex < pageStarts.length) {
        const currentIndex = nextPageIndex;

        nextPageIndex += 1;
        const pageStart = pageStarts[currentIndex];

        if (pageStart === undefined) return;
        const pageEnd = Math.min(endTimeMs, pageStart + pageSpanMs - 1);

        pageResults[currentIndex] = await source.fetchKlineBatch({
          pair,
          timeframe,
          startTimeMs: pageStart,
          endTimeMs: pageEnd,
          limit: BATCH_LIMIT,
          signal,
        });
      }
    }

    const workerCount = Math.min(PARALLEL_BATCH_CONCURRENCY, pageStarts.length);

    await Promise.all(Array.from({ length: workerCount }, () => runPageWorker()));

    for (const batch of pageResults) {
      for (const candle of batch) {
        if (candle.openTime < startTimeMs || candle.openTime > endTimeMs) continue;

        if (candle.openTime > lastOpenTime) {
          candles.push(candle);
          lastOpenTime = candle.openTime;
        } else {
          candles.push(candle);
          needsDedupSort = true;
        }
      }
    }
  } else {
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

        if (candle.openTime > lastOpenTime) {
          candles.push(candle);
          lastOpenTime = candle.openTime;
        } else {
          candles.push(candle);
          needsDedupSort = true;
        }
        furthestOpenTime = Math.max(furthestOpenTime, candle.openTime);
      }

      if (batch.length < BATCH_LIMIT) break;
      const nextCursor = furthestOpenTime + stepMs;

      if (nextCursor <= cursor) break;
      cursor = nextCursor;
    }
  }

  let orderedCandles = candles;

  if (needsDedupSort) {
    const byOpenTime = new Map<number, EngineCandle>();

    for (const candle of candles) {
      byOpenTime.set(candle.openTime, candle);
    }
    orderedCandles = [...byOpenTime.values()].sort((left, right) => left.openTime - right.openTime);
  }

  return {
    candles: orderedCandles,
    tradingStartTimeMs: orderedCandles[warmupCount]?.openTime ?? fromMs,
  };
}

export interface CachedCandleBatchSource extends CandleBatchSource {
  beginBurst(): void;
  endBurst(): void;
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return promise;

  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException('The request was aborted.', 'AbortError'),
    );
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new DOMException('The request was aborted.', 'AbortError'),
      );
    };

    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export function createCachedCandleBatchSource({
  source,
  maxEntries = 1_000,
}: {
  source: CandleBatchSource;
  maxEntries?: number;
}): CachedCandleBatchSource {
  const cache = new Map<string, EngineCandle[]>();
  const inflight = new Map<string, Promise<EngineCandle[]>>();
  let activeBursts = 0;

  async function fetchAlignedBucket(
    pair: MarketPair,
    timeframe: BacktestTimeframe,
    bucketStart: number,
    bucketEnd: number,
    limit: number,
    signal: AbortSignal | undefined,
  ): Promise<EngineCandle[]> {
    const key = `${pair}:${timeframe}:${String(bucketStart)}:${String(bucketEnd)}:${String(limit)}`;

    if (activeBursts > 0) {
      const hit = cache.get(key);

      if (hit !== undefined) {
        return raceWithAbort(Promise.resolve(hit), signal);
      }
    }

    const existing = inflight.get(key);

    if (existing !== undefined) {
      return raceWithAbort(existing, signal);
    }

    // Do not forward one caller's AbortSignal to the shared upstream fetch; otherwise
    // cancelling one job would abort other concurrent jobs awaiting the same bucket.
    const pending = source
      .fetchKlineBatch({
        pair,
        timeframe,
        startTimeMs: bucketStart,
        endTimeMs: bucketEnd,
        limit,
      })
      .then((candles) => {
        if (activeBursts > 0) {
          if (cache.size >= maxEntries) {
            const oldestKey = cache.keys().next().value;

            if (oldestKey !== undefined) cache.delete(oldestKey);
          }
          cache.set(key, candles);
        }

        return candles;
      })
      .finally(() => {
        inflight.delete(key);
      });

    inflight.set(key, pending);

    return raceWithAbort(pending, signal);
  }

  return {
    beginBurst() {
      activeBursts += 1;
    },
    endBurst() {
      activeBursts = Math.max(0, activeBursts - 1);

      if (activeBursts === 0) {
        cache.clear();
      }
    },
    async fetchKlineBatch(params) {
      const stepMs = TIMEFRAME_MS[params.timeframe];
      const bucketSpanMs = params.limit * stepMs;
      const firstBucketStart = Math.floor(params.startTimeMs / bucketSpanMs) * bucketSpanMs;
      const windowEnd = Math.min(params.endTimeMs, params.startTimeMs + bucketSpanMs - 1);
      const lastBucketStart = Math.floor(windowEnd / bucketSpanMs) * bucketSpanMs;

      const buckets: Promise<EngineCandle[]>[] = [
        fetchAlignedBucket(
          params.pair,
          params.timeframe,
          firstBucketStart,
          firstBucketStart + bucketSpanMs - 1,
          params.limit,
          params.signal,
        ),
      ];

      if (lastBucketStart > firstBucketStart) {
        buckets.push(
          fetchAlignedBucket(
            params.pair,
            params.timeframe,
            lastBucketStart,
            lastBucketStart + bucketSpanMs - 1,
            params.limit,
            params.signal,
          ),
        );
      }

      const loadedBuckets = await Promise.all(buckets);
      const merged: EngineCandle[] = [];

      for (const bucket of loadedBuckets) {
        for (const candle of bucket) {
          if (candle.openTime < params.startTimeMs || candle.openTime > params.endTimeMs) continue;
          merged.push(candle);

          if (merged.length === params.limit) return merged;
        }
      }

      return merged;
    },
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

        return parseKlineBatch(payload, limit);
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
