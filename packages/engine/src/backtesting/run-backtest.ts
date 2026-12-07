import { engineBacktestConfigSchema, engineBacktestOutputSchema } from '@crypto-force/shared';
import type {
  EngineBacktestConfig,
  EngineBacktestOutput,
  EngineCandle,
  EngineEvaluationSummary,
  EngineNewsSentimentItem,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';
import { evaluateBacktest } from '../evaluation/evaluate-backtest';
import { defaultStrategyRegistry } from '../strategies/registry';
import type { StrategyRegistry } from '../strategies/registry';
import type { StrategyDefinitionLike, StrategyExecutionContext } from '../strategies/types';
import { simulateTrades } from './simulate-trades';
import { BacktestEngineError, validateCandles } from './validate-candles';

export const ENGINE_VERSION = '1.1.0';

export interface RunBacktestInput {
  candles: readonly EngineCandle[];
  strategy: ExecutableStrategyDefinition | StrategyDefinitionLike;
  config: EngineBacktestConfig;
  newsItems?: readonly EngineNewsSentimentItem[] | undefined;
}

export interface RunBacktestOptions {
  registry?: StrategyRegistry | undefined;
  onProgress?: ((percent: number) => void) | undefined;
  shouldCancel?: (() => boolean) | undefined;
}

function computeBacktest(
  input: RunBacktestInput,
  options?: RunBacktestOptions,
): EngineBacktestOutput {
  const registry = options?.registry ?? defaultStrategyRegistry;

  const parsedConfig = engineBacktestConfigSchema.safeParse(input.config);

  if (!parsedConfig.success) {
    throw new BacktestEngineError(
      'INVALID_STRATEGY_RULES',
      `The strategy rules are not valid: ${parsedConfig.error.issues[0]?.message ?? 'Invalid backtest config.'}`,
    );
  }
  const config = parsedConfig.data;

  const plugin = registry.get(input.strategy.kind);

  if (!plugin) {
    throw new BacktestEngineError(
      'INVALID_STRATEGY_RULES',
      `The strategy rules are not valid: Unknown strategy kind "${input.strategy.kind}".`,
    );
  }

  let strategy: ExecutableStrategyDefinition | StrategyDefinitionLike = input.strategy;

  if (plugin.definitionSchema) {
    const parsedStrategy = plugin.definitionSchema.safeParse(input.strategy);

    if (!parsedStrategy.success) {
      throw new BacktestEngineError(
        'INVALID_STRATEGY_RULES',
        `The strategy rules are not valid: ${parsedStrategy.error.issues[0]?.message ?? 'Invalid strategy definition.'}`,
      );
    }
    strategy = parsedStrategy.data;
  }

  const validated = validateCandles(input.candles, config);
  const context: StrategyExecutionContext = { newsItems: input.newsItems, registry };

  const requiredWarmup = plugin.getWarmupBars(strategy, context);
  const signals = plugin.generateSignals(input.candles, strategy, context);
  const exitSignals = plugin.generateExitSignals?.(input.candles, strategy, context);
  const allowShort =
    ('allowShort' in strategy ? strategy.allowShort : undefined) ??
    plugin.defaultAllowShort ??
    false;
  const stopLossPercent = strategy.stopLossPercent ?? null;
  const takeProfitPercent = strategy.takeProfitPercent ?? null;

  const tradingStartIndex = Math.max(config.warmupCount, requiredWarmup);
  const assumptions: string[] = [
    allowShort ? 'Direction: LONG and SHORT' : 'Direction: LONG only',
    'Position size: 100% of account value after entry fee',
    'Fill price: next candle open with adverse slippage',
    'Intrabar SL/TP order: Stop Loss before Take Profit',
  ];

  if (allowShort) {
    assumptions.push('SHORT positions do not incur borrow fees');
  }

  if (validated.missingCandleCount > 0) {
    assumptions.push(`Missing candles in period: ${validated.missingCandleCount}`);
  }

  const firstTradingCandle = input.candles[config.warmupCount];
  const lastCandle = input.candles[input.candles.length - 1];
  const actualStartCandle = input.candles[tradingStartIndex];

  if (!firstTradingCandle || !lastCandle) {
    throw new BacktestEngineError(
      'INVALID_MARKET_DATA',
      'Market data is invalid. Try again later.',
    );
  }

  if (tradingStartIndex > config.warmupCount && actualStartCandle) {
    assumptions.push(
      `Trading started on ${new Date(actualStartCandle.openTime).toISOString().slice(0, 10)} after indicator warm-up`,
    );
  }

  let simulation;

  if (tradingStartIndex >= input.candles.length) {
    assumptions.push('Insufficient candles for indicator warm-up; no trades were opened');
    simulation = {
      trades: [],
      equityCurve: [
        {
          timeMs: firstTradingCandle.openTime,
          accountValueUsd: config.capitalUsd,
          buyAndHoldUsd: config.capitalUsd,
          drawdownUsd: 0,
          drawdownPercent: 0,
        },
      ],
      finalEquityUsd: config.capitalUsd,
      bankrupt: false,
    };
  } else {
    simulation = simulateTrades({
      candles: input.candles,
      signals,
      exitSignals,
      config,
      tradingStartIndex,
      allowShort,
      stopLossPercent,
      takeProfitPercent,
      onProgress: options?.onProgress,
      shouldCancel: options?.shouldCancel,
    });
  }

  if (simulation.bankrupt) {
    assumptions.push('Account value reached 0 USD; no further trades were opened');
  }

  const effectiveStartClose = actualStartCandle
    ? actualStartCandle.close
    : firstTradingCandle.close;
  const summary = evaluateBacktest({
    initialCapitalUsd: config.capitalUsd,
    finalEquityUsd: simulation.finalEquityUsd,
    firstTradingClose: effectiveStartClose,
    lastTradingClose: lastCandle.close,
    bankrupt: simulation.bankrupt,
    trades: simulation.trades,
    equityCurve: simulation.equityCurve,
  });

  const output: EngineBacktestOutput = {
    engineVersion: ENGINE_VERSION,
    candleCount: validated.tradingCandleCount,
    warmupCount: config.warmupCount,
    missingCandleCount: validated.missingCandleCount,
    tradingStartTimeMs: actualStartCandle ? actualStartCandle.openTime : lastCandle.openTime,
    firstCandleTimeMs: firstTradingCandle.openTime,
    lastCandleTimeMs: lastCandle.openTime,
    bankrupt: simulation.bankrupt,
    assumptions,
    trades: simulation.trades,
    equityCurve: simulation.equityCurve,
    summary,
  };

  return output;
}

export function runBacktest(
  input: RunBacktestInput,
  options?: RunBacktestOptions,
): EngineBacktestOutput {
  return engineBacktestOutputSchema.parse(computeBacktest(input, options));
}

export function runBacktestSummary(
  input: RunBacktestInput,
  options?: RunBacktestOptions,
): EngineEvaluationSummary {
  return engineBacktestOutputSchema.shape.summary.parse(computeBacktest(input, options).summary);
}
