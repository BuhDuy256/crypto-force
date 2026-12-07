import { z } from 'zod';
import { marketPairSchema, marketTimeframeSchema } from './market-data.schema';

export const engineCandleSchema = z
  .strictObject({
    openTime: z.number().int().nonnegative(),
    open: z.number().positive(),
    high: z.number().positive(),
    low: z.number().positive(),
    close: z.number().positive(),
    volume: z.number().nonnegative(),
    isClosed: z.boolean().optional(),
  })
  .refine(
    (candle) =>
      candle.high >= Math.max(candle.open, candle.close, candle.low) &&
      candle.low <= Math.min(candle.open, candle.close),
    { message: 'Candle OHLC prices are inconsistent.' },
  );

const riskParamsShape = {
  allowShort: z.boolean(),
  stopLossPercent: z.number().gt(0).lt(100).nullable(),
  takeProfitPercent: z.number().gt(0).nullable(),
};

export const maCrossoverStrategySchema = z
  .strictObject({
    kind: z.literal('ma_crossover'),
    maType: z.enum(['sma', 'ema']),
    fastPeriod: z.number().int().min(1).max(500),
    slowPeriod: z.number().int().min(2).max(1000),
    signalMode: z.enum(['crossover', 'trend']).default('crossover'),
    ...riskParamsShape,
  })
  .refine((value) => value.fastPeriod < value.slowPeriod, {
    path: ['fastPeriod'],
    message: 'fastPeriod must be smaller than slowPeriod.',
  });

export const rsiStrategySchema = z
  .strictObject({
    kind: z.literal('rsi'),
    period: z.number().int().min(2).max(500),
    oversold: z.number().gt(0).lt(100),
    overbought: z.number().gt(0).lt(100),
    ...riskParamsShape,
  })
  .refine((value) => value.oversold < value.overbought, {
    path: ['oversold'],
    message: 'oversold must be smaller than overbought.',
  });

export const bollingerBandsStrategySchema = z.strictObject({
  kind: z.literal('bollinger_bands'),
  period: z.number().int().min(2).max(500),
  stdDevMultiplier: z.number().gt(0).max(10),
  mode: z.enum(['reversion', 'breakout']).default('reversion'),
  ...riskParamsShape,
});

export const supportResistanceStrategySchema = z.strictObject({
  kind: z.literal('support_resistance'),
  lookback: z.number().int().min(2).max(500),
  tolerancePercent: z.number().min(0).max(10),
  mode: z.enum(['reversion', 'breakout']).default('reversion'),
  ...riskParamsShape,
});

export const macdStrategySchema = z
  .strictObject({
    kind: z.literal('macd'),
    fastPeriod: z.number().int().min(1).max(500),
    slowPeriod: z.number().int().min(2).max(1000),
    signalPeriod: z.number().int().min(1).max(200),
    signalMode: z.enum(['crossover', 'histogram']).default('crossover'),
    ...riskParamsShape,
  })
  .refine((value) => value.fastPeriod < value.slowPeriod, {
    path: ['fastPeriod'],
    message: 'fastPeriod must be smaller than slowPeriod.',
  });

export const engineNewsSentimentItemSchema = z.strictObject({
  publishedAtMs: z.number().int().nonnegative(),
  score: z.number().min(-1).max(1),
  confidence: z.number().min(0).max(1),
});

export const newsSentimentStrategySchema = z.strictObject({
  kind: z.literal('news_sentiment'),
  lookbackHours: z.number().int().min(1).max(168).default(24),
  buyThreshold: z.number().gt(0).max(1).default(0.2),
  sellThreshold: z.number().min(-1).lt(0).default(-0.2),
  minConfidence: z.number().min(0).max(1).default(0.5),
  minArticles: z.number().int().min(1).max(100).default(1),
  ...riskParamsShape,
});

