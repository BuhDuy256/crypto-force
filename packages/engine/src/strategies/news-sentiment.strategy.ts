import type { NewsSentimentStrategyDefinition } from '@crypto-force/shared';
import { calculateNewsSentiment } from '../indicators/news-sentiment';
import type { StrategyPlugin } from './types';

export const newsSentimentStrategy: StrategyPlugin<NewsSentimentStrategyDefinition> = {
  kind: 'news_sentiment',
  getWarmupBars() {
    return 0;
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
};
