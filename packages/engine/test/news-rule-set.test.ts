// Tests sentiment gates and exits with price rules through the public engine interface.
// Runs offline with fixed candles and news timestamps. No external service is used.
// Run: pnpm --filter @crypto-force/engine exec vitest run test/news-rule-set.test.ts
// Expected behavior: the News sample requires positive sentiment AND price above MA.
// Negative sentiment closes LONG positions. Future news must not change earlier signals.
import { describe, expect, it } from 'vitest';
import { executableStrategyDefinitionSchema, type EngineCandle } from '@crypto-force/shared';
import { ruleSetStrategy } from '../src/index';

describe('News conditions in rule sets', () => {
  it('requires positive sentiment and price above MA, and exits on negative sentiment', () => {
    const definition = executableStrategyDefinitionSchema.parse({
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          {
            kind: 'news_sentiment',
            lookbackHours: 24,
            operator: 'gt',
            threshold: 0,
            minConfidence: 0.5,
            minArticles: 1,
          },
          { kind: 'price_ma', maType: 'sma', period: 2, operator: 'above' },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'and',
        conditions: [
          {
            kind: 'news_sentiment',
            lookbackHours: 24,
            operator: 'lt',
            threshold: 0,
            minConfidence: 0.5,
            minArticles: 1,
          },
        ],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: null,
    });

    if (definition.kind !== 'rule_set') throw new Error('Expected a rule set.');
    const candles: EngineCandle[] = [100, 110, 90, 120, 130].map((close, i) => ({
      openTime: i * 25 * 3_600_000,
      open: close,
      close,
      high: close + 1,
      low: close - 1,
      volume: 1,
    }));
    const context = {
      newsItems: [
        { publishedAtMs: 25 * 3_600_000, score: 0.9, confidence: 0.9 },
        { publishedAtMs: 50 * 3_600_000, score: 0.9, confidence: 0.9 },
        { publishedAtMs: 75 * 3_600_000, score: -0.9, confidence: 0.9 },
        { publishedAtMs: 100 * 3_600_000, score: 0.9, confidence: 0.1 },
      ],
    };

    expect(ruleSetStrategy.generateSignals(candles, definition, context)).toEqual([
      'HOLD',
      'BUY',
      'HOLD',
      'HOLD',
      'HOLD',
    ]);
    expect(ruleSetStrategy.generateExitSignals?.(candles, definition, context)).toEqual([
      'NONE',
      'NONE',
      'NONE',
      'EXIT_LONG',
      'NONE',
    ]);
    expect(ruleSetStrategy.generateSignals(candles, definition)).toEqual([
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
      'HOLD',
    ]);
    expect(ruleSetStrategy.generateSignals(candles.slice(0, 3), definition, context)).toEqual([
      'HOLD',
      'BUY',
      'HOLD',
    ]);
  });
});
