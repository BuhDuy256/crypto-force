/**
 * Verifies pure zero-I/O indicator calculations (SMA, EMA, RSI, Bollinger Bands, Support/Resistance)
 * against hand-calculated golden values and flat-candle edge cases.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/engine test`
 * Expected results: hand-calculated from docs/architecture/11-strategy.md and docs/UCs/backtest.md (BT-106).
 */
import type { EngineCandle } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  calculateBollingerBands,
  calculateEma,
  calculateRsi,
  calculateSma,
  calculateSupportResistance,
} from '../src/index';

describe('calculateSma and calculateEma', () => {
  it('computes exact SMA values with null warmup prefix', () => {
    expect(calculateSma([10, 20, 30, 40, 50], 3)).toEqual([null, null, 20, 30, 40]);
  });

  it('computes exact EMA seeded by SMA with k = 2 / (period + 1)', () => {
    expect(calculateEma([10, 20, 30, 40, 50], 3)).toEqual([null, null, 20, 30, 40]);
  });
});

describe('calculateRsi', () => {
  it('computes Wilder RSI and keeps flat candles finite at 50', () => {
    expect(calculateRsi([10, 11, 12, 13], 3)).toEqual([null, null, null, 100]);
    expect(calculateRsi([100, 100, 100, 100, 100], 3)).toEqual([null, null, null, 50, 50]);
    expect(calculateRsi([10, 12, 11, 13], 3)[3]).toBeCloseTo(80, 10);
  });
});

describe('calculateBollingerBands', () => {
  it('computes population standard deviation bands and collapses cleanly on flat series', () => {
    const expectedSigma = Math.sqrt(200 / 3);

    expect(calculateBollingerBands([10, 20, 30], 3, 2)[0]).toBeNull();
    expect(calculateBollingerBands([10, 20, 30], 3, 2)[1]).toBeNull();
    expect(calculateBollingerBands([10, 20, 30], 3, 2)[2]?.middle).toBeCloseTo(20, 10);
    expect(calculateBollingerBands([10, 20, 30], 3, 2)[2]?.upper).toBeCloseTo(
      20 + 2 * expectedSigma,
      10,
    );
    expect(calculateBollingerBands([10, 20, 30], 3, 2)[2]?.lower).toBeCloseTo(
      20 - 2 * expectedSigma,
      10,
    );
    expect(calculateBollingerBands([50, 50, 50], 3, 2)[2]).toEqual({
      upper: 50,
      middle: 50,
      lower: 50,
    });
  });
});

describe('calculateSupportResistance', () => {
  it('uses strictly prior lookback candles without including the current bar', () => {
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 110, low: 90, close: 105, volume: 1 },
      { openTime: 60_000, open: 105, high: 120, low: 95, close: 115, volume: 1 },
      { openTime: 120_000, open: 115, high: 200, low: 50, close: 130, volume: 1 },
    ];

    expect(calculateSupportResistance(candles, 2)).toEqual([
      null,
      null,
      { support: 90, resistance: 120 },
    ]);
  });
});
