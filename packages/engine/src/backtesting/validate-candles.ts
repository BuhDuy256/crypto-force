import { engineCandleSchema } from '@crypto-force/shared';
import type { EngineBacktestConfig, EngineCandle, MarketTimeframe } from '@crypto-force/shared';

export type BacktestEngineErrorCode =
  | 'INVALID_MARKET_DATA'
  | 'EXCESSIVE_MISSING_CANDLES'
  | 'CANDLE_LIMIT_EXCEEDED'
  | 'INVALID_STRATEGY_RULES'
  | 'CANCELLED';

export class BacktestEngineError extends Error {
  readonly code: BacktestEngineErrorCode;

  constructor(code: BacktestEngineErrorCode, message: string) {
    super(message);
    this.name = 'BacktestEngineError';
    this.code = code;
  }
}

const TIMEFRAME_MS: Record<MarketTimeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

export interface ValidatedCandlesResult {
  tradingCandleCount: number;
  missingCandleCount: number;
  expectedTradingCandleCount: number;
}

export function validateCandles(
  candles: readonly EngineCandle[],
  config: EngineBacktestConfig,
): ValidatedCandlesResult {
  if (candles.length === 0) {
    throw new BacktestEngineError(
      'INVALID_MARKET_DATA',
      'Market data is invalid. Try again later.',
    );
  }

  if (config.warmupCount >= candles.length) {
    throw new BacktestEngineError(
      'INVALID_MARKET_DATA',
      'Market data is invalid. Try again later.',
    );
  }

  const tradingCandleCount = candles.length - config.warmupCount;

  if (tradingCandleCount > config.maxCandles) {
    throw new BacktestEngineError(
      'CANDLE_LIMIT_EXCEEDED',
      `Candle count ${tradingCandleCount} exceeds maximum limit of ${config.maxCandles}.`,
    );
  }

  let previousOpenTime = -1;

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const parsed = engineCandleSchema.safeParse(candle);

    if (!parsed.success || !candle) {
      throw new BacktestEngineError(
        'INVALID_MARKET_DATA',
        'Market data is invalid. Try again later.',
      );
    }

    if (i > 0 && candle.openTime <= previousOpenTime) {
      throw new BacktestEngineError(
        'INVALID_MARKET_DATA',
        'Market data is invalid. Try again later.',
      );
    }
    previousOpenTime = candle.openTime;
  }

  const stepMs = TIMEFRAME_MS[config.timeframe];
  let missingCandleCount = 0;

  for (let i = config.warmupCount + 1; i < candles.length; i += 1) {
    const prev = candles[i - 1];
    const curr = candles[i];

    if (!prev || !curr) {
      continue;
    }
    const delta = curr.openTime - prev.openTime;

    if (delta > stepMs) {
      missingCandleCount += Math.floor(delta / stepMs) - 1;
    }
  }

  const expectedTradingCandleCount = tradingCandleCount + missingCandleCount;
  const missingRatio =
    expectedTradingCandleCount > 0 ? missingCandleCount / expectedTradingCandleCount : 0;

  if (missingRatio > config.maxMissingRatio) {
    throw new BacktestEngineError(
      'EXCESSIVE_MISSING_CANDLES',
      `Missing ${missingCandleCount} candles out of ${expectedTradingCandleCount} expected candles.`,
    );
  }

  return {
    tradingCandleCount,
    missingCandleCount,
    expectedTradingCandleCount,
  };
}
