/**
 * Verifies the macdStrategy plugin for crossover/histogram signals, invalid periods,
 * flat-candle safety, zero look-ahead bias, deterministic accounting, and composite execution.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/engine test -- test/macd-extensibility.test.ts`
 * Expected results: derived from implementation/plan/task-41-macd-plugin-and-extensibility-proof.md,
 * docs/UCs/quality-attributes.md (QA-01), and docs/UCs/backtest.md (BT-31, BT-48, BT-106, BT-109, BT-111).
 */
import type {
  CompositeStrategyDefinition,
  EngineCandle,
  MacdStrategyDefinition,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import { defaultStrategyRegistry, macdStrategy, runBacktest } from '../src/index';

function makeCandles(closes: readonly number[]): EngineCandle[] {
  return closes.map((close, index) => ({
    openTime: 1_700_000_000_000 + index * 3_600_000,
    open: close,
    high: close + 1,
    low: Math.max(0.1, close - 1),
    close,
    volume: 10,
  }));
}

function makeFlatCandles(count: number, price: number): EngineCandle[] {
  return Array.from({ length: count }, (_, index) => ({
    openTime: 1_700_000_000_000 + index * 3_600_000,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: 0,
  }));
}

function makeWaveCandles(count: number): EngineCandle[] {
  const closes = Array.from({ length: count }, (_, index) => {
    const wave = Math.sin(index / 5) * 15 + Math.cos(index / 11) * 8;

    return Math.max(5, 100 + wave);
  });

  return makeCandles(closes);
}

const baseConfig = {
  pair: 'BTCUSDT' as const,
  timeframe: '1h' as const,
  capitalUsd: 1000,
  feePercent: 0,
  slippageBps: 0,
  warmupCount: 0,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

describe('macdStrategy plugin', () => {
  it('registers in defaultStrategyRegistry and matches the golden crossover trade', () => {
    const definition: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 2,
      slowPeriod: 3,
      signalPeriod: 2,
      signalMode: 'crossover',
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const candles = makeCandles([10, 10, 10, 10, 20, 20, 5, 5]);

    expect(defaultStrategyRegistry.listKinds()).toContain('macd');
    expect(macdStrategy.getWarmupBars(definition)).toBe(4);
    expect(macdStrategy.generateSignals(candles, definition)).toEqual([
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'BUY',
      'HOLD',
      'SELL',
      'HOLD',
    ]);

    const runGolden = () =>
      runBacktest({
        candles,
        strategy: definition,
        config: baseConfig,
      });

    expect(runGolden().trades).toHaveLength(1);
    expect(runGolden().trades[0]).toMatchObject({
      side: 'LONG',
      entryPrice: 20,
      exitPrice: 5,
      netPnlUsd: -750,
    });
    expect(runGolden().summary.netPnlUsd).toBeCloseTo(-750, 6);
    expect(runGolden().equityCurve.at(-1)?.accountValueUsd).toBeCloseTo(250, 6);
  });

  it('emits BUY when macd > signal and SELL when macd < signal in histogram mode', () => {
    const definition: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 2,
      slowPeriod: 3,
      signalPeriod: 2,
      signalMode: 'histogram',
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const candles = makeCandles([10, 10, 10, 10, 20, 20, 5, 5]);

    expect(macdStrategy.getWarmupBars(definition)).toBe(3);
    expect(macdStrategy.generateSignals(candles, definition)).toEqual([
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'BUY',
      'BUY',
      'SELL',
      'SELL',
    ]);
  });

  it('rejects invalid integer periods with RangeError', () => {
    const candles = makeCandles([10, 11, 12, 13, 14]);
    const base: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 2,
      slowPeriod: 3,
      signalPeriod: 2,
      signalMode: 'crossover',
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const invalidDefs: MacdStrategyDefinition[] = [
      { ...base, fastPeriod: 0 },
      { ...base, slowPeriod: 1 },
      { ...base, fastPeriod: 3, slowPeriod: 3 },
      { ...base, fastPeriod: 4, slowPeriod: 3 },
      { ...base, signalPeriod: 0 },
      { ...base, fastPeriod: 1.5 },
    ];

    for (const def of invalidDefs) {
      expect(() => macdStrategy.getWarmupBars(def)).toThrow(RangeError);
      expect(() => macdStrategy.generateSignals(candles, def)).toThrow(RangeError);
    }
  });

  it('emits only HOLD with zero NaN values on flat candles', () => {
    const flat = makeFlatCandles(40, 100);
    const crossoverDef: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 5,
      slowPeriod: 12,
      signalPeriod: 4,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const histogramDef: MacdStrategyDefinition = {
      ...crossoverDef,
      signalMode: 'histogram',
    };

    expect(macdStrategy.generateSignals(flat, crossoverDef).every((s) => s === 'HOLD')).toBe(true);
    expect(macdStrategy.generateSignals(flat, histogramDef).every((s) => s === 'HOLD')).toBe(true);

    const runFlat = () =>
      runBacktest({
        candles: flat,
        strategy: crossoverDef,
        config: baseConfig,
      });

    expect(runFlat().trades).toHaveLength(0);
    expect(Number.isNaN(runFlat().summary.netPnlUsd)).toBe(false);
    expect(Number.isNaN(runFlat().summary.score)).toBe(false);
    expect(runFlat().equityCurve.every((point) => Number.isFinite(point.accountValueUsd))).toBe(
      true,
    );
  });

  it('has zero look-ahead bias when candles after index t are mutated', () => {
    const original = makeWaveCandles(60);
    const mutated = original.map((candle, index) =>
      index > 30
        ? {
            ...candle,
            open: candle.open * 3,
            high: candle.high * 3,
            low: candle.low * 3,
            close: candle.close * 3,
          }
        : candle,
    );

    let allPrefixesIdentical = true;

    for (const signalMode of ['crossover', 'histogram'] as const) {
      const definition: MacdStrategyDefinition = {
        kind: 'macd',
        fastPeriod: 4,
        slowPeriod: 9,
        signalPeriod: 3,
        signalMode,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      };
      const originalPrefix = JSON.stringify(
        macdStrategy.generateSignals(original, definition).slice(0, 31),
      );
      const mutatedPrefix = JSON.stringify(
        macdStrategy.generateSignals(mutated, definition).slice(0, 31),
      );

      if (mutatedPrefix !== originalPrefix) {
        allPrefixesIdentical = false;
      }
    }

    expect(allPrefixesIdentical).toBe(true);
  });

  it('is deterministic and satisfies fee and slippage accounting invariants', () => {
    const candles = makeWaveCandles(120);
    const definition: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 5,
      slowPeriod: 12,
      signalPeriod: 4,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 3,
      takeProfitPercent: 6,
    };
    const config = {
      ...baseConfig,
      capitalUsd: 10_000,
      feePercent: 0.1,
      slippageBps: 5,
    };

    const measureInvariants = () => {
      const first = runBacktest({ candles, strategy: definition, config });
      const second = runBacktest({ candles, strategy: definition, config });
      const sumTradeNet = first.trades.reduce((sum, trade) => sum + trade.netPnlUsd, 0);
      const finalEquity = first.equityCurve.at(-1)?.accountValueUsd ?? 0;

      return {
        tradeCount: first.trades.length,
        isDeterministic: JSON.stringify(first.summary) === JSON.stringify(second.summary),
        accountingError: Math.abs(
          first.summary.grossPnlUsd -
            first.summary.totalFeeUsd -
            first.summary.totalSlippageUsd -
            first.summary.netPnlUsd,
        ),
        capitalError: Math.abs(config.capitalUsd + sumTradeNet - finalEquity),
      };
    };

    expect(measureInvariants().tradeCount).toBeGreaterThan(0);
    expect(measureInvariants().isDeterministic).toBe(true);
    expect(measureInvariants().accountingError).toBeLessThan(1e-6);
    expect(measureInvariants().capitalError).toBeLessThan(1e-6);
  });

  it('executes composite majority and weighted strategies combining macd, rsi, and ma_crossover', () => {
    const candles = makeWaveCandles(150);
    const blocks: CompositeStrategyDefinition['blocks'] = [
      {
        kind: 'macd',
        fastPeriod: 5,
        slowPeriod: 12,
        signalPeriod: 4,
        signalMode: 'histogram',
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
      {
        kind: 'rsi',
        period: 10,
        oversold: 35,
        overbought: 65,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
      {
        kind: 'ma_crossover',
        maType: 'ema',
        fastPeriod: 5,
        slowPeriod: 15,
        signalMode: 'trend',
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    ];

    for (const voteMethod of ['majority', 'weighted'] as const) {
      const runComposite = () =>
        runBacktest({
          candles,
          strategy: {
            kind: 'composite',
            voteMethod,
            blocks,
            weights: [0.5, 0.25, 0.25],
            stopLossPercent: 3,
            takeProfitPercent: 6,
          },
          config: {
            ...baseConfig,
            capitalUsd: 5000,
            feePercent: 0.1,
            slippageBps: 5,
          },
        });

      expect(runComposite().candleCount).toBe(150);
      expect(runComposite().trades.length).toBeGreaterThan(0);
      expect(runComposite().summary.score).toBeGreaterThanOrEqual(0);
      expect(runComposite().summary.score).toBeLessThanOrEqual(100);
    }
  });
});
