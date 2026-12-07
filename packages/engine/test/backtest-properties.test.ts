/**
 * Property-based invariant tests for determinism (BT-111), zero look-ahead bias (BT-48),
 * and P/L accounting & capital conservation (BT-31, BT-109) across seeded synthetic market regimes.
 * Environment: pure Vitest unit test with deterministic PRNG (no unseeded randomness).
 * Run: `pnpm --filter @crypto-force/engine test`
 * Expected results: invariants from docs/UCs/backtest.md and Implementation Plan Review Focus.
 */
import type { EngineCandle, ExecutableStrategyDefinition } from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import { defaultStrategyRegistry, evaluateCompositeSignals, runBacktest } from '../src/index';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (1664525 * state + 1013904223) >>> 0;

    return state / 0x1_0000_0000;
  };
}

function generateSyntheticCandles(
  seed: number,
  count: number,
  drift = 0,
  volatility = 0.03,
): EngineCandle[] {
  const rand = createSeededRng(seed);
  const candles: EngineCandle[] = [];
  let price = 100;

  for (let i = 0; i < count; i += 1) {
    const open = price;
    const change = drift + (rand() - 0.5) * 2 * volatility;
    const close = Math.max(1, open * (1 + change));
    const wickUp = rand() * volatility * 0.8;
    const wickDown = rand() * volatility * 0.8;
    const high = Math.max(open, close) * (1 + wickUp);
    const low = Math.max(0.5, Math.min(open, close) * (1 - wickDown));

    candles.push({
      openTime: 1_700_000_000_000 + i * 3_600_000,
      open,
      high,
      low,
      close,
      volume: Math.floor(rand() * 1000),
    });
    price = close;
  }

  return candles;
}

