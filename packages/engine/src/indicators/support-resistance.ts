import type { EngineCandle } from '@crypto-force/shared';

export interface SupportResistancePoint {
  support: number;
  resistance: number;
}

export function calculateSupportResistance(
  candles: readonly EngineCandle[],
  lookback: number,
): (SupportResistancePoint | null)[] {
  if (!Number.isInteger(lookback) || lookback < 2) {
    throw new RangeError(
      'Support/Resistance lookback must be an integer greater than or equal to 2.',
    );
  }

  const result: (SupportResistancePoint | null)[] = new Array<SupportResistancePoint | null>(
    candles.length,
  ).fill(null);

  for (let i = lookback; i < candles.length; i += 1) {
    let support = Number.POSITIVE_INFINITY;
    let resistance = Number.NEGATIVE_INFINITY;

    for (let j = i - lookback; j < i; j += 1) {
      const candle = candles[j];

      if (!candle) {
        continue;
      }

      if (candle.low < support) {
        support = candle.low;
      }

      if (candle.high > resistance) {
        resistance = candle.high;
      }
    }
    result[i] = { support, resistance };
  }

  return result;
}
