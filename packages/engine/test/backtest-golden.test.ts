/**
 * Verifies golden trade simulation, SL/TP ordering, open-gap fills, end-of-period close,
 * bankruptcy floor, missing-candle validation, cancellation, progress monotonicity, and Score.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/engine test`
 * Expected results: hand-calculated from docs/UCs/backtest.md (BT-31, BT-62, BT-64, BT-67..BT-84,
 * BT-91, BT-93, BT-96, BT-99, BT-107..BT-110).
 */
import type { EngineCandle, EngineSignal } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  BacktestEngineError,
  calculateBacktestScore,
  createDefaultStrategyRegistry,
  runBacktest,
} from '../src/index';
import type { StrategyDefinitionLike, StrategyPlugin } from '../src/index';

interface ScriptedDef extends StrategyDefinitionLike {
  readonly kind: 'scripted';
  readonly script: readonly EngineSignal[];
}

function createScriptedRegistry() {
  const plugin: StrategyPlugin<ScriptedDef> = {
    kind: 'scripted',
    getWarmupBars: () => 0,
    generateSignals: (_candles, def) => [...def.script],
  };

  return createDefaultStrategyRegistry().register(plugin);
}

const baseConfig = {
  pair: 'BTCUSDT' as const,
  timeframe: '1h' as const,
  capitalUsd: 1000,
  feePercent: 0.1,
  slippageBps: 10,
  warmupCount: 0,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

describe('Golden trade simulation and accounting', () => {
  it('matches hand-calculated entry, exit, fee, slippage, grossPnl, and netPnl for a LONG trade', () => {
    const registry = createScriptedRegistry();
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 102, low: 98, close: 100, volume: 10 },
      { openTime: 3_600_000, open: 100, high: 105, low: 99, close: 104, volume: 10 },
      { openTime: 7_200_000, open: 110, high: 112, low: 109, close: 110, volume: 10 },
    ];
    const execute = () =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'scripted',
            script: ['BUY', 'SELL', 'HOLD'],
            allowShort: false,
            stopLossPercent: null,
            takeProfitPercent: null,
          } as ScriptedDef,
          config: baseConfig,
        },
        { registry },
      );

    // Hand calculation:
    // entryFee = 1000 * 0.001 = 1.0, entryNotional = 999
    // entryPrice = 100.1, qty = 999 / 100.1
    // exitPrice = 109.89, exitFee = qty * 109.89 * 0.001
    const qty = 999 / 100.1;
    const expectedExitFee = qty * 109.89 * 0.001;
    const expectedGross = qty * 10;
    const expectedSlippage = qty * 0.21;
    const expectedFee = 1 + expectedExitFee;
    const expectedNet = expectedGross - expectedFee - expectedSlippage;

    expect(execute().engineVersion).toBe('1.1.0');
    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.entryPrice).toBeCloseTo(100.1, 8);
    expect(execute().trades[0]?.exitPrice).toBeCloseTo(109.89, 8);
    expect(execute().trades[0]?.grossPnlUsd).toBeCloseTo(expectedGross, 8);
    expect(execute().trades[0]?.feeUsd).toBeCloseTo(expectedFee, 8);
    expect(execute().trades[0]?.slippageUsd).toBeCloseTo(expectedSlippage, 8);
    expect(execute().trades[0]?.netPnlUsd).toBeCloseTo(expectedNet, 8);
    expect(execute().summary.netReturnUsd).toBeCloseTo(expectedNet, 8);
    expect(
      Math.abs(
        execute().summary.grossPnlUsd -
          execute().summary.totalFeeUsd -
          execute().summary.totalSlippageUsd -
          execute().summary.netPnlUsd,
      ),
    ).toBeLessThan(1e-9);
  });

  it('closes at Stop Loss when both SL and TP are hit in the same candle (BT-73)', () => {
    const registry = createScriptedRegistry();
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: 3_600_000, open: 100, high: 110, low: 90, close: 105, volume: 10 },
    ];
    const execute = () =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'scripted',
            script: ['BUY', 'HOLD'],
            allowShort: false,
            stopLossPercent: 5,
            takeProfitPercent: 5,
          } as ScriptedDef,
          config: { ...baseConfig, feePercent: 0, slippageBps: 0 },
        },
        { registry },
      );

    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.closeReason).toBe('STOP_LOSS');
    expect(execute().trades[0]?.exitPrice).toBeCloseTo(95, 8);
  });

  it('fills at bar open when bar opens beyond Stop Loss (BT-74)', () => {
    const registry = createScriptedRegistry();
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: 3_600_000, open: 100, high: 102, low: 98, close: 101, volume: 10 },
      { openTime: 7_200_000, open: 85, high: 90, low: 80, close: 88, volume: 10 },
    ];
    const execute = () =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'scripted',
            script: ['BUY', 'HOLD', 'HOLD'],
            allowShort: false,
            stopLossPercent: 5,
            takeProfitPercent: 20,
          } as ScriptedDef,
          config: { ...baseConfig, feePercent: 0, slippageBps: 0 },
        },
        { registry },
      );

    expect(execute().trades).toHaveLength(1);
    expect(execute().trades[0]?.closeReason).toBe('OPEN_GAP_STOP_LOSS');
    expect(execute().trades[0]?.exitPrice).toBe(85);
  });

  it('closes open trade at end of period (BT-75) and floors equity at 0 on bankruptcy (BT-108)', () => {
    const registry = createScriptedRegistry();
    const candles: EngineCandle[] = [
      { openTime: 0, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { openTime: 3_600_000, open: 100, high: 102, low: 99, close: 101, volume: 10 },
      { openTime: 7_200_000, open: 250, high: 260, low: 245, close: 250, volume: 10 },
    ];
    const execute = () =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'scripted',
            script: ['SELL', 'HOLD', 'HOLD'],
            allowShort: true,
            stopLossPercent: null,
            takeProfitPercent: null,
          } as ScriptedDef,
          config: { ...baseConfig, feePercent: 0, slippageBps: 0 },
        },
        { registry },
      );

    expect(execute().bankrupt).toBe(true);
    expect(execute().trades[0]?.closeReason).toBe('END_OF_PERIOD');
    expect(execute().summary.netReturnUsd).toBe(-1000);
    expect(execute().summary.maxDrawdownPercent).toBe(-100);
    expect(execute().assumptions.some((a) => a.includes('0 USD'))).toBe(true);
  });
});

