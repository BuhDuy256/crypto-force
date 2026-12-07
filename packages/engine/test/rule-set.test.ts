/**
 * Verifies the rule_set strategy plugin (AND/OR depth-2 condition trees, all five leaf kinds,
 * warmup calculation, simultaneous entry tie-breaking, flat-candle handling, zero look-ahead)
 * and dedicated exit signal execution in runBacktest (ADR-015, ADR-020, ENGINE_VERSION 1.1.0).
 * Environment: pure Vitest unit test with no external dependencies or I/O.
 * Run: `pnpm --filter @crypto-force/engine test -- test/rule-set.test.ts`
 * Expected results: hand-calculated from docs/architecture/11-strategy.md,
 * docs/architecture/13-backtesting.md, docs/architecture/30-decisions.md (ADR-015, ADR-020),
 * and docs/UCs/backtest.md (BT-31, BT-48, BT-93, BT-106, BT-109).
 */
import type { EngineCandle, RuleSetStrategyDefinition } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import { ruleSetStrategy, runBacktest } from '../src/index';

const HOUR_MS = 3_600_000;

function makeCandlesFromCloses(
  closes: readonly number[],
  opens?: readonly number[],
): EngineCandle[] {
  return closes.map((close, index) => {
    const open = opens?.[index] ?? close;

    return {
      openTime: 1_700_000_000_000 + index * HOUR_MS,
      open,
      high: Math.max(open, close) + 1,
      low: Math.max(0.1, Math.min(open, close) - 1),
      close,
      volume: 10,
    };
  });
}

function makeFlatCandles(count: number, price: number): EngineCandle[] {
  return Array.from({ length: count }, (_, index) => ({
    openTime: 1_700_000_000_000 + index * HOUR_MS,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: 0,
  }));
}

