import { z } from 'zod';
import {
  executableStrategyDefinitionSchema,
  newsSentimentStrategySchema,
  singleStrategyDefinitionSchema,
} from './engine.schema';

const [maSchema, rsiSchema, bollingerSchema, supportResistanceSchema] =
  singleStrategyDefinitionSchema.options;

function numericGrid(scalar: z.ZodNumber) {
  return z
    .array(scalar)
    .transform((values) => [...new Set(values)].sort((left, right) => left - right))
    .pipe(z.array(scalar).min(1).max(20));
}

function enumGrid<T extends string>(scalar: z.ZodType<T, T>, order: readonly T[]) {
  return z
    .array(scalar)
    .transform((values) => order.filter((value) => values.includes(value)))
    .pipe(z.array(scalar).min(1).max(20));
}

const maGridSchema = z.strictObject({
  kind: z.literal('ma_crossover'),
  parameters: z
    .strictObject({
      fastPeriod: numericGrid(maSchema.shape.fastPeriod),
      slowPeriod: numericGrid(maSchema.shape.slowPeriod),
      maType: enumGrid(maSchema.shape.maType, ['sma', 'ema']),
      signalMode: enumGrid(maSchema.shape.signalMode.unwrap(), ['trend', 'crossover']),
    })
    .refine(
      (parameters) =>
        parameters.fastPeriod.some((fast) => parameters.slowPeriod.some((slow) => fast < slow)),
      {
        message: 'Select at least one MA pair with fastPeriod below slowPeriod.',
        path: ['fastPeriod'],
      },
    ),
});

const rsiGridSchema = z.strictObject({
  kind: z.literal('rsi'),
  parameters: z
    .strictObject({
      period: numericGrid(rsiSchema.shape.period),
      oversold: numericGrid(rsiSchema.shape.oversold),
      overbought: numericGrid(rsiSchema.shape.overbought),
    })
    .refine(
      (parameters) =>
        parameters.oversold.some((oversold) =>
          parameters.overbought.some((overbought) => oversold < overbought),
        ),
      {
        message: 'Select at least one RSI pair with oversold below overbought.',
        path: ['oversold'],
      },
    ),
});

const bollingerGridSchema = z.strictObject({
  kind: z.literal('bollinger_bands'),
  parameters: z.strictObject({
    period: numericGrid(bollingerSchema.shape.period),
    stdDevMultiplier: numericGrid(bollingerSchema.shape.stdDevMultiplier),
    mode: enumGrid(bollingerSchema.shape.mode.unwrap(), ['reversion', 'breakout']),
  }),
});

const supportResistanceGridSchema = z.strictObject({
  kind: z.literal('support_resistance'),
  parameters: z.strictObject({
    lookback: numericGrid(supportResistanceSchema.shape.lookback),
    tolerancePercent: numericGrid(supportResistanceSchema.shape.tolerancePercent),
    mode: enumGrid(supportResistanceSchema.shape.mode.unwrap(), ['reversion', 'breakout']),
  }),
});

const newsSentimentGridSchema = z.strictObject({
  kind: z.literal('news_sentiment'),
  parameters: z.strictObject({
    lookbackHours: numericGrid(newsSentimentStrategySchema.shape.lookbackHours.unwrap()),
    buyThreshold: numericGrid(newsSentimentStrategySchema.shape.buyThreshold.unwrap()),
    sellThreshold: numericGrid(newsSentimentStrategySchema.shape.sellThreshold.unwrap()),
    minConfidence: numericGrid(newsSentimentStrategySchema.shape.minConfidence.unwrap()),
    minArticles: numericGrid(newsSentimentStrategySchema.shape.minArticles.unwrap()),
  }),
});

export const searchMethodSchema = z.enum(['random', 'domain_guided']);
export const searchSeedSchema = z.number().int().min(0).max(4_294_967_295);

