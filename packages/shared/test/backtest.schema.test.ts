import { describe, expect, it } from 'vitest';
import {
  backtestRunDetailSchema,
  backtestTradesPageSchema,
  createBacktestInputSchema,
} from '../src/schemas/backtest.schema';

describe('backtest schemas', () => {
  const validInput = {
    pair: 'BTCUSDT' as const,
    timeframe: '5m' as const,
    from: '2025-05-01',
    to: '2025-05-15',
    capitalUsd: 100,
    strategyName: 'MA Crossover',
    strategyId: null,
    feePercent: 0.08,
    slippageBps: 5,
  };

  it('accepts a valid manual backtest setup', () => {
    expect(createBacktestInputSchema.safeParse(validInput).success).toBe(true);
  });

  it('rejects end dates on or before start date', () => {
    expect(createBacktestInputSchema.safeParse({ ...validInput, to: '2025-05-01' }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, to: '2025-04-30' }).success).toBe(
      false,
    );
  });

  it('enforces numeric bounds for capital, fee percent, and integer slippage bps', () => {
    expect(createBacktestInputSchema.safeParse({ ...validInput, capitalUsd: 0.99 }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, feePercent: -0.01 }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, feePercent: 1.01 }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, slippageBps: -1 }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, slippageBps: 101 }).success).toBe(
      false,
    );
    expect(createBacktestInputSchema.safeParse({ ...validInput, slippageBps: 2.5 }).success).toBe(
      false,
    );
  });

  it('accepts the daily timeframe and an optional unsaved executable definition', () => {
    expect(createBacktestInputSchema.safeParse({ ...validInput, timeframe: '1d' }).success).toBe(
      true,
    );
    const definition = {
      kind: 'ma_crossover' as const,
      maType: 'sma' as const,
      fastPeriod: 20,
      slowPeriod: 50,
      signalMode: 'trend' as const,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    expect(
      createBacktestInputSchema.safeParse({ ...validInput, unsavedDefinition: definition }).success,
    ).toBe(true);
    expect(
      createBacktestInputSchema.safeParse({
        ...validInput,
        unsavedDefinition: { ...definition, fastPeriod: 60 },
      }).success,
    ).toBe(false);
  });

  it('validates a paginated trades page', () => {
    const trade = {
      index: 1,
      openedAt: '2025-05-01T00:00:00.000Z',
      openedTimeSec: 1_746_057_600,
      closedTimeSec: 1_746_061_200,
      side: 'LONG' as const,
      pnlUsd: 1,
      pnlPercent: 1,
      entryPrice: 100,
      exitPrice: 101,
      stopLoss: 99,
      takeProfit: 102,
      feeUsd: 0.1,
      slippageUsd: 0.05,
      heldDuration: '1h 0m',
    };

    expect(
      backtestTradesPageSchema.parse({
        items: [{ ...trade, stopLoss: null, takeProfit: null }],
        page: 1,
        pageSize: 10,
        total: 1,
      }).items[0],
    ).toMatchObject({ stopLoss: null, takeProfit: null });
    expect(
      backtestTradesPageSchema.safeParse({
        items: [{ ...trade, stopLoss: 0, takeProfit: null }],
        page: 1,
        pageSize: 10,
        total: 1,
      }).success,
    ).toBe(false);
    expect(
      backtestTradesPageSchema.safeParse({ items: [trade], page: 1, pageSize: 50, total: 1 })
        .success,
    ).toBe(true);
    expect(
      backtestTradesPageSchema.safeParse({ items: [], page: 0, pageSize: 50, total: 0 }).success,
    ).toBe(false);
    expect(
      backtestTradesPageSchema.safeParse({ items: [], page: 1, pageSize: 0, total: 0 }).success,
    ).toBe(false);
    expect(
      backtestTradesPageSchema.safeParse({ items: [], page: 1, pageSize: 50, total: -1 }).success,
    ).toBe(false);
    expect(
      backtestTradesPageSchema.safeParse({
        items: [trade],
        page: 1,
        pageSize: 50,
        total: 1,
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('validates engine version, candle range, and evaluation metrics on a run detail', () => {
    const trade = {
      index: 1,
      openedAt: '2025-05-01T00:00:00.000Z',
      openedTimeSec: 1_746_057_600,
      closedTimeSec: 1_746_061_200,
      side: 'LONG' as const,
      pnlUsd: 1,
      pnlPercent: 1,
      entryPrice: 100,
      exitPrice: 101,
      stopLoss: 99,
      takeProfit: 102,
      feeUsd: 0.1,
      slippageUsd: 0.05,
      heldDuration: '1h 0m',
    };
    const summary = {
      netReturnUsd: 8.42,
      netReturnPercent: 8.42,
      maxDrawdownUsd: -1.2,
      maxDrawdownPercent: -1.2,
      winRatePercent: 55.06,
      winningTrades: 98,
      totalTrades: 178,
      avgNetPerTradeUsd: 0.047,
      avgCostPerTradeUsd: 0.081,
      buyAndHoldPercent: 1.29,
      vsBuyAndHoldPts: 7.13,
      grossPnlUsd: 22.66,
      totalFeeUsd: 8.9,
      totalSlippageUsd: 5.34,
      netPnlUsd: 8.42,
      costShareOfGrossPercent: 62.84,
      supportLevel: 67_800,
      resistanceLevel: 70_200,
      assumptions: ['Both LONG and SHORT positions'],
      equityCurve: [
        { timeSec: 1_746_057_600, accountValueUsd: 100, buyAndHoldUsd: 100, drawdownUsd: 0 },
        { timeSec: 1_746_061_200, accountValueUsd: 108.42, buyAndHoldUsd: 101.29, drawdownUsd: 0 },
      ],
      priceSeries: [
        {
          timeSec: 1_746_057_600,
          open: 68_100,
          high: 68_200,
          low: 68_000,
          close: 68_150,
          volume: 1,
          ma20: null,
          ma50: null,
        },
        {
          timeSec: 1_746_061_200,
          open: 68_150,
          high: 68_300,
          low: 68_100,
          close: 68_250,
          volume: 1,
          ma20: 68_150,
          ma50: null,
        },
      ],
      trades: [trade],
      score: 72.5,
      profitFactor: 1.8,
      sharpeRatio: 1.1,
    };
    const detail = {
      id: 'run-1',
      status: 'completed' as const,
      progressPercent: 100,
      strategyId: null,
      strategyName: 'MA Crossover',
      strategyVersion: 'built-in',
      strategyKind: 'builtin' as const,
      rules: ['LONG when MA(20) crosses above MA(50)'],
      pair: 'BTCUSDT' as const,
      timeframe: '1h' as const,
      from: '2025-05-01',
      to: '2025-05-15',
      capitalUsd: 100,
      feePercent: 0.08,
      slippageBps: 5,
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:02:00.000Z',
      resultLabel: '+8.42% · max DD −1.20%',
      failureReason: null,
      drift: { deletedFromLibrary: false, currentName: null, currentVersion: null },
      result: summary,
      engineVersion: '1.0.0',
      currentEngineVersion: '1.0.0',
      candleRange: {
        firstTimeSec: 1_746_057_600,
        lastTimeSec: 1_746_061_200,
        candleCount: 2,
        missingCandleCount: 0,
      },
    };

    expect(backtestRunDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      backtestRunDetailSchema.safeParse({ ...detail, result: { ...summary, score: 101 } }).success,
    ).toBe(false);
    expect(
      backtestRunDetailSchema.safeParse({
        ...detail,
        result: { ...summary, profitFactor: Number.POSITIVE_INFINITY },
      }).success,
    ).toBe(false);
    expect(
      backtestRunDetailSchema.safeParse({
        ...detail,
        candleRange: { ...detail.candleRange, missingCandleCount: -1 },
      }).success,
    ).toBe(false);
  });
});
