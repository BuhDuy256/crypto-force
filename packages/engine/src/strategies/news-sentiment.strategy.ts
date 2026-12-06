import type { EngineSignal, NewsSentimentStrategyDefinition } from '@crypto-force/shared';
import type { StrategyPlugin } from './types';

export const newsSentimentStrategy: StrategyPlugin<NewsSentimentStrategyDefinition> = {
  kind: 'news_sentiment',

  getWarmupBars() {
    return 0;
  },

  generateSignals(candles, definition, context) {
    const items = (context?.newsItems ?? [])
      .filter((item) => item.confidence >= definition.minConfidence)
      .sort(
        (a, b) =>
          a.publishedAtMs - b.publishedAtMs || a.score - b.score || a.confidence - b.confidence,
      );
    const signals: EngineSignal[] = [];
    let windowStart = 0;
    let windowEnd = 0;

    for (const candle of candles) {
      const startTime = candle.openTime - definition.lookbackHours * 3_600_000;

      while (windowEnd < items.length) {
        const item = items[windowEnd];

        if (!item || item.publishedAtMs > candle.openTime) break;
        windowEnd += 1;
      }

      while (windowStart < windowEnd) {
        const item = items[windowStart];

        if (!item || item.publishedAtMs >= startTime) break;
        windowStart += 1;
      }
      const count = windowEnd - windowStart;

      if (count < definition.minArticles) {
        signals.push('HOLD');
        continue;
      }
      let weightedScore = 0;
      let confidence = 0;
      let simpleScore = 0;

      for (let index = windowStart; index < windowEnd; index += 1) {
        const item = items[index];

        if (!item) continue;
        weightedScore += item.score * item.confidence;
        confidence += item.confidence;
        simpleScore += item.score;
      }
      const score = confidence === 0 ? simpleScore / count : weightedScore / confidence;

      signals.push(
        score >= definition.buyThreshold
          ? 'BUY'
          : score <= definition.sellThreshold
            ? 'SELL'
            : 'HOLD',
      );
    }

    return signals;
  },
};
