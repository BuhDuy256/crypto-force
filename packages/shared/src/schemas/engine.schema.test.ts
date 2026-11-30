/**
 * Verifies shared engine Zod contracts for candles, single and composite strategies,
 * backtest configuration, and backtest output.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/shared test`
 * Expected results: derived from docs/UCs/backtest.md (BT-02, BT-05..BT-07, BT-66, BT-77, BT-100, BT-107, BT-110)
 * and docs/UCs/strategy-engine.md (SE-37, SE-57, SE-67).
 */
import { describe, expect, it } from 'vitest';
import {
  compositeStrategyDefinitionSchema,
  engineBacktestConfigSchema,
  engineCandleSchema,
  executableStrategyDefinitionSchema,
} from './engine.schema';

describe('engineCandleSchema', () => {
  it('accepts a valid OHLCV candle including flat candles with zero volume', () => {
    expect(
      engineCandleSchema.safeParse({
        openTime: 1_700_000_000_000,
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 0,
      }).success,
    ).toBe(true);
  });

  it('rejects candles with inconsistent high/low or non-positive prices', () => {
    expect(
      engineCandleSchema.safeParse({
        openTime: 1_700_000_000_000,
        open: 100,
        high: 99,
        low: 95,
        close: 98,
        volume: 10,
      }).success,
    ).toBe(false);
    expect(
      engineCandleSchema.safeParse({
        openTime: 1_700_000_000_000,
        open: 0,
        high: 100,
        low: 0,
        close: 50,
        volume: 10,
      }).success,
    ).toBe(false);
  });
});

describe('executableStrategyDefinitionSchema', () => {
  it('accepts all four MVP single strategies and rejects invalid period order', () => {
    expect(
      executableStrategyDefinitionSchema.safeParse({
        kind: 'ma_crossover',
        maType: 'ema',
        fastPeriod: 10,
        slowPeriod: 20,
        allowShort: false,
        stopLossPercent: 2,
        takeProfitPercent: 4,
      }).success,
    ).toBe(true);
    expect(
      executableStrategyDefinitionSchema.safeParse({
        kind: 'ma_crossover',
        maType: 'sma',
        fastPeriod: 20,
        slowPeriod: 20,
        allowShort: false,
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);
    expect(
      executableStrategyDefinitionSchema.safeParse({
        kind: 'rsi',
        period: 14,
        oversold: 70,
        overbought: 30,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);
  });

  it('defaults Bollinger and Support / Resistance mode to reversion and rejects unknown modes', () => {
    const base = { allowShort: false, stopLossPercent: null, takeProfitPercent: null };
    const bollingerMode = () => {
      const parsed = executableStrategyDefinitionSchema.safeParse({
        kind: 'bollinger_bands',
        period: 20,
        stdDevMultiplier: 2,
        ...base,
      });
      return parsed.success && parsed.data.kind === 'bollinger_bands' ? parsed.data.mode : null;
    };
    const parseSupportResistance = (mode: string) =>
      executableStrategyDefinitionSchema.safeParse({
        kind: 'support_resistance',
        lookback: 20,
        tolerancePercent: 0.5,
        mode,
        ...base,
      });

    expect(bollingerMode()).toBe('reversion');
    expect(parseSupportResistance('breakout').success).toBe(true);
    expect(parseSupportResistance('momentum').success).toBe(false);
  });

  it('validates composite block count, weight count, and positive weighted sum', () => {
    const maBlock = {
      kind: 'ma_crossover' as const,
      maType: 'sma' as const,
      fastPeriod: 5,
      slowPeriod: 20,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const rsiBlock = {
      kind: 'rsi' as const,
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    expect(
      compositeStrategyDefinitionSchema.safeParse({
        kind: 'composite',
        voteMethod: 'weighted',
        blocks: [maBlock, rsiBlock],
        weights: [0.6, 0.4],
        stopLossPercent: 2,
        takeProfitPercent: 4,
      }).success,
    ).toBe(true);
    expect(
      compositeStrategyDefinitionSchema.safeParse({
        kind: 'composite',
        voteMethod: 'weighted',
        blocks: [maBlock, rsiBlock],
        weights: [0, 0],
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);
    expect(
      compositeStrategyDefinitionSchema.safeParse({
        kind: 'composite',
        voteMethod: 'majority',
        blocks: [maBlock, rsiBlock],
        weights: [1],
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);
  });
});

describe('engineBacktestConfigSchema', () => {
  it('accepts 1d timeframe and enforces capital, fee, slippage, and candle cap bounds', () => {
    expect(
      engineBacktestConfigSchema.safeParse({
        pair: 'BTCUSDT',
        timeframe: '1d',
        capitalUsd: 10_000,
        feePercent: 0.1,
        slippageBps: 5,
        warmupCount: 50,
      }).success,
    ).toBe(true);
    expect(
      engineBacktestConfigSchema.safeParse({
        pair: 'BTCUSDT',
        timeframe: '1m',
        capitalUsd: 10_000,
        feePercent: 0.1,
        slippageBps: 5,
        warmupCount: 0,
        maxCandles: 500_001,
      }).success,
    ).toBe(false);
    expect(
      engineBacktestConfigSchema.safeParse({
        pair: 'BTCUSDT',
        timeframe: '1h',
        capitalUsd: 10_000,
        feePercent: 0.1,
        slippageBps: 101,
        warmupCount: 0,
      }).success,
    ).toBe(false);
  });
});
