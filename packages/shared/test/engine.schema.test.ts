/**
 * Verifies shared engine Zod contracts for candles, single, composite, and rule_set strategies,
 * exit signals, and backtest configuration.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/shared test`
 * Expected results: derived from docs/UCs/backtest.md (BT-02, BT-05..BT-07, BT-66, BT-77, BT-100),
 * docs/UCs/strategy-engine.md (SE-37, SE-41, SE-42, SE-57, SE-67, SE-102), and ADR-015 / ADR-020.
 */
import { describe, expect, it } from 'vitest';
import {
  compositeStrategyDefinitionSchema,
  engineBacktestConfigSchema,
  engineCandleSchema,
  engineExitSignalSchema,
  executableStrategyDefinitionSchema,
  ruleGroupSchema,
  ruleSetStrategySchema,
  singleStrategyDefinitionSchema,
} from '../src/schemas/engine.schema';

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

  const rsiBelow30 = {
    kind: 'rsi_threshold' as const,
    period: 14,
    operator: 'lt' as const,
    threshold: 30,
  };
  const closeAtLowerBand = {
    kind: 'bollinger_band' as const,
    period: 20,
    stdDevMultiplier: 2,
    band: 'lower' as const,
    operator: 'below_or_equal' as const,
  };
  const priceAboveEma = {
    kind: 'price_ma' as const,
    maType: 'ema' as const,
    period: 50,
    operator: 'above' as const,
  };
  const nearSupport = {
    kind: 'support_resistance' as const,
    lookback: 20,
    tolerancePercent: 0.5,
    condition: 'near_support' as const,
  };
  const rsiAbove60 = {
    kind: 'rsi_threshold' as const,
    period: 14,
    operator: 'gt' as const,
    threshold: 60,
  };

  it('accepts a rule_set with depth-2 AND/OR entryLong and dedicated exitLong', () => {
    const validRuleSet = {
      kind: 'rule_set' as const,
      entryLong: {
        op: 'and' as const,
        conditions: [
          rsiBelow30,
          closeAtLowerBand,
          {
            op: 'or' as const,
            conditions: [priceAboveEma, nearSupport],
          },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'and' as const,
        conditions: [rsiAbove60],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    };

    expect(ruleSetStrategySchema.safeParse(validRuleSet).success).toBe(true);
    expect(executableStrategyDefinitionSchema.safeParse(validRuleSet).success).toBe(true);
  });

  it('rejects depth-3 nested conditions and groups with 7 conditions', () => {
    expect(
      ruleGroupSchema.safeParse({
        op: 'and',
        conditions: [
          {
            op: 'or',
            conditions: [
              {
                op: 'and',
                conditions: [rsiBelow30],
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      ruleGroupSchema.safeParse({
        op: 'and',
        conditions: [
          rsiBelow30,
          closeAtLowerBand,
          priceAboveEma,
          nearSupport,
          rsiAbove60,
          rsiBelow30,
          closeAtLowerBand,
        ],
      }).success,
    ).toBe(false);
  });

  it('enforces entry and exit requirements on rule_set strategies', () => {
    const entryGroup = { op: 'and' as const, conditions: [rsiBelow30] };

    // SE-41: no entry rule at all
    expect(
      ruleSetStrategySchema.safeParse({
        kind: 'rule_set',
        entryLong: null,
        entryShort: null,
        exitLong: null,
        exitShort: null,
        allowShort: false,
        stopLossPercent: 2,
        takeProfitPercent: 4,
      }).success,
    ).toBe(false);

    // SE-41: entryShort does not satisfy entry when allowShort is false
    expect(
      ruleSetStrategySchema.safeParse({
        kind: 'rule_set',
        entryLong: null,
        entryShort: entryGroup,
        exitLong: null,
        exitShort: null,
        allowShort: false,
        stopLossPercent: 2,
        takeProfitPercent: 4,
      }).success,
    ).toBe(false);

    // SE-42: LONG-only without exitLong, entryShort, stopLossPercent, or takeProfitPercent
    expect(
      ruleSetStrategySchema.safeParse({
        kind: 'rule_set',
        entryLong: entryGroup,
        entryShort: null,
        exitLong: null,
        exitShort: null,
        allowShort: false,
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);

    // SE-42: SHORT-only without exitShort, entryLong, stopLossPercent, or takeProfitPercent
    expect(
      ruleSetStrategySchema.safeParse({
        kind: 'rule_set',
        entryLong: null,
        entryShort: entryGroup,
        exitLong: null,
        exitShort: null,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      }).success,
    ).toBe(false);

    // SE-42: SHORT-only with stopLossPercent is accepted
    expect(
      ruleSetStrategySchema.safeParse({
        kind: 'rule_set',
        entryLong: null,
        entryShort: entryGroup,
        exitLong: null,
        exitShort: null,
        allowShort: true,
        stopLossPercent: 2,
        takeProfitPercent: null,
      }).success,
    ).toBe(true);
  });

  it('rejects ma_compare when fastPeriod is greater than or equal to slowPeriod', () => {
    const makeRuleSet = (fastPeriod: number, slowPeriod: number) => ({
      kind: 'rule_set' as const,
      entryLong: {
        op: 'and' as const,
        conditions: [
          {
            kind: 'ma_compare' as const,
            maType: 'ema' as const,
            fastPeriod,
            slowPeriod,
            operator: 'cross_above' as const,
          },
        ],
      },
      entryShort: null,
      exitLong: null,
      exitShort: null,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: null,
    });

    expect(ruleSetStrategySchema.safeParse(makeRuleSet(10, 20)).success).toBe(true);
    expect(ruleSetStrategySchema.safeParse(makeRuleSet(20, 20)).success).toBe(false);
    expect(ruleSetStrategySchema.safeParse(makeRuleSet(30, 20)).success).toBe(false);
  });

  it('accepts valid macd definitions, defaults signalMode to crossover, and rejects invalid periods', () => {
    const validMacd = {
      kind: 'macd' as const,
      fastPeriod: 12,
      slowPeriod: 26,
      signalPeriod: 9,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: 5,
    };

    const parseDefaultMode = () => {
      const parsed = singleStrategyDefinitionSchema.safeParse(validMacd);

      return parsed.success && parsed.data.kind === 'macd' ? parsed.data.signalMode : null;
    };
    const parseHistogramMode = () => {
      const parsed = executableStrategyDefinitionSchema.safeParse({
        ...validMacd,
        signalMode: 'histogram',
      });

      return parsed.success && parsed.data.kind === 'macd' ? parsed.data.signalMode : null;
    };
    const parseEqualPeriodsError = () => {
      const parsed = singleStrategyDefinitionSchema.safeParse({
        ...validMacd,
        fastPeriod: 26,
        slowPeriod: 26,
      });

      return parsed.success
        ? null
        : {
            path: parsed.error.issues[0]?.path,
            message: parsed.error.issues[0]?.message,
          };
    };

    expect(parseDefaultMode()).toBe('crossover');
    expect(parseHistogramMode()).toBe('histogram');
    expect(parseEqualPeriodsError()).toEqual({
      path: ['fastPeriod'],
      message: 'fastPeriod must be smaller than slowPeriod.',
    });

    expect(
      singleStrategyDefinitionSchema.safeParse({
        ...validMacd,
        fastPeriod: 30,
        slowPeriod: 26,
      }).success,
    ).toBe(false);
    expect(
      singleStrategyDefinitionSchema.safeParse({
        ...validMacd,
        fastPeriod: 0,
      }).success,
    ).toBe(false);
    expect(
      singleStrategyDefinitionSchema.safeParse({
        ...validMacd,
        signalPeriod: 0,
      }).success,
    ).toBe(false);
  });

  it('accepts a composite strategy containing a macd building block', () => {
    const compositeWithMacd = {
      kind: 'composite' as const,
      voteMethod: 'weighted' as const,
      blocks: [
        {
          kind: 'macd' as const,
          fastPeriod: 12,
          slowPeriod: 26,
          signalPeriod: 9,
          signalMode: 'crossover' as const,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        {
          kind: 'rsi' as const,
          period: 14,
          oversold: 30,
          overbought: 70,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      ],
      weights: [0.6, 0.4],
      stopLossPercent: 2,
      takeProfitPercent: 4,
    };

    expect(compositeStrategyDefinitionSchema.safeParse(compositeWithMacd).success).toBe(true);
    expect(executableStrategyDefinitionSchema.safeParse(compositeWithMacd).success).toBe(true);
  });
});

describe('engineExitSignalSchema', () => {
  it('accepts all four exit signal literals and rejects unknown values', () => {
    expect(engineExitSignalSchema.safeParse('EXIT_LONG').success).toBe(true);
    expect(engineExitSignalSchema.safeParse('EXIT_SHORT').success).toBe(true);
    expect(engineExitSignalSchema.safeParse('EXIT_BOTH').success).toBe(true);
    expect(engineExitSignalSchema.safeParse('NONE').success).toBe(true);
    expect(engineExitSignalSchema.safeParse('EXIT_ALL').success).toBe(false);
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