const strategiesToTest: ExecutableStrategyDefinition[] = [
  {
    kind: 'ma_crossover',
    maType: 'ema',
    fastPeriod: 5,
    slowPeriod: 15,
    signalMode: 'crossover',
    allowShort: true,
    stopLossPercent: 3,
    takeProfitPercent: 6,
  },
  {
    kind: 'rsi',
    period: 10,
    oversold: 35,
    overbought: 65,
    allowShort: false,
    stopLossPercent: 4,
    takeProfitPercent: 8,
  },
  {
    kind: 'bollinger_bands',
    period: 12,
    stdDevMultiplier: 1.8,
    mode: 'breakout',
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  {
    kind: 'support_resistance',
    lookback: 10,
    tolerancePercent: 0.5,
    mode: 'breakout',
    allowShort: false,
    stopLossPercent: 2.5,
    takeProfitPercent: 5,
  },
  {
    kind: 'composite',
    voteMethod: 'weighted',
    blocks: [
      {
        kind: 'ma_crossover',
        maType: 'sma',
        fastPeriod: 4,
        slowPeriod: 12,
        signalMode: 'trend',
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
        kind: 'support_resistance',
        lookback: 8,
        tolerancePercent: 0.5,
        mode: 'reversion',
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    ],
    weights: [0.4, 0.3, 0.3],
    stopLossPercent: 3,
    takeProfitPercent: 6,
  },
  {
    kind: 'rule_set',
    entryLong: {
      op: 'and',
      conditions: [
        { kind: 'rsi_threshold', period: 8, operator: 'lt', threshold: 40 },
        {
          op: 'or',
          conditions: [
            {
              kind: 'bollinger_band',
              period: 10,
              stdDevMultiplier: 1.5,
              band: 'lower',
              operator: 'below_or_equal',
            },
            { kind: 'price_ma', maType: 'ema', period: 8, operator: 'below' },
          ],
        },
      ],
    },
    entryShort: {
      op: 'and',
      conditions: [
        {
          kind: 'ma_compare',
          maType: 'ema',
          fastPeriod: 4,
          slowPeriod: 12,
          operator: 'cross_below',
        },
      ],
    },
    exitLong: {
      op: 'and',
      conditions: [{ kind: 'rsi_threshold', period: 8, operator: 'gt', threshold: 62 }],
    },
    exitShort: {
      op: 'and',
      conditions: [{ kind: 'rsi_threshold', period: 8, operator: 'lt', threshold: 38 }],
    },
    allowShort: true,
    stopLossPercent: 4,
    takeProfitPercent: 8,
  },
];

function computeSignals(candles: readonly EngineCandle[], strategy: ExecutableStrategyDefinition) {
  return strategy.kind === 'composite'
    ? evaluateCompositeSignals(candles, strategy, defaultStrategyRegistry).signals
    : defaultStrategyRegistry.require(strategy.kind).generateSignals(candles, strategy);
}

function computeExitSignals(
  candles: readonly EngineCandle[],
  strategy: ExecutableStrategyDefinition,
) {
  if (strategy.kind === 'composite') {
    return undefined;
  }

  return defaultStrategyRegistry.require(strategy.kind).generateExitSignals?.(candles, strategy);
}

describe('Engine property invariants', () => {
  it('guarantees zero look-ahead bias: mutating future candles never alters signals or exitSignals at index t (BT-48)', () => {
    const baseCandles = generateSyntheticCandles(42, 80, 0.001, 0.04);
    const pivot = 45;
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

    let allPrefixesIdentical = true;

    for (const strategy of strategiesToTest) {
      const basePrefix = JSON.stringify(computeSignals(baseCandles, strategy).slice(0, pivot + 1));
      const mutatedPrefix = JSON.stringify(
        computeSignals(mutatedCandles, strategy).slice(0, pivot + 1),
      );

      if (basePrefix !== mutatedPrefix) {
        allPrefixesIdentical = false;
      }

      const baseExits = computeExitSignals(baseCandles, strategy);
      const mutatedExits = computeExitSignals(mutatedCandles, strategy);

      if (strategy.kind === 'rule_set' && (!baseExits || !mutatedExits)) {
        allPrefixesIdentical = false;
      }

      if (
        JSON.stringify(baseExits?.slice(0, pivot + 1)) !==
        JSON.stringify(mutatedExits?.slice(0, pivot + 1))
      ) {
        allPrefixesIdentical = false;
      }
    }
    expect(allPrefixesIdentical).toBe(true);
  });

  it('guarantees determinism (BT-111) and exact accounting invariance (BT-31, BT-109) across 30 seeded regimes', () => {
    let maxAccountingError = 0;
    let maxCapitalError = 0;
    let allDeterministic = true;
    let allScoresFinite = true;

    for (let seed = 1; seed <= 5; seed += 1) {
      const candles = generateSyntheticCandles(seed * 97, 120, (seed - 3) * 0.002, 0.04);

      for (const strategy of strategiesToTest) {
        const config = {
          pair: 'BTCUSDT' as const,
          timeframe: '1h' as const,
          capitalUsd: 10_000,
          feePercent: 0.1,
          slippageBps: 5,
          warmupCount: 20,
          maxCandles: 500_000,
          maxMissingRatio: 0.05,
        };

        const runA = runBacktest({ candles, strategy, config });
        const runB = runBacktest({ candles, strategy, config });

        if (JSON.stringify(runA) !== JSON.stringify(runB)) {
          allDeterministic = false;
        }

        const accountingErr = Math.abs(
          runA.summary.grossPnlUsd -
            runA.summary.totalFeeUsd -
            runA.summary.totalSlippageUsd -
            runA.summary.netPnlUsd,
        );

        if (accountingErr > maxAccountingError) {
          maxAccountingError = accountingErr;
        }

        const sumTradeNet = runA.trades.reduce((sum, trade) => sum + trade.netPnlUsd, 0);
        const lastEquity =
          runA.equityCurve[runA.equityCurve.length - 1]?.accountValueUsd ?? config.capitalUsd;
        const capitalErr = Math.abs(config.capitalUsd + sumTradeNet - lastEquity);

        if (capitalErr > maxCapitalError) {
          maxCapitalError = capitalErr;
        }

        if (!Number.isFinite(runA.summary.score)) {
          allScoresFinite = false;
        }
      }
    }

    expect(allDeterministic).toBe(true);
    expect(maxAccountingError).toBeLessThan(1e-6);
    expect(maxCapitalError).toBeLessThan(1e-6);
    expect(allScoresFinite).toBe(true);
  });
});
