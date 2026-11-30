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

const maCrossoverStrategySchema = z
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

const rsiStrategySchema = z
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

const bollingerBandsStrategySchema = z.strictObject({
  kind: z.literal('bollinger_bands'),
  period: z.number().int().min(2).max(500),
  stdDevMultiplier: z.number().gt(0).max(10),
  mode: z.enum(['reversion', 'breakout']).default('reversion'),
  ...riskParamsShape,
});

const supportResistanceStrategySchema = z.strictObject({
  kind: z.literal('support_resistance'),
  lookback: z.number().int().min(2).max(500),
  tolerancePercent: z.number().min(0).max(10),
  mode: z.enum(['reversion', 'breakout']).default('reversion'),
  ...riskParamsShape,
});

export const singleStrategyDefinitionSchema = z.discriminatedUnion('kind', [
  maCrossoverStrategySchema,
  rsiStrategySchema,
  bollingerBandsStrategySchema,
  supportResistanceStrategySchema,
]);

export const compositeStrategyDefinitionSchema = z
  .strictObject({
    kind: z.literal('composite'),
    voteMethod: z.enum(['majority', 'weighted']),
    blocks: z.array(singleStrategyDefinitionSchema).min(2),
    weights: z.array(z.number().min(0)).min(2),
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

export const executableStrategyDefinitionSchema = z.discriminatedUnion('kind', [
  maCrossoverStrategySchema,
  rsiStrategySchema,
  bollingerBandsStrategySchema,
  supportResistanceStrategySchema,
  compositeStrategyDefinitionSchema,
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
export type EngineCandle = z.infer<typeof engineCandleSchema>;
export type MaCrossoverStrategyDefinition = z.infer<typeof maCrossoverStrategySchema>;
export type RsiStrategyDefinition = z.infer<typeof rsiStrategySchema>;
export type BollingerBandsStrategyDefinition = z.infer<typeof bollingerBandsStrategySchema>;
export type SupportResistanceStrategyDefinition = z.infer<typeof supportResistanceStrategySchema>;
export type SingleStrategyDefinition = z.infer<typeof singleStrategyDefinitionSchema>;
export type CompositeStrategyDefinition = z.infer<typeof compositeStrategyDefinitionSchema>;
export type ExecutableStrategyDefinition = z.infer<typeof executableStrategyDefinitionSchema>;
export type EngineBacktestConfig = z.infer<typeof engineBacktestConfigSchema>;
export type EngineTradeCloseReason = z.infer<typeof engineTradeCloseReasonSchema>;
export type EngineTrade = z.infer<typeof engineTradeSchema>;
export type EngineEquityPoint = z.infer<typeof engineEquityPointSchema>;
export type EngineEvaluationSummary = z.infer<typeof engineEvaluationSummarySchema>;
export type EngineBacktestOutput = z.infer<typeof engineBacktestOutputSchema>;