describe('Validation, progress, cancellation, and Score', () => {
  it('rejects invalid OHLCV (BT-107) and excessive missing candles above 5% (BT-79)', () => {
    const badCandle: EngineCandle[] = [
      { openTime: 0, open: 100, high: 90, low: 95, close: 98, volume: 1 },
    ];

    expect(() =>
      runBacktest({
        candles: badCandle,
        strategy: {
          kind: 'rsi',
          period: 2,
          oversold: 30,
          overbought: 70,
          allowShort: false,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        config: baseConfig,
      }),
    ).toThrow(BacktestEngineError);

    const gappy: EngineCandle[] = [
      { openTime: 0, open: 100, high: 101, low: 99, close: 100, volume: 1 },
      { openTime: 36_000_000, open: 101, high: 102, low: 100, close: 101, volume: 1 },
    ];
    let caughtCode = '';

    try {
      runBacktest({
        candles: gappy,
        strategy: {
          kind: 'rsi',
          period: 2,
          oversold: 30,
          overbought: 70,
          allowShort: false,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        config: baseConfig,
      });
    } catch (error) {
      caughtCode = error instanceof BacktestEngineError ? error.code : '';
    }
    expect(caughtCode).toBe('EXCESSIVE_MISSING_CANDLES');
  });

  it('reports monotonic progress (BT-83, BT-84) and supports cooperative cancellation', () => {
    const candles: EngineCandle[] = Array.from({ length: 600 }, (_, i) => {
      const open = 100 + (i % 10);
      const close = 100 + ((i + 1) % 10);

      return {
        openTime: i * 3_600_000,
        open,
        high: Math.max(open, close) + 2,
        low: Math.min(open, close) - 2,
        close,
        volume: 10,
      };
    });
    const progressEvents: number[] = [];

    runBacktest(
      {
        candles,
        strategy: {
          kind: 'rsi',
          period: 14,
          oversold: 30,
          overbought: 70,
          allowShort: false,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        config: baseConfig,
      },
      { onProgress: (pct) => progressEvents.push(pct) },
    );

    expect(progressEvents.length).toBeGreaterThan(0);
    expect(progressEvents[progressEvents.length - 1]).toBe(100);
    const isMonotonic = progressEvents.every(
      (value, index) => index === 0 || value >= (progressEvents[index - 1] ?? 0),
    );

    expect(isMonotonic).toBe(true);

    expect(() =>
      runBacktest(
        {
          candles,
          strategy: {
            kind: 'rsi',
            period: 14,
            oversold: 30,
            overbought: 70,
            allowShort: false,
            stopLossPercent: null,
            takeProfitPercent: null,
          },
          config: baseConfig,
        },
        { shouldCancel: () => true },
      ),
    ).toThrow(/cancelled/i);
  });

  it('matches BT-64 Project Brief Score examples and returns null ratios on zero trades (BT-82, BT-110)', () => {
    expect(calculateBacktestScore(25, -8, 55, true)).toBe(74.6);
    expect(calculateBacktestScore(30, -45, 55, true)).toBe(47);
    expect(calculateBacktestScore(0, 0, 0, false)).toBe(60);

    const flat: EngineCandle[] = Array.from({ length: 20 }, (_, i) => ({
      openTime: i * 3_600_000,
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 0,
    }));
    const executeFlat = () =>
      runBacktest({
        candles: flat,
        strategy: {
          kind: 'rsi',
          period: 5,
          oversold: 30,
          overbought: 70,
          allowShort: false,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        config: baseConfig,
      });

    expect(executeFlat().summary.hasTrades).toBe(false);
    expect(executeFlat().summary.totalTrades).toBe(0);
    expect(executeFlat().summary.profitFactor).toBeNull();
    expect(executeFlat().summary.sharpeRatio).toBeNull();
  });
});