export const singleStrategyDefinitionSchema = z.discriminatedUnion('kind', [
  maCrossoverStrategySchema,
  rsiStrategySchema,
  bollingerBandsStrategySchema,
  supportResistanceStrategySchema,
  macdStrategySchema,
  newsSentimentStrategySchema,
]);

export const compositeStrategyDefinitionSchema = z
  .strictObject({
    kind: z.literal('composite'),
    voteMethod: z.enum(['majority', 'weighted']),
    blocks: z.array(singleStrategyDefinitionSchema).min(2),
    weights: z.array(z.number().min(0)).min(2),
    weightedThreshold: z.number().gt(0).lte(1).optional(),
    stopLossPercent: z.number().gt(0).lt(100).nullable(),
    takeProfitPercent: z.number().gt(0).nullable(),
  })
  .superRefine((input, context) => {
    if (input.weights.length !== input.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Give each building block one weight.',
      });
    }
    const totalWeight = input.weights.reduce((sum, weight) => sum + weight, 0);

    if (input.voteMethod === 'weighted' && totalWeight <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Weighted vote needs a weight above zero.',
      });
    }
  });

export const engineExitSignalSchema = z.enum(['EXIT_LONG', 'EXIT_SHORT', 'EXIT_BOTH', 'NONE']);

const maCompareConditionSchema = z
  .strictObject({
    kind: z.literal('ma_compare'),
    maType: z.enum(['sma', 'ema']),
    fastPeriod: z.number().int().min(1).max(500),
    slowPeriod: z.number().int().min(2).max(1000),
    operator: z.enum(['above', 'below', 'cross_above', 'cross_below']),
  })
  .refine((value) => value.fastPeriod < value.slowPeriod, {
    path: ['fastPeriod'],
    message: 'fastPeriod must be smaller than slowPeriod.',
  });

const priceMaConditionSchema = z.strictObject({
  kind: z.literal('price_ma'),
  maType: z.enum(['sma', 'ema']),
  period: z.number().int().min(1).max(500),
  operator: z.enum(['above', 'below', 'cross_above', 'cross_below']),
});

const rsiThresholdConditionSchema = z.strictObject({
  kind: z.literal('rsi_threshold'),
  period: z.number().int().min(2).max(500),
  operator: z.enum(['lt', 'lte', 'gt', 'gte', 'cross_above', 'cross_below']),
  threshold: z.number().gt(0).lt(100),
});

const bollingerBandConditionSchema = z.strictObject({
  kind: z.literal('bollinger_band'),
  period: z.number().int().min(2).max(500),
  stdDevMultiplier: z.number().gt(0).max(10),
  band: z.enum(['lower', 'middle', 'upper']),
  operator: z.enum(['below_or_equal', 'above_or_equal', 'cross_below', 'cross_above']),
});

const supportResistanceConditionSchema = z.strictObject({
  kind: z.literal('support_resistance'),
  lookback: z.number().int().min(2).max(500),
  tolerancePercent: z.number().min(0).max(10),
  condition: z.enum([
    'near_support',
    'break_below_support',
    'near_resistance',
    'break_above_resistance',
  ]),
});

const newsSentimentConditionSchema = z.strictObject({
  kind: z.literal('news_sentiment'),
  lookbackHours: z.number().int().min(1).max(168),
  operator: z.enum(['gt', 'lt']),
  threshold: z.number().min(-1).max(1),
  minConfidence: z.number().min(0).max(1),
  minArticles: z.number().int().min(1).max(100),
});

export const ruleConditionLeafSchema = z.discriminatedUnion('kind', [
  maCompareConditionSchema,
  priceMaConditionSchema,
  rsiThresholdConditionSchema,
  bollingerBandConditionSchema,
  supportResistanceConditionSchema,
  newsSentimentConditionSchema,
]);

const ruleInnerGroupSchema = z.strictObject({
  op: z.enum(['and', 'or']),
  conditions: z.array(ruleConditionLeafSchema).min(1).max(6),
});

