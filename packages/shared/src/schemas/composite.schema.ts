import { z } from 'zod';
import { compositeStrategyDefinitionSchema } from './engine.schema';
import type { CompositeStrategyDefinition, SingleStrategyDefinition } from './engine.schema';

const compositeBlockSchema = z.enum([
  'MA',
  'RSI',
  'Bollinger Bands',
  'Support / Resistance',
  'News Sentiment',
]);

type CompositeBlock = z.infer<typeof compositeBlockSchema>;

const compositeVoteMethodSchema = z.enum(['majority', 'weighted']);

/** Explicit parameters of each Composite Builder block. The Builder sends block names only. */
const compositeBlockDefaults: Record<CompositeBlock, SingleStrategyDefinition> = {
  MA: {
    kind: 'ma_crossover',
    maType: 'sma',
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'trend',
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  RSI: {
    kind: 'rsi',
    period: 14,
    oversold: 30,
    overbought: 70,
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  'Bollinger Bands': {
    kind: 'bollinger_bands',
    period: 20,
    stdDevMultiplier: 2,
    mode: 'reversion',
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  'Support / Resistance': {
    kind: 'support_resistance',
    lookback: 20,
    tolerancePercent: 0.5,
    mode: 'reversion',
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  'News Sentiment': {
    kind: 'news_sentiment',
    lookbackHours: 24,
    buyThreshold: 0.2,
    sellThreshold: -0.2,
    minConfidence: 0.5,
    minArticles: 1,
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
};

export const compositeInputSchema = z
  .strictObject({
    blocks: z.array(compositeBlockSchema).min(2).max(5),
    voteMethod: compositeVoteMethodSchema,
    weights: z.array(z.number().min(0).max(1)).min(2).max(5),
    expectedRevision: z.number().int().positive().optional(),
  })
  .superRefine((input, context) => {
    if (new Set(input.blocks).size !== input.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['blocks'],
        message: 'Choose each building block once.',
      });
    }

    if (input.weights.length !== input.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Give each building block one weight.',
      });
    }
    const total = input.weights.reduce((sum, weight) => sum + weight, 0);

    if (input.voteMethod === 'weighted' && total <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Weighted vote needs a weight above zero.',
      });
    }
  });

export type CompositeInput = z.infer<typeof compositeInputSchema>;

export function toCompositeStrategyDefinition(input: CompositeInput): CompositeStrategyDefinition {
  return compositeStrategyDefinitionSchema.parse({
    kind: 'composite',
    voteMethod: input.voteMethod,
    blocks: input.blocks.map((block) => compositeBlockDefaults[block]),
    weights: input.weights,
    stopLossPercent: null,
    takeProfitPercent: null,
  });
}
