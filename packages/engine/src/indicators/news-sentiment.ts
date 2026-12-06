import type { EngineCandle, EngineNewsSentimentItem } from '@crypto-force/shared';

export function calculateNewsSentiment(
  candles: readonly EngineCandle[],
  newsItems: readonly EngineNewsSentimentItem[],
  options: { lookbackHours: number; minConfidence: number; minArticles: number },
): (number | null)[] {
  const items = newsItems
    .filter((item) => item.confidence >= options.minConfidence)
    .sort(
      (a, b) =>
        a.publishedAtMs - b.publishedAtMs || a.score - b.score || a.confidence - b.confidence,
    );
  const scores: (number | null)[] = [];
  let windowStart = 0;
  let windowEnd = 0;

  for (const candle of candles) {
    const startTime = candle.openTime - options.lookbackHours * 3_600_000;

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

    if (count < options.minArticles) {
      scores.push(null);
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

    scores.push(score);
  }

  return scores;
}
