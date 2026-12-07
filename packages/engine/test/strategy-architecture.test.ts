/**
 * Verifies Strategy Engine architecture invariants: Composite as a first-class StrategyPlugin,
 * SignalCombinerRegistry extensibility and configurable weightedThreshold, self-validating
 * plugin schemas in runBacktest, and plugin-owned overlays and signal explanations.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/engine test -- test/strategy-architecture.test.ts`
 * Expected results: derived from docs/UCs/backtest.md (BT-65, BT-71), standard EMA recurrence
 * (`k = 2/(period + 1)`), and Strategy Engine plugin contract requirements.
 */
import type {
  CompositeStrategyDefinition,
  EngineCandle,
  EngineNewsSentimentItem,
  MaCrossoverStrategyDefinition,
  RsiStrategyDefinition,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  BacktestEngineError,
  combineSignalAtBar,
  createDefaultSignalCombinerRegistry,
  createDefaultStrategyRegistry,
  defaultStrategyRegistry,
  maCrossoverStrategy,
  rsiStrategy,
  runBacktest,
  type SignalCombinerRegistry,
  type StrategyPlugin,
} from '../src/index';

const BASE_TIME = 1_700_000_000_000;
const HOUR_MS = 3_600_000;

function makeCandles(closes: readonly number[]): EngineCandle[] {
  return closes.map((close, index) => ({
    openTime: BASE_TIME + index * HOUR_MS,
    open: close,
    high: close + 2,
    low: Math.max(0.5, close - 2),
    close,
    volume: 100,
  }));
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

describe('Strategy Engine architecture', () => {
  it('registers composite as a first-class StrategyPlugin with warmup, news lookback, overlays, and explanations', () => {
    expect(defaultStrategyRegistry.listKinds()).toContain('composite');

    const compositePlugin = defaultStrategyRegistry.require('composite');
    const definition: CompositeStrategyDefinition = {
      kind: 'composite',
      voteMethod: 'weighted',
      weightedThreshold: 0.4,
      blocks: [
        {
          kind: 'ma_crossover',
          maType: 'ema',
          fastPeriod: 3,
          slowPeriod: 5,
          signalMode: 'trend',
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        {
          kind: 'news_sentiment',
          lookbackHours: 12,
          buyThreshold: 0.2,
          sellThreshold: -0.2,
          minConfidence: 0.5,
          minArticles: 1,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      ],
      weights: [0.5, 0.5],
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const context = { registry: defaultStrategyRegistry };

    expect(compositePlugin.getWarmupBars(definition, context)).toBe(4);
    expect(compositePlugin.getRequiredNewsLookbackHours?.(definition, context)).toBe(12);

    const candles = makeCandles([100, 100, 100, 100, 105, 110, 115, 120]);
    const newsItems: EngineNewsSentimentItem[] = [
      { publishedAtMs: BASE_TIME + 4 * HOUR_MS, score: 0.8, confidence: 0.9 },
    ];
    const evalContext = { registry: defaultStrategyRegistry, newsItems };
    const signals = compositePlugin.generateSignals(candles, definition, evalContext);
    const overlays = compositePlugin.getOverlays?.(candles, definition, evalContext) ?? [];
    const explanations = compositePlugin.explainSignals?.(candles, definition, evalContext) ?? [];

    expect(signals.at(-1)).toBe('BUY');
    expect(overlays.map((series) => series.label)).toEqual(['EMA(3)', 'EMA(5)']);
    expect(explanations.at(-1)).toMatchObject({
      signal: 'BUY',
      indicators: {
        block_1_ma_crossover: 'BUY',
        block_2_news_sentiment: 'BUY',
        weightedScore: 1,
        threshold: 0.4,
      },
    });
    expect(explanations.at(-1)?.reason).toContain('Composite (weighted)');
  });

  it('supports custom signal combiners via SignalCombinerRegistry and configurable weightedThreshold', () => {
    const combiners: SignalCombinerRegistry = createDefaultSignalCombinerRegistry().register({
      method: 'unanimous',
      combine(signals) {
        if (signals.length === 0) return 'HOLD';

        if (signals.every((signal) => signal === 'BUY')) return 'BUY';

        if (signals.every((signal) => signal === 'SELL')) return 'SELL';

        return 'HOLD';
      },
    });

    expect(combiners.listMethods()).toEqual(['majority', 'weighted', 'unanimous']);
    expect(combineSignalAtBar(['BUY', 'BUY'], 'unanimous', undefined, undefined, combiners)).toBe(
      'BUY',
    );
    expect(combineSignalAtBar(['BUY', 'HOLD'], 'unanimous', undefined, undefined, combiners)).toBe(
      'HOLD',
    );

    // Weighted score = 0.5 * 1 + 0.5 * 0 = 0.5: BUY at threshold 0.3, HOLD at threshold 0.6.
    expect(combineSignalAtBar(['BUY', 'HOLD'], 'weighted', [0.5, 0.5], 0.3)).toBe('BUY');
    expect(combineSignalAtBar(['BUY', 'HOLD'], 'weighted', [0.5, 0.5], 0.6)).toBe('HOLD');
  });

  it('validates custom plugin definitions via plugin.definitionSchema without editing runBacktest', () => {
    interface CustomThresholdDef {
      readonly kind: 'custom_price_gate';
      readonly threshold: number;
      readonly allowShort?: boolean;
      readonly stopLossPercent?: number | null;
      readonly takeProfitPercent?: number | null;
    }

    const customPlugin: StrategyPlugin<CustomThresholdDef> = {
      kind: 'custom_price_gate',
      definitionSchema: {
        safeParse(input: unknown) {
          const candidate = input as Partial<CustomThresholdDef>;

          if (typeof candidate.threshold !== 'number' || candidate.threshold <= 0) {
            return {
              success: false,
              error: { issues: [{ message: 'threshold must be positive.' }] },
            };
          }

          return {
            success: true,
            data: { kind: 'custom_price_gate', threshold: candidate.threshold },
          };
        },
      },
      getWarmupBars: () => 0,
      generateSignals: (candles, definition) =>
        candles.map((candle) => (candle.close >= definition.threshold ? 'BUY' : 'SELL')),
    };

    const registry = createDefaultStrategyRegistry().register(customPlugin);
    const candles = makeCandles([90, 110, 120, 80, 75]);

    let thrownError: unknown;

    try {
      runBacktest(
        {
          candles,
          strategy: { kind: 'custom_price_gate', threshold: -10 } as CustomThresholdDef,
          config: baseConfig,
        },
        { registry },
      );
    } catch (error) {
      thrownError = error;
    }

    expect(thrownError).toBeInstanceOf(BacktestEngineError);
    expect(thrownError).toMatchObject({
      code: 'INVALID_STRATEGY_RULES',
      message: 'The strategy rules are not valid: threshold must be positive.',
    });

    const output = runBacktest(
      {
        candles,
        strategy: { kind: 'custom_price_gate', threshold: 105 } as CustomThresholdDef,
        config: baseConfig,
      },
      { registry },
    );

    expect(output.trades.length).toBeGreaterThan(0);
  });

  it('computes EMA overlays (not SMA) for ma_crossover with maType ema and explains indicator values', () => {
    const closes = [100, 100, 100, 100, 100, 130, 140, 150];
    const candles = makeCandles(closes);
    const emaDef: MaCrossoverStrategyDefinition = {
      kind: 'ma_crossover',
      maType: 'ema',
      fastPeriod: 2,
      slowPeriod: 4,
      signalMode: 'crossover',
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    const overlays = maCrossoverStrategy.getOverlays?.(candles, emaDef) ?? [];

    // EMA(2) with k = 2/3 over [100,100,100,100,100,130,140,150] ends at 1300/9 (vs SMA(2) = 145).
    expect(overlays.map((series) => series.label)).toEqual(['EMA(2)', 'EMA(4)']);
    expect(overlays[0]?.points.at(-1)?.value).toBeCloseTo(1300 / 9, 8);

    const explanations = maCrossoverStrategy.explainSignals?.(candles, emaDef) ?? [];
    const firstSignalExplanation = explanations.find((item) => item !== null);

    expect(firstSignalExplanation).toMatchObject({
      signal: 'BUY',
    });
    expect(firstSignalExplanation?.reason).toContain('EMA(2) crossed above EMA(4)');
    expect(typeof firstSignalExplanation?.indicators?.fastMa).toBe('number');

    const rsiDef: RsiStrategyDefinition = {
      kind: 'rsi',
      period: 3,
      oversold: 30,
      overbought: 70,
      allowShort: false,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const rsiExplanations = rsiStrategy.explainSignals?.(candles, rsiDef) ?? [];
    const rsiHit = rsiExplanations.find((item) => item !== null);

    expect(rsiHit?.signal).toBe('SELL');
    expect(rsiHit?.reason).toContain('RSI(3)');
    expect(typeof rsiHit?.indicators?.rsi).toBe('number');
  });
});