/** Max depth 2: outer group accepts leaves or one level of leaf-only inner groups (ADR-015). */
export const ruleGroupSchema = z.strictObject({
  op: z.enum(['and', 'or']),
  conditions: z
    .array(z.union([ruleConditionLeafSchema, ruleInnerGroupSchema]))
    .min(1)
    .max(6),
});

export const ruleSetStrategySchema = z
  .strictObject({
    kind: z.literal('rule_set'),
    entryLong: ruleGroupSchema.nullable(),
    entryShort: ruleGroupSchema.nullable(),
    exitLong: ruleGroupSchema.nullable(),
    exitShort: ruleGroupSchema.nullable(),
    ...riskParamsShape,
  })
  .superRefine((input, context) => {
    const hasLongEntry = input.entryLong !== null;
    const hasShortEntry = input.allowShort && input.entryShort !== null;

    if (!hasLongEntry && !hasShortEntry) {
      context.addIssue({
        code: 'custom',
        path: ['entryLong'],
        message: 'Add at least one entry rule.',
      });
    }

    if (
      hasLongEntry &&
      input.exitLong === null &&
      input.entryShort === null &&
      input.stopLossPercent === null &&
      input.takeProfitPercent === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['exitLong'],
        message:
          'Add an exit rule, an opposite entry rule, a stop loss, or a take profit for LONG trades.',
      });
    }

    if (
      hasShortEntry &&
      input.exitShort === null &&
      input.entryLong === null &&
      input.stopLossPercent === null &&
      input.takeProfitPercent === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['exitShort'],
        message:
          'Add an exit rule, an opposite entry rule, a stop loss, or a take profit for SHORT trades.',
      });
    }
  });

export const executableStrategyDefinitionSchema = z.discriminatedUnion('kind', [
  maCrossoverStrategySchema,
  rsiStrategySchema,
  bollingerBandsStrategySchema,
  supportResistanceStrategySchema,
  macdStrategySchema,
  newsSentimentStrategySchema,
  compositeStrategyDefinitionSchema,
  ruleSetStrategySchema,
]);

export const engineBacktestConfigSchema = z.strictObject({
  pair: marketPairSchema,
  timeframe: marketTimeframeSchema,
  capitalUsd: z.number().min(1),
  feePercent: z.number().min(0).max(1),
  slippageBps: z.number().int().min(0).max(100),
  warmupCount: z.number().int().nonnegative(),
  maxCandles: z.number().int().positive().max(500_000).default(500_000),
  maxMissingRatio: z.number().min(0).max(1).default(0.05),
});

const engineTradeCloseReasonSchema = z.enum([
  'SIGNAL',
  'STOP_LOSS',
  'TAKE_PROFIT',
  'OPEN_GAP_STOP_LOSS',
  'OPEN_GAP_TAKE_PROFIT',
  'END_OF_PERIOD',
]);

const engineTradeSchema = z.strictObject({
  index: z.number().int().positive(),
  side: z.enum(['LONG', 'SHORT']),
  openedTimeMs: z.number().int().nonnegative(),
  closedTimeMs: z.number().int().nonnegative(),
  rawEntryPrice: z.number().positive(),
  entryPrice: z.number().positive(),
  rawExitPrice: z.number().positive(),
  exitPrice: z.number().positive(),
  quantity: z.number().positive(),
  stopLoss: z.number().positive().nullable(),
  takeProfit: z.number().positive().nullable(),
  grossPnlUsd: z.number(),
  feeUsd: z.number().nonnegative(),
  slippageUsd: z.number().nonnegative(),
  netPnlUsd: z.number(),
  pnlPercent: z.number(),
  closeReason: engineTradeCloseReasonSchema,
});

const engineEquityPointSchema = z.strictObject({
  timeMs: z.number().int().nonnegative(),
  accountValueUsd: z.number().nonnegative(),
  buyAndHoldUsd: z.number().nonnegative(),
  drawdownUsd: z.number().nonpositive(),
  drawdownPercent: z.number().nonpositive(),
});

