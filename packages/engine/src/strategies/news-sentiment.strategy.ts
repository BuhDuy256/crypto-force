import {
  newsSentimentStrategySchema,
  type NewsSentimentStrategyDefinition,
} from '@crypto-force/shared';
import { calculateNewsSentiment } from '../indicators/news-sentiment';
import type { StrategyPlugin, StrategySignalExplanation } from './types';

export const newsSentimentStrategy: StrategyPlugin<NewsSentimentStrategyDefinition> = {
  kind: 'news_sentiment',
  definitionSchema: newsSentimentStrategySchema,
  searchParameterOrder: [
    'lookbackHours',
    'buyThreshold',
    'sellThreshold',
    'minConfidence',
    'minArticles',
  ],

  getWarmupBars() {
    return 0;
  },

  getRequiredNewsLookbackHours(definition) {
    return definition.lookbackHours;
  },

  generateSignals(candles, definition, context) {
    return calculateNewsSentiment(candles, context?.newsItems ?? [], definition).map((score) =>
      score === null
        ? 'HOLD'
        : score >= definition.buyThreshold
          ? 'BUY'
          : score <= definition.sellThreshold
            ? 'SELL'
            : 'HOLD',
    );
  },

  explainSignals(candles, definition, context) {
    const scores = calculateNewsSentiment(candles, context?.newsItems ?? [], definition);

    return scores.map((score): StrategySignalExplanation | null => {
      if (score === null) return null;

      if (score >= definition.buyThreshold) {
        return {
          signal: 'BUY',
          reason: `News sentiment ${score.toFixed(3)} >= buy threshold ${definition.buyThreshold}`,
          indicators: {
            sentimentScore: score,
            buyThreshold: definition.buyThreshold,
            sellThreshold: definition.sellThreshold,
          },
        };
      }

      if (score <= definition.sellThreshold) {
        return {
          signal: 'SELL',
          reason: `News sentiment ${score.toFixed(3)} <= sell threshold ${definition.sellThreshold}`,
          indicators: {
            sentimentScore: score,
            buyThreshold: definition.buyThreshold,
            sellThreshold: definition.sellThreshold,
          },
        };
      }

      return null;
    });
  },
};
