/**
 * Tests sentiment windows, causal signals, replay, backtest context, Search Space enumeration,
 * and Search artifact candidate evaluation with newsItems.
 * Environment: pure Vitest with fixed candles and news; no doubles or services.
 * Run: pnpm --filter @crypto-force/engine exec vitest run test/news-sentiment.strategy.test.ts
 * Expected results: Project Brief Composability/Search criteria and docs/UCs/news.md (NW-02, NW-05, NW-06, NW-44).
 */
import {
  engineNewsSentimentItemSchema,
  executableStrategyDefinitionSchema,
  newsSentimentStrategySchema,
} from '@crypto-force/shared';
import type {
  EngineBacktestConfig,
  EngineCandle,
  EngineNewsSentimentItem,
  MaCrossoverStrategyDefinition,
  NewsSentimentStrategyDefinition,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  createDefaultStrategyRegistry,
  createSearchSpace,
  evaluateCompositeSignals,
  newsSentimentStrategy,
  runBacktest,
  searchCandidateName,
  searchCandidateRules,
} from '../src/index';
import { evaluateSearchCandidate } from '../src/artifact/entry';

const HOUR = 3_600_000;
const START = 1_700_000_000_000;
const risk = { allowShort: true, stopLossPercent: null, takeProfitPercent: null };
const definition: NewsSentimentStrategyDefinition = {
  kind: 'news_sentiment',
  lookbackHours: 24,
  buyThreshold: 0.25,
  sellThreshold: -0.25,
  minConfidence: 0.5,
  minArticles: 2,
  ...risk,
};
const config: EngineBacktestConfig = {
  pair: 'BTCUSDT',
  timeframe: '1h',
  capitalUsd: 1000,
  feePercent: 0,
  slippageBps: 0,
  warmupCount: 0,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

function candles(count: number): EngineCandle[] {
  return Array.from({ length: count }, (_, index) => ({
    openTime: START + index * HOUR,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 10,
  }));
}

function item(hour: number, score: number, confidence = 1): EngineNewsSentimentItem {
  return { publishedAtMs: START + hour * HOUR, score, confidence };
}

describe('News sentiment strategy', () => {
  it('returns all HOLD and zero trades when news is missing or empty', () => {
    const bars = candles(10);

    expect(newsSentimentStrategy.getWarmupBars(definition)).toBe(0);

    for (const newsItems of [undefined, []]) {
      expect(newsSentimentStrategy.generateSignals(bars, definition, { newsItems })).toEqual([
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
        'HOLD',
      ]);
      const output = runBacktest({ candles: bars, strategy: definition, config, newsItems });

      expect(output.trades).toEqual([]);
      expect(output.summary).toMatchObject({
        totalTrades: 0,
        hasTrades: false,
        netPnlUsd: 0,
        netReturnUsd: 0,
      });
      expect(output.equityCurve.every((point) => point.accountValueUsd === 1000)).toBe(true);
    }
    expect(newsSentimentStrategy.generateSignals(bars, definition)).toEqual([
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
    ]);
  });

  it('emits BUY SELL and HOLD from confidence weights and ignores stale or low confidence news', () => {
    const newsItems = [
      item(-25, -1),
      item(0, 0.5),
      item(0, 1, 0.3),
      item(1, 0, 0.5),
      item(2, -0.5),
      item(3, -1),
      item(3, -1),
      item(4, 1),
      item(4, 1),
    ];

    expect(newsSentimentStrategy.generateSignals(candles(6), definition, { newsItems })).toEqual([
      'HOLD',
      'BUY',
      'HOLD',
      'SELL',
      'HOLD',
      'HOLD',
    ]);
  });

  it('includes both time boundaries and threshold equality then expires articles', () => {
    const newsItems = [item(-24, 0.25), item(0, 0.25), item(1, -0.75), item(2, -0.75)];

    expect(newsSentimentStrategy.generateSignals(candles(3), definition, { newsItems })).toEqual([
      'BUY',
      'SELL',
      'SELL',
    ]);
    expect(
      newsSentimentStrategy.generateSignals(
        candles(3),
        { ...definition, lookbackHours: 1 },
        { newsItems: [item(0, 0.25), item(0, 0.25)] },
      ),
    ).toEqual(['BUY', 'BUY', 'HOLD']);
  });

  it('uses a simple mean when all eligible confidences are zero', () => {
    expect(
      newsSentimentStrategy.generateSignals(
        candles(3),
        { ...definition, lookbackHours: 1, minConfidence: 0 },
        { newsItems: [item(0, 0.5, 0), item(0, 0, 0), item(2, -0.5, 0), item(2, 0, 0)] },
      ),
    ).toEqual(['BUY', 'BUY', 'SELL']);
  });

  it('prevents look ahead bias across every candle prefix', () => {
    const bars = candles(20);
    const newsItems = [item(0, 0.5), item(0, 0.5), item(8, -1), item(12, -1)];
    const baseline = [
      'BUY',
      'BUY',
      'BUY',
      'BUY',
      'BUY',
      'BUY',
      'BUY',
      'BUY',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'SELL',
      'SELL',
      'SELL',
      'SELL',
      'SELL',
      'SELL',
      'SELL',
      'SELL',
    ];

    expect(newsSentimentStrategy.generateSignals(bars, definition, { newsItems })).toEqual(
      baseline,
    );

    for (const [k, bar] of bars.entries()) {
      for (const score of [1, -1]) {
        const future = [
          { publishedAtMs: bar.openTime + 1, score, confidence: 1 },
          { publishedAtMs: bar.openTime + HOUR, score, confidence: 1 },
        ];

        expect(
          newsSentimentStrategy
            .generateSignals(bars, definition, { newsItems: [...newsItems, ...future] })
            .slice(0, k + 1),
        ).toEqual(baseline.slice(0, k + 1));
      }
    }
  });

  it('replays identical signals and backtests for reversed input without mutating news', () => {
    const bars = candles(20);
    const newsItems = [
      item(0, 0.5),
      item(0, 0),
      item(2, -1),
      item(3, -1),
      item(3, 0.1),
      item(3, 0.2),
      item(3, 0.3),
    ];
    const tiedItems = [item(0, 1), item(0, -1), item(0, 1e-16)];

    for (const ordered of [tiedItems, [...tiedItems].reverse()]) {
      expect(
        newsSentimentStrategy.generateSignals(
          candles(1),
          { ...definition, buyThreshold: 3.5e-17 },
          { newsItems: ordered },
        ),
      ).toEqual(['BUY']);
    }
    const original = structuredClone(newsItems);
    const reversed = [...newsItems].reverse();
    const reversedOriginal = structuredClone(reversed);

    const baselineSignals = newsSentimentStrategy.generateSignals(bars, definition, { newsItems });

    expect(baselineSignals).toEqual([
      'BUY',
      'BUY',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
    ]);
    const reversedSignals = newsSentimentStrategy.generateSignals(bars, definition, {
      newsItems: reversed,
    });

    expect(
      new Set([baselineSignals, reversedSignals].map((signals) => JSON.stringify(signals))).size,
    ).toBe(1);
    const output = runBacktest({ candles: bars, strategy: definition, config, newsItems });

    expect(output.trades.length).toBeGreaterThan(0);
    const reversedOutput = runBacktest({
      candles: bars,
      strategy: definition,
      config,
      newsItems: reversed,
    });

    expect(new Set([output, reversedOutput].map((result) => JSON.stringify(result))).size).toBe(1);
    expect(newsItems).toEqual(original);
    expect(reversed).toEqual(reversedOriginal);
  });

  it('passes context through composite backtests and leaves MA output unchanged', () => {
    const bars = candles(10);
    const newsItems = [item(0, 0.5), item(0, 0.5), item(5, -1), item(5, -1), item(5, -1)];
    const ma: MaCrossoverStrategyDefinition = {
      kind: 'ma_crossover',
      maType: 'sma',
      fastPeriod: 1,
      slowPeriod: 2,
      signalMode: 'crossover',
      ...risk,
    };
    const composite = {
      kind: 'composite' as const,
      voteMethod: 'weighted' as const,
      weights: [0, 1],
      blocks: [ma, definition],
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    expect(
      evaluateCompositeSignals(bars, composite, createDefaultStrategyRegistry(), { newsItems })
        .signals,
    ).toEqual(['HOLD', 'HOLD', 'BUY', 'BUY', 'BUY', 'SELL', 'SELL', 'SELL', 'SELL', 'SELL']);
    const output = runBacktest({ candles: bars, strategy: composite, config, newsItems });

    expect(output.trades.map((trade) => trade.side)).toEqual(['LONG', 'SHORT']);
    expect(runBacktest({ candles: bars, strategy: composite, config }).trades).toEqual([]);
    const maOutput = runBacktest({ candles: bars, strategy: ma, config });

    expect(maOutput.trades).toEqual([]);
    expect(maOutput.summary.netPnlUsd).toBe(0);
    const maWithNews = runBacktest({ candles: bars, strategy: ma, config, newsItems });

    expect(new Set([maOutput, maWithNews].map((result) => JSON.stringify(result))).size).toBe(1);
  });

  it('applies schema defaults and accepts valid news items', () => {
    expect(newsSentimentStrategySchema.parse({ kind: 'news_sentiment', ...risk })).toEqual({
      kind: 'news_sentiment',
      lookbackHours: 24,
      buyThreshold: 0.2,
      sellThreshold: -0.2,
      minConfidence: 0.5,
      minArticles: 1,
      ...risk,
    });
    expect(
      engineNewsSentimentItemSchema.parse({ publishedAtMs: 0, score: -1, confidence: 0 }),
    ).toEqual({ publishedAtMs: 0, score: -1, confidence: 0 });
  });

  it('rejects invalid strategy parameters at the schema and backtest interfaces', () => {
    for (const invalid of [
      { buyThreshold: 0 },
      { buyThreshold: 1.01 },
      { sellThreshold: 0.1 },
      { sellThreshold: -1.01 },
      { lookbackHours: 0 },
      { lookbackHours: 169 },
      { lookbackHours: 1.5 },
      { minConfidence: -0.1 },
      { minConfidence: 1.1 },
      { minArticles: 0 },
      { minArticles: 101 },
      { minArticles: 1.5 },
      { extra: true },
    ]) {
      const strategy = { ...definition, ...invalid };

      expect(executableStrategyDefinitionSchema.safeParse(strategy).success).toBe(false);
      expect(() => runBacktest({ candles: candles(3), strategy, config })).toThrow();
    }
  });

  it('rejects invalid news item fields and unknown keys', () => {
    for (const invalid of [
      { publishedAtMs: -1 },
      { publishedAtMs: 0.1 },
      { score: -1.1 },
      { score: 1.1 },
      { confidence: -0.1 },
      { confidence: 1.1 },
      { extra: true },
    ]) {
      expect(engineNewsSentimentItemSchema.safeParse({ ...item(0, 0), ...invalid }).success).toBe(
        false,
      );
    }
  });

  it('enumerates MA + RSI + News Sentiment in Search Space and evaluates candidates with newsItems', () => {
    const space = createSearchSpace(
      {
        blocks: [
          {
            kind: 'ma_crossover',
            parameters: {
              fastPeriod: [1],
              slowPeriod: [2],
              maType: ['sma'],
              signalMode: ['crossover'],
            },
          },
          {
            kind: 'rsi',
            parameters: { period: [14], oversold: [30], overbought: [70] },
          },
          {
            kind: 'news_sentiment',
            parameters: {
              lookbackHours: [24],
              buyThreshold: [0.25],
              sellThreshold: [-0.25],
              minConfidence: [0.5],
              minArticles: [2],
            },
          },
        ],
        voteMethods: ['majority'],
        risk,
      },
      'random',
    );

    expect(space.size).toBe(7n);
    const definitions = Array.from({ length: Number(space.size) }, (_, index) =>
      space.at(BigInt(index)),
    );
    const tripleComposite = definitions.find(
      (candidate) => candidate.kind === 'composite' && candidate.blocks.length === 3,
    );

    expect(tripleComposite).toBeDefined();

    if (!tripleComposite) return;
    expect(searchCandidateName(tripleComposite)).toContain('News 24h 0.25/-0.25');
    expect(searchCandidateRules(tripleComposite).join(' ')).toContain('24h news sentiment');

    const bars = candles(10);
    const packed = new Float64Array(bars.length * 6);

    bars.forEach((bar, index) => {
      packed.set([bar.openTime, bar.open, bar.high, bar.low, bar.close, bar.volume], index * 6);
    });
    const newsItems = [item(0, 0.6), item(0, 0.7), item(5, -0.8), item(5, -0.9)];
    const withNews = evaluateSearchCandidate({
      definition,
      config,
      candles: packed,
      newsItems,
    });
    const withoutNews = evaluateSearchCandidate({
      definition,
      config,
      candles: packed,
    });
    const compositeWithNews = evaluateSearchCandidate({
      definition: tripleComposite,
      config,
      candles: packed,
      newsItems,
    });

    expect(withNews.kind).toBe('success');
    expect(withoutNews.kind).toBe('success');
    expect(compositeWithNews.kind).toBe('success');

    if (withNews.kind === 'success' && withoutNews.kind === 'success') {
      expect(withNews.metrics.totalTrades).toBeGreaterThan(0);
      expect(withoutNews.metrics.totalTrades).toBe(0);
    }
  });
});
