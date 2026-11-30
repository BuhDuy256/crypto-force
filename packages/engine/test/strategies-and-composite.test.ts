/**
 * Verifies the four MVP strategy plugins, StrategyRegistry extensibility,
 * and Composite Majority/Weighted signal combination rules.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/engine test`
 * Expected results: derived from docs/UCs/backtest.md (BT-65, BT-66, BT-95, BT-100, BT-106)
 * and docs/UCs/quality-attributes.md (QA-01).
 */
import type { EngineCandle } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  bollingerBandsStrategy,
  combineSignalAtBar,
  createDefaultStrategyRegistry,
  maCrossoverStrategy,
  normalizeCompositeWeights,
  rsiStrategy,
  runBacktest,
  supportResistanceStrategy,
} from '../src/index';
import type { StrategyDefinitionLike, StrategyPlugin } from '../src/index';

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

describe('MVP strategy plugins', () => {
  it('emits only HOLD on completely flat candles across all four plugins', () => {
    const flat = makeFlatCandles(30, 100);
    expect(
      maCrossoverStrategy
        .generateSignals(flat, {
          kind: 'ma_crossover',
          maType: 'sma',
          fastPeriod: 3,
          slowPeriod: 6,
          signalMode: 'crossover',
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        })
        .every((s) => s === 'HOLD'),
    ).toBe(true);
    expect(
      rsiStrategy
        .generateSignals(flat, {
          kind: 'rsi',
          period: 5,
          oversold: 30,
          overbought: 70,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        })
        .every((s) => s === 'HOLD'),
    ).toBe(true);
    expect(
      bollingerBandsStrategy
        .generateSignals(flat, {
          kind: 'bollinger_bands',
          period: 5,
          stdDevMultiplier: 2,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        })
        .every((s) => s === 'HOLD'),
    ).toBe(true);
    expect(
      supportResistanceStrategy
        .generateSignals(flat, {
          kind: 'support_resistance',
          lookback: 5,
          tolerancePercent: 0.5,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        })
        .every((s) => s === 'HOLD'),
    ).toBe(true);
  });

  it('supports registering a custom 5th strategy plugin without editing core engine', () => {
    interface CustomThresholdDef extends StrategyDefinitionLike {
      readonly kind: 'custom_threshold';
      readonly buyBelow: number;
      readonly sellAbove: number;
    }

    const customPlugin: StrategyPlugin<CustomThresholdDef> = {
      kind: 'custom_threshold',
      getWarmupBars: () => 0,
      generateSignals: (candles, def) =>
        candles.map((c) =>
          c.close < def.buyBelow ? 'BUY' : c.close > def.sellAbove ? 'SELL' : 'HOLD',
        ),
    };

    const registry = createDefaultStrategyRegistry().register(customPlugin);
    const candles = makeCandles([90, 100, 120, 130]);
    const execute = () =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'custom_threshold',
            buyBelow: 95,
            sellAbove: 115,
            allowShort: false,
            stopLossPercent: null,
            takeProfitPercent: null,
          } as CustomThresholdDef,
          config: {
            pair: 'BTCUSDT',
            timeframe: '1h',
            capitalUsd: 1000,
            feePercent: 0,
            slippageBps: 0,
            warmupCount: 0,
            maxCandles: 500_000,
            maxMissingRatio: 0.05,
          },
        },
        { registry },
      );

    expect(registry.listKinds()).toContain('custom_threshold');
    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.side).toBe('LONG');
    expect(execute().trades[0]?.entryPrice).toBe(100);
    expect(execute().trades[0]?.exitPrice).toBe(130);
  });
});

describe('Composite signal combination', () => {
  it('resolves Majority Vote ties to HOLD and selects strict winner otherwise', () => {
    expect(combineSignalAtBar(['BUY', 'BUY', 'SELL'], 'majority')).toBe('BUY');
    expect(combineSignalAtBar(['SELL', 'SELL', 'HOLD'], 'majority')).toBe('SELL');
    expect(combineSignalAtBar(['BUY', 'SELL'], 'majority')).toBe('HOLD');
    expect(combineSignalAtBar(['BUY', 'SELL', 'HOLD'], 'majority')).toBe('HOLD');
  });

  it('normalizes weights to sum to 1 and applies +-0.3 threshold for Weighted Vote', () => {
    expect(normalizeCompositeWeights([2, 3, 5])).toEqual([0.2, 0.3, 0.5]);
    expect(combineSignalAtBar(['BUY', 'HOLD', 'HOLD'], 'weighted', [0.3, 0.35, 0.35])).toBe('BUY');
    expect(combineSignalAtBar(['BUY', 'HOLD', 'HOLD'], 'weighted', [0.29, 0.355, 0.355])).toBe(
      'HOLD',
    );
    expect(combineSignalAtBar(['SELL', 'HOLD', 'HOLD'], 'weighted', [0.3, 0.35, 0.35])).toBe(
      'SELL',
    );
    expect(combineSignalAtBar(['BUY', 'SELL'], 'weighted', [0.6, 0.4])).toBe('HOLD');
  });

  it('rejects zero total weight when normalizing', () => {
    expect(() => normalizeCompositeWeights([0, 0])).toThrow(/greater than zero/i);
  });
});