export const searchSpaceSchema = z.strictObject({
  blocks: z
    .array(
      z.discriminatedUnion('kind', [
        maGridSchema,
        rsiGridSchema,
        bollingerGridSchema,
        supportResistanceGridSchema,
        newsSentimentGridSchema,
      ]),
    )
    .min(1)
    .max(5)
    .refine((blocks) => new Set(blocks.map((block) => block.kind)).size === blocks.length, {
      message: 'Select each block kind once.',
    }),
  voteMethods: enumGrid(z.enum(['majority', 'weighted']), ['majority', 'weighted']),
  risk: z.strictObject({
    allowShort: maSchema.shape.allowShort,
    stopLossPercent: maSchema.shape.stopLossPercent,
    takeProfitPercent: maSchema.shape.takeProfitPercent,
  }),
});

const searchStopConditionsSchema = z
  .strictObject({
    candidates: z.number().int().min(10).max(10_000).nullable(),
    timeMinutes: z.number().int().min(1).max(1440).nullable(),
    stagnantRounds: z.number().int().min(1).max(500).nullable(),
  })
  .refine((conditions) => Object.values(conditions).some((value) => value !== null), {
    message: 'Enable at least one stop condition.',
  });

export const searchConfigurationSchema = z
  .strictObject({
    method: searchMethodSchema,
    seed: searchSeedSchema,
    space: searchSpaceSchema,
    stopConditions: searchStopConditionsSchema,
    topK: z.number().int().min(1).max(100),
  })
  .refine(
    (configuration) => {
      if (configuration.method !== 'domain_guided') return true;
      const kinds = new Set(configuration.space.blocks.map((block) => block.kind));

      return (
        kinds.has('ma_crossover') &&
        kinds.has('rsi') &&
        (kinds.has('bollinger_bands') || kinds.has('support_resistance'))
      );
    },
    {
      message:
        'Select MA, RSI, and at least one Bollinger or support/resistance block for domain-guided Search.',
      path: ['space', 'blocks'],
    },
  );

export const searchCandidateSchema = z.strictObject({
  sequence: z.number().int().positive(),
  identity: z.string().min(1),
  definition: executableStrategyDefinitionSchema,
});

export type SearchMethod = z.infer<typeof searchMethodSchema>;
export type SearchSpaceInput = z.infer<typeof searchSpaceSchema>;
export type SearchConfiguration = z.infer<typeof searchConfigurationSchema>;
export type SearchCandidate = z.infer<typeof searchCandidateSchema>;

export function createDefaultNewsSentimentSearchBlock(): Extract<
  SearchSpaceInput['blocks'][number],
  { kind: 'news_sentiment' }
> {
  return newsSentimentGridSchema.parse({
    kind: 'news_sentiment',
    parameters: {
      lookbackHours: [6, 24],
      buyThreshold: [0.2, 0.5],
      sellThreshold: [-0.5, -0.2],
      minConfidence: [0.5],
      minArticles: [1],
    },
  });
}

export function createDefaultSearchConfiguration(seed: number): SearchConfiguration {
  return searchConfigurationSchema.parse({
    method: 'random',
    seed,
    space: {
      blocks: [
        {
          kind: 'ma_crossover',
          parameters: {
            fastPeriod: [10, 20, 50],
            slowPeriod: [20, 50, 200],
            maType: ['sma', 'ema'],
            signalMode: ['trend', 'crossover'],
          },
        },
        {
          kind: 'rsi',
          parameters: { period: [14, 21], oversold: [20, 25, 30], overbought: [70, 75, 80] },
        },
        {
          kind: 'bollinger_bands',
          parameters: {
            period: [20, 30],
            stdDevMultiplier: [1.5, 2, 2.5],
            mode: ['reversion', 'breakout'],
          },
        },
        {
          kind: 'support_resistance',
          parameters: {
            lookback: [20, 50, 100],
            tolerancePercent: [0.25, 0.5, 1],
            mode: ['reversion', 'breakout'],
          },
        },
      ],
      voteMethods: ['majority', 'weighted'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    },
    stopConditions: { candidates: 500, timeMinutes: 60, stagnantRounds: 50 },
    topK: 10,
  });
}