const engineEvaluationSummarySchema = z.strictObject({
  netReturnUsd: z.number(),
  netReturnPercent: z.number(),
  maxDrawdownUsd: z.number().nonpositive(),
  maxDrawdownPercent: z.number().nonpositive(),
  totalTrades: z.number().int().nonnegative(),
  winningTrades: z.number().int().nonnegative(),
  winRatePercent: z.number().nonnegative(),
  hasTrades: z.boolean(),
  avgNetPerTradeUsd: z.number(),
  avgCostPerTradeUsd: z.number().nonnegative(),
  buyAndHoldPercent: z.number(),
  vsBuyAndHoldPts: z.number(),
  grossPnlUsd: z.number(),
  totalFeeUsd: z.number().nonnegative(),
  totalSlippageUsd: z.number().nonnegative(),
  netPnlUsd: z.number(),
  costShareOfGrossPercent: z.number().nonnegative(),
  profitFactor: z.number().nullable(),
  sharpeRatio: z.number().nullable(),
  score: z.number().min(0).max(100),
});

export const engineBacktestOutputSchema = z.strictObject({
  engineVersion: z.string().min(1),
  candleCount: z.number().int().nonnegative(),
  warmupCount: z.number().int().nonnegative(),
  missingCandleCount: z.number().int().nonnegative(),
  tradingStartTimeMs: z.number().int().nonnegative(),
  firstCandleTimeMs: z.number().int().nonnegative(),
  lastCandleTimeMs: z.number().int().nonnegative(),
  bankrupt: z.boolean(),
  assumptions: z.array(z.string().min(1)),
  trades: z.array(engineTradeSchema),
  equityCurve: z.array(engineEquityPointSchema),
  summary: engineEvaluationSummarySchema,
});

export type EngineSignal = 'BUY' | 'SELL' | 'HOLD';
export type EngineExitSignal = z.infer<typeof engineExitSignalSchema>;
export type EngineCandle = z.infer<typeof engineCandleSchema>;
export type RuleConditionLeaf = z.infer<typeof ruleConditionLeafSchema>;
export type RuleGroup = z.infer<typeof ruleGroupSchema>;
export type RuleSetStrategyDefinition = z.infer<typeof ruleSetStrategySchema>;
export type MaCrossoverStrategyDefinition = z.infer<typeof maCrossoverStrategySchema>;
export type RsiStrategyDefinition = z.infer<typeof rsiStrategySchema>;
export type BollingerBandsStrategyDefinition = z.infer<typeof bollingerBandsStrategySchema>;
export type SupportResistanceStrategyDefinition = z.infer<typeof supportResistanceStrategySchema>;
export type MacdStrategyDefinition = z.infer<typeof macdStrategySchema>;
export type SingleStrategyDefinition = z.infer<typeof singleStrategyDefinitionSchema>;
export type CompositeStrategyDefinition = z.infer<typeof compositeStrategyDefinitionSchema>;
export type ExecutableStrategyDefinition = z.infer<typeof executableStrategyDefinitionSchema>;
export type EngineBacktestConfig = z.infer<typeof engineBacktestConfigSchema>;
export type EngineTradeCloseReason = z.infer<typeof engineTradeCloseReasonSchema>;
export type EngineTrade = z.infer<typeof engineTradeSchema>;
export type EngineEquityPoint = z.infer<typeof engineEquityPointSchema>;
export type EngineEvaluationSummary = z.infer<typeof engineEvaluationSummarySchema>;
export type EngineBacktestOutput = z.infer<typeof engineBacktestOutputSchema>;

export type EngineNewsSentimentItem = z.infer<typeof engineNewsSentimentItemSchema>;
export type NewsSentimentStrategyDefinition = z.infer<typeof newsSentimentStrategySchema>;