const zeroCostConfig = {
  pair: 'BTCUSDT' as const,
  timeframe: '1h' as const,
  capitalUsd: 1000,
  feePercent: 0,
  slippageBps: 0,
  warmupCount: 0,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

describe('ruleSetStrategy and dedicated exit signals', () => {
  it('opens LONG only when AND entry leaves both hold and closes at next bar open on dedicated exitLong', () => {
    // Hand calculation for RSI(3) < 30 AND BB(3, 1) close <= lower, exitLong RSI(3) > 60:
    // i=3 (close 91.5): RSI=13.04 (<30 true), BB window [90,91,91.5] lower=90.21 (close<=lower false) -> HOLD
    // i=6 (close 104):  RSI=61.92 (<30 false), BB window [105,105,104] lower=104.20 (close<=lower true) -> HOLD
    // i=7 (close 80):   RSI=13.89 (<30 true), BB window [105,104,80] lower=84.78 (close<=lower true) -> BUY
    // i=8 (open 82):    LONG opens at 82; close 85 gives RSI=30.69 (<=60) -> exit NONE
    // i=9 (close 120):  RSI=77.27 (>60 true) -> EXIT_LONG
    // i=10 (open 122):  LONG closes at 122 with closeReason = 'SIGNAL'
    const closes = [100, 90, 91, 91.5, 105, 105, 104, 80, 85, 120, 125];
    const opens = [100, 100, 90, 91, 92, 105, 105, 104, 82, 86, 122];
    const candles = makeCandlesFromCloses(closes, opens);

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'rsi_threshold', period: 3, operator: 'lt', threshold: 30 },
          {
            kind: 'bollinger_band',
            period: 3,
            stdDevMultiplier: 1,
            band: 'lower',
            operator: 'below_or_equal',
          },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 3, operator: 'gt', threshold: 60 }],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, strategy);
    const getExitSignals = () => ruleSetStrategy.generateExitSignals?.(candles, strategy);
    const execute = () => runBacktest({ candles, strategy, config: zeroCostConfig });

    expect(getSignals()[3]).toBe('HOLD');
    expect(getSignals()[6]).toBe('HOLD');
    expect(getSignals()[7]).toBe('BUY');
    expect(getExitSignals()?.[8]).toBe('NONE');
    expect(getExitSignals()?.[9]).toBe('EXIT_LONG');

    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.side).toBe('LONG');
    expect(execute().trades[0]?.entryPrice).toBe(82);
    expect(execute().trades[0]?.exitPrice).toBe(122);
    expect(execute().trades[0]?.closeReason).toBe('SIGNAL');
  });

  it('evaluates a depth-2 AND/OR tree (price_ma AND (rsi_threshold OR support_resistance)) across true and false branches', () => {
    // Hand calculation for SMA(3) price_ma above AND (RSI(3) > 70 OR SR(3, tol 0) break_above_resistance):
    // i=3 (close 101): SMA=100.33 (true), RSI=100 (>70 true), prior max high=101 (close>101 false) -> BUY
    // i=4 (close 80):  SMA=93.67 (false), RSI=3.08 (>70 false), prior max high=102 (false) -> HOLD
    // i=6 (close 82):  SMA=81 (true), RSI=17.38 (>70 false), prior max high=102 (false) -> HOLD
    // i=7 (close 86):  SMA=83 (true), RSI=46.04 (>70 false), prior max high=85 (close>85 true) -> BUY
    // i=10 (close 145): SMA=148.33 (false), RSI=81.43 (>70 true), prior max high=151 (false) -> HOLD
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: HOUR_MS, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: 2 * HOUR_MS, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: 3 * HOUR_MS, open: 100, high: 102, low: 100, close: 101, volume: 10 },
      { openTime: 4 * HOUR_MS, open: 84, high: 85, low: 79, close: 80, volume: 10 },
      { openTime: 5 * HOUR_MS, open: 80, high: 82, low: 80, close: 81, volume: 10 },
      { openTime: 6 * HOUR_MS, open: 81, high: 83, low: 81, close: 82, volume: 10 },
      { openTime: 7 * HOUR_MS, open: 85, high: 87, low: 85, close: 86, volume: 10 },
      { openTime: 8 * HOUR_MS, open: 149, high: 151, low: 148, close: 150, volume: 10 },
      { openTime: 9 * HOUR_MS, open: 150, high: 151, low: 149, close: 150, volume: 10 },
      { openTime: 10 * HOUR_MS, open: 146, high: 147, low: 144, close: 145, volume: 10 },
    ];

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'price_ma', maType: 'sma', period: 3, operator: 'above' },
          {
            op: 'or',
            conditions: [
              { kind: 'rsi_threshold', period: 3, operator: 'gt', threshold: 70 },
              {
                kind: 'support_resistance',
                lookback: 3,
                tolerancePercent: 0,
                condition: 'break_above_resistance',
              },
            ],
          },
        ],
      },
      entryShort: null,
      exitLong: null,
      exitShort: null,
      allowShort: false,
      stopLossPercent: 5,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, strategy);

    expect(getSignals()[3]).toBe('BUY');
    expect(getSignals()[4]).toBe('HOLD');
    expect(getSignals()[6]).toBe('HOLD');
    expect(getSignals()[7]).toBe('BUY');
    expect(getSignals()[10]).toBe('HOLD');
  });

  it('evaluates ma_compare cross_above and cross_below signals and adds one warmup bar for each crossover leaf kind', () => {
    // Hand calculation for SMA(2) vs SMA(3) on [100, 100, 100, 90, 90, 120]:
    // i=2: fast=100, slow=100 -> HOLD
    // i=3: fast=95, slow=96.67 (prev 100>=100 and curr 95<96.67 -> cross_below) -> SELL
    // i=4: fast=90, slow=93.33 (prev 95<96.67 -> not a new cross) -> HOLD
    // i=5: fast=105, slow=100 (prev 90<=93.33 and curr 105>100 -> cross_above) -> BUY
    const candles = makeCandlesFromCloses([100, 100, 100, 90, 90, 120]);
    const crossoverStrategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          {
            kind: 'ma_compare',
            maType: 'sma',
            fastPeriod: 2,
            slowPeriod: 3,
            operator: 'cross_above',
          },
        ],
      },
      entryShort: {
        op: 'and',
        conditions: [
          {
            kind: 'ma_compare',
            maType: 'sma',
            fastPeriod: 2,
            slowPeriod: 3,
            operator: 'cross_below',
          },
        ],
      },
      exitLong: null,
      exitShort: null,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, crossoverStrategy);

    expect(getSignals()[2]).toBe('HOLD');
    expect(getSignals()[3]).toBe('SELL');
    expect(getSignals()[4]).toBe('HOLD');
    expect(getSignals()[5]).toBe('BUY');

    const baseRuleSet: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: null,
      entryShort: null,
      exitLong: null,
      exitShort: null,
      allowShort: false,
      stopLossPercent: 5,
      takeProfitPercent: null,
    };

    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            { kind: 'ma_compare', maType: 'ema', fastPeriod: 2, slowPeriod: 5, operator: 'above' },
          ],
        },
      }),
    ).toBe(4);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            {
              kind: 'ma_compare',
              maType: 'ema',
              fastPeriod: 2,
              slowPeriod: 5,
              operator: 'cross_above',
            },
          ],
        },
      }),
    ).toBe(5);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [{ kind: 'price_ma', maType: 'sma', period: 5, operator: 'above' }],
        },
      }),
    ).toBe(4);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [{ kind: 'price_ma', maType: 'sma', period: 5, operator: 'cross_below' }],
        },
      }),
    ).toBe(5);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [{ kind: 'rsi_threshold', period: 7, operator: 'gt', threshold: 60 }],
        },
      }),
    ).toBe(7);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            { kind: 'rsi_threshold', period: 7, operator: 'cross_above', threshold: 60 },
          ],
        },
      }),
    ).toBe(8);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            {
              kind: 'bollinger_band',
              period: 5,
              stdDevMultiplier: 2,
              band: 'upper',
              operator: 'above_or_equal',
            },
          ],
        },
      }),
    ).toBe(4);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            {
              kind: 'bollinger_band',
              period: 5,
              stdDevMultiplier: 2,
              band: 'upper',
              operator: 'cross_above',
            },
          ],
        },
      }),
    ).toBe(5);
    expect(
      ruleSetStrategy.getWarmupBars({
        ...baseRuleSet,
        entryLong: {
          op: 'and',
          conditions: [
            {
              kind: 'support_resistance',
              lookback: 6,
              tolerancePercent: 0.5,
              condition: 'near_support',
            },
          ],
        },
      }),
    ).toBe(6);
  });

  it('emits HOLD when entryLong and entryShort both hold on the same bar, and EXIT_BOTH when both exits hold', () => {
    // At i=2..4 flat close=100 gives RSI(2)=50 (between 40 and 60 -> both entryLong and entryShort true).
    // At i=5 close=120 gives RSI(2)=100 (only entryLong true).
    // At i=6 close=50 gives RSI(2)=12.5 (only entryShort true).
    const candles = makeCandlesFromCloses([100, 100, 100, 100, 100, 120, 50]);

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'gt', threshold: 40 }],
      },
      entryShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'lt', threshold: 60 }],
      },
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'gte', threshold: 45 }],
      },
      exitShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'lte', threshold: 55 }],
      },
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, strategy);
    const getExitSignals = () => ruleSetStrategy.generateExitSignals?.(candles, strategy);

    expect(getSignals()[2]).toBe('HOLD');
    expect(getSignals()[5]).toBe('BUY');
    expect(getSignals()[6]).toBe('SELL');

    expect(getExitSignals()?.[2]).toBe('EXIT_BOTH');
    expect(getExitSignals()?.[5]).toBe('EXIT_LONG');
    expect(getExitSignals()?.[6]).toBe('EXIT_SHORT');
  });

  it('closes LONG on bar open and blocks same-bar LONG reopen when entryLong and exitLong fire together', () => {
    // i=2 (close 95): SMA(2)=92.5 -> BUY; RSI(2)=33.33 -> exit NONE
    // i=3 (open 96, close 120): opens LONG at 96; SMA(2)=107.5 -> BUY AND RSI(2)=84.62 (>60) -> EXIT_LONG
    // i=4 (open 125, close 115): closes LONG at 125 (SIGNAL), must NOT reopen LONG at 125; close 115 < SMA(2)=117.5 -> HOLD
    // i=5 (open 114, close 110): remains flat with exactly 1 trade closed at 125
    const closes = [100, 90, 95, 120, 115, 110];
    const opens = [100, 100, 90, 96, 125, 114];
    const candles = makeCandlesFromCloses(closes, opens);

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [{ kind: 'price_ma', maType: 'sma', period: 2, operator: 'above' }],
      },
      entryShort: null,
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'gt', threshold: 60 }],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, strategy);
    const getExitSignals = () => ruleSetStrategy.generateExitSignals?.(candles, strategy);
    const execute = () => runBacktest({ candles, strategy, config: zeroCostConfig });

    expect(getSignals()[3]).toBe('BUY');
    expect(getExitSignals()?.[3]).toBe('EXIT_LONG');

    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.entryPrice).toBe(96);
    expect(execute().trades[0]?.exitPrice).toBe(125);
    expect(execute().trades[0]?.closeReason).toBe('SIGNAL');
  });

  it('closes SHORT on dedicated exitShort and allows opposite-side SHORT entry after exitLong on the same open', () => {
    // i=2 (close 88): RSI(2)=0 -> BUY (entryLong < 25)
    // i=3 (open 96, close 120): opens LONG at 96; RSI(2)=84.21 -> SELL (entryShort > 70) AND EXIT_LONG (> 60)
    // i=4 (open 125, close 90): closes LONG at 125 (SIGNAL), opens SHORT at 125; RSI(2)=32.65 -> EXIT_SHORT (< 35) and HOLD (>= 25)
    // i=5 (open 88, close 85): closes SHORT at 88 (SIGNAL) with no further trade
    const closes = [100, 90, 88, 120, 90, 85];
    const opens = [100, 100, 90, 96, 125, 88];
    const candles = makeCandlesFromCloses(closes, opens);

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'lt', threshold: 25 }],
      },
      entryShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'gt', threshold: 70 }],
      },
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'gt', threshold: 60 }],
      },
      exitShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'lt', threshold: 35 }],
      },
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const execute = () => runBacktest({ candles, strategy, config: zeroCostConfig });

    expect(execute().trades).toHaveLength(2);
    expect(execute().trades[0]?.side).toBe('LONG');
    expect(execute().trades[0]?.entryPrice).toBe(96);
    expect(execute().trades[0]?.exitPrice).toBe(125);
    expect(execute().trades[0]?.closeReason).toBe('SIGNAL');
    expect(execute().trades[1]?.side).toBe('SHORT');
    expect(execute().trades[1]?.entryPrice).toBe(125);
    expect(execute().trades[1]?.exitPrice).toBe(88);
    expect(execute().trades[1]?.closeReason).toBe('SIGNAL');
  });

  it('closes SHORT on bar open and blocks same-bar SHORT reopen when entryShort and exitShort fire together', () => {
    // i=2 (close 105): SMA(2)=107.5 -> SELL; RSI(2)=66.67 -> exit NONE
    // i=3 (open 104, close 80): opens SHORT at 104; SMA(2)=92.5 -> SELL AND RSI(2)=15.38 (<35) -> EXIT_SHORT
    // i=4 (open 78, close 85): closes SHORT at 78 (SIGNAL), must NOT reopen SHORT at 78; close 85 > SMA(2)=82.5 -> HOLD
    // i=5 (open 86, close 90): remains flat with exactly 1 SHORT trade closed at 78
    const closes = [100, 110, 105, 80, 85, 90];
    const opens = [100, 100, 110, 104, 78, 86];
    const candles = makeCandlesFromCloses(closes, opens);

    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: null,
      entryShort: {
        op: 'and',
        conditions: [{ kind: 'price_ma', maType: 'sma', period: 2, operator: 'below' }],
      },
      exitLong: null,
      exitShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 2, operator: 'lt', threshold: 35 }],
      },
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const getSignals = () => ruleSetStrategy.generateSignals(candles, strategy);
    const getExitSignals = () => ruleSetStrategy.generateExitSignals?.(candles, strategy);
    const execute = () => runBacktest({ candles, strategy, config: zeroCostConfig });

    expect(getSignals()[3]).toBe('SELL');
    expect(getExitSignals()?.[3]).toBe('EXIT_SHORT');

    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.side).toBe('SHORT');
    expect(execute().trades[0]?.entryPrice).toBe(104);
    expect(execute().trades[0]?.exitPrice).toBe(78);
    expect(execute().trades[0]?.closeReason).toBe('SIGNAL');
  });

  it('prevents look-ahead bias in signals and exitSignals when future candles change (BT-48)', () => {
    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'or',
        conditions: [
          {
            kind: 'ma_compare',
            maType: 'ema',
            fastPeriod: 3,
            slowPeriod: 6,
            operator: 'cross_above',
          },
          { kind: 'price_ma', maType: 'sma', period: 5, operator: 'cross_above' },
        ],
      },
      entryShort: {
        op: 'and',
        conditions: [
          {
            kind: 'support_resistance',
            lookback: 5,
            tolerancePercent: 0.5,
            condition: 'break_below_support',
          },
        ],
      },
      exitLong: {
        op: 'or',
        conditions: [
          { kind: 'rsi_threshold', period: 7, operator: 'cross_above', threshold: 65 },
          {
            kind: 'bollinger_band',
            period: 5,
            stdDevMultiplier: 1.5,
            band: 'upper',
            operator: 'cross_above',
          },
        ],
      },
      exitShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 4, operator: 'lt', threshold: 35 }],
      },
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const baseCloses = Array.from({ length: 40 }, (_, i) => 100 + 15 * Math.sin(i / 3));
    const baseCandles = makeCandlesFromCloses(baseCloses);
    const pivot = 20;
    const mutatedCandles = baseCandles.map((candle, index) =>
      index > pivot
        ? {
            ...candle,
            open: candle.open * 3,
            high: candle.high * 4,
            low: candle.low * 0.25,
            close: candle.close * 2.5,
          }
        : candle,
    );

    const baseSignalPrefix = ruleSetStrategy
      .generateSignals(baseCandles, strategy)
      .slice(0, pivot + 1);
    const mutatedSignalPrefix = ruleSetStrategy
      .generateSignals(mutatedCandles, strategy)
      .slice(0, pivot + 1);
    const baseExitPrefix = ruleSetStrategy
      .generateExitSignals?.(baseCandles, strategy)
      .slice(0, pivot + 1);
    const mutatedExitPrefix = ruleSetStrategy
      .generateExitSignals?.(mutatedCandles, strategy)
      .slice(0, pivot + 1);

    let signalsPrefixIdentical = baseSignalPrefix.some((signal) => signal !== 'HOLD');

    if (JSON.stringify(baseSignalPrefix) !== JSON.stringify(mutatedSignalPrefix)) {
      signalsPrefixIdentical = false;
    }

    let exitSignalsPrefixIdentical =
      baseExitPrefix !== undefined &&
      mutatedExitPrefix !== undefined &&
      baseExitPrefix.length === pivot + 1 &&
      baseExitPrefix.some((signal) => signal !== 'NONE');

    if (JSON.stringify(baseExitPrefix) !== JSON.stringify(mutatedExitPrefix)) {
      exitSignalsPrefixIdentical = false;
    }

    expect(signalsPrefixIdentical).toBe(true);
    expect(exitSignalsPrefixIdentical).toBe(true);
  });

  it('produces zero NaN values and evaluates Bollinger and S/R leaves to false on flat candles (BT-106)', () => {
    const flatCandles = makeFlatCandles(25, 100);
    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'or',
        conditions: [
          {
            kind: 'bollinger_band',
            period: 5,
            stdDevMultiplier: 2,
            band: 'lower',
            operator: 'below_or_equal',
          },
          {
            kind: 'support_resistance',
            lookback: 5,
            tolerancePercent: 1,
            condition: 'near_support',
          },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'or',
        conditions: [
          {
            kind: 'bollinger_band',
            period: 5,
            stdDevMultiplier: 2,
            band: 'upper',
            operator: 'above_or_equal',
          },
          {
            kind: 'support_resistance',
            lookback: 5,
            tolerancePercent: 1,
            condition: 'near_resistance',
          },
        ],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const execute = () => runBacktest({ candles: flatCandles, strategy, config: zeroCostConfig });

    expect(
      ruleSetStrategy.generateSignals(flatCandles, strategy).every((signal) => signal === 'HOLD'),
    ).toBe(true);
    expect(
      ruleSetStrategy
        .generateExitSignals?.(flatCandles, strategy)
        .every((signal) => signal === 'NONE'),
    ).toBe(true);
    expect(execute().trades).toHaveLength(0);
    expect(Number.isFinite(execute().summary.netReturnUsd)).toBe(true);
    expect(Number.isFinite(execute().summary.score)).toBe(true);
    expect(execute().equityCurve.every((point) => Number.isFinite(point.accountValueUsd))).toBe(
      true,
    );
  });

  it('preserves BT-31 and BT-109 accounting invariants within 1e-6 and reports engineVersion 1.1.0', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + 20 * Math.sin(i / 4));
    const candles = makeCandlesFromCloses(closes);
    const strategy: RuleSetStrategyDefinition = {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'rsi_threshold', period: 5, operator: 'lt', threshold: 35 },
          { kind: 'price_ma', maType: 'ema', period: 5, operator: 'below' },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 5, operator: 'gt', threshold: 65 }],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: 8,
      takeProfitPercent: 15,
    };

    const config = {
      ...zeroCostConfig,
      capitalUsd: 10_000,
      feePercent: 0.1,
      slippageBps: 10,
      warmupCount: 10,
    };

    const execute = () => runBacktest({ candles, strategy, config });
    const output = execute();
    let maxTradeAccountingError = 0;

    for (const trade of output.trades) {
      const err = Math.abs(trade.grossPnlUsd - trade.feeUsd - trade.slippageUsd - trade.netPnlUsd);

      if (err > maxTradeAccountingError) {
        maxTradeAccountingError = err;
      }
    }
    const sumNetPnl = output.trades.reduce((sum, trade) => sum + trade.netPnlUsd, 0);
    const finalEquity =
      output.equityCurve[output.equityCurve.length - 1]?.accountValueUsd ?? config.capitalUsd;
    const capitalConservationError = Math.abs(config.capitalUsd + sumNetPnl - finalEquity);

    expect(execute().engineVersion).toBe('1.1.0');
    expect(execute().trades.length).toBeGreaterThan(0);
    expect(maxTradeAccountingError).toBeLessThan(1e-6);
    expect(
      Math.abs(
        execute().summary.grossPnlUsd -
          execute().summary.totalFeeUsd -
          execute().summary.totalSlippageUsd -
          execute().summary.netPnlUsd,
      ),
    ).toBeLessThan(1e-6);
    expect(capitalConservationError).toBeLessThan(1e-6);
  });
});
