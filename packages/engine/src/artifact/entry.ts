import {
  createDefaultSearchConfiguration,
  engineBacktestConfigSchema,
  executableStrategyDefinitionSchema,
  searchConfigurationSchema,
} from '@crypto-force/shared';
import type { EngineCandle, EngineNewsSentimentItem, SearchCandidate } from '@crypto-force/shared';
import { ENGINE_VERSION, runBacktestSummary } from '../backtesting/run-backtest';
import { BacktestEngineError } from '../backtesting/validate-candles';
import { DomainGuidedGenerator } from '../search/domain-guided-generator';
import { RandomGenerator } from '../search/random-generator';
import { createSearchSpace } from '../search/search-space';

export const SEARCH_ENGINE_ABI_VERSION = 1;

export function describeArtifact(): {
  abiVersion: 1;
  engineVersion: string;
  generatorVersions: { random: string; domain_guided: string };
} {
  const space = createDefaultSearchConfiguration(0).space;

  return {
    abiVersion: SEARCH_ENGINE_ABI_VERSION,
    engineVersion: ENGINE_VERSION,
    generatorVersions: {
      random: new RandomGenerator(createSearchSpace(space, 'random'), 0).version,
      domain_guided: new DomainGuidedGenerator(createSearchSpace(space, 'domain_guided'), 0)
        .version,
    },
  };
}

export function openSearchStream(input: { configuration: unknown }): {
  generatorId: string;
  generatorVersion: string;
  domainSize: string;
  excludedCount: string;
  requiredWarmupBars: number;
  next(): SearchCandidate | null;
} {
  const parsed = searchConfigurationSchema.safeParse(input.configuration);

  if (!parsed.success) {
    throw new Error(`INVALID_CONFIGURATION: ${parsed.error.message}`);
  }
  const configuration = parsed.data;
  const space = createSearchSpace(configuration.space, configuration.method);
  const generator =
    configuration.method === 'random'
      ? new RandomGenerator(space, configuration.seed)
      : new DomainGuidedGenerator(space, configuration.seed);

  return {
    generatorId: generator.id,
    generatorVersion: generator.version,
    domainSize: space.size.toString(),
    excludedCount: space.excludedCount.toString(),
    requiredWarmupBars: space.requiredWarmupBars,
    next: () => generator.next(),
  };
}

type CandidateResult =
  | {
      kind: 'success';
      metrics: {
        score: number;
        netReturnPercent: number;
        maxDrawdownPercent: number;
        winRatePercent: number;
        totalTrades: number;
        profitFactor: number | null;
        sharpeRatio: number | null;
      };
    }
  | { kind: 'failure'; code: string; message: string };

export function evaluateSearchCandidate(input: {
  definition: unknown;
  config: unknown;
  candles: Float64Array;
  newsItems?: readonly EngineNewsSentimentItem[] | undefined;
  cancelFlag?: Int32Array;
}): CandidateResult {
  try {
    const definition = executableStrategyDefinitionSchema.safeParse(input.definition);

    if (!definition.success) {
      return {
        kind: 'failure',
        code: 'INVALID_DEFINITION',
        message: 'The strategy definition is not valid.',
      };
    }
    const config = engineBacktestConfigSchema.safeParse(input.config);

    if (!config.success) {
      return {
        kind: 'failure',
        code: 'INVALID_CONFIG',
        message: 'The backtest configuration is not valid.',
      };
    }

    if (input.candles.length % 6 !== 0) {
      return {
        kind: 'failure',
        code: 'INVALID_MARKET_DATA',
        message: 'The candle records are not complete.',
      };
    }
    const candles: EngineCandle[] = [];

    for (let offset = 0; offset < input.candles.length; offset += 6) {
      candles.push({
        openTime: input.candles[offset] ?? NaN,
        open: input.candles[offset + 1] ?? NaN,
        high: input.candles[offset + 2] ?? NaN,
        low: input.candles[offset + 3] ?? NaN,
        close: input.candles[offset + 4] ?? NaN,
        volume: input.candles[offset + 5] ?? NaN,
        isClosed: true,
      });
    }
    const summary = runBacktestSummary(
      {
        candles,
        strategy: definition.data,
        config: config.data,
        ...(input.newsItems ? { newsItems: input.newsItems } : {}),
      },
      {
        shouldCancel: () =>
          input.cancelFlag !== undefined && Atomics.load(input.cancelFlag, 0) === 1,
      },
    );

    return {
      kind: 'success',
      metrics: {
        score: summary.score,
        netReturnPercent: summary.netReturnPercent,
        maxDrawdownPercent: summary.maxDrawdownPercent,
        winRatePercent: summary.winRatePercent,
        totalTrades: summary.totalTrades,
        profitFactor: summary.profitFactor,
        sharpeRatio: summary.sharpeRatio,
      },
    };
  } catch (error) {
    return {
      kind: 'failure',
      code: error instanceof BacktestEngineError ? error.code : 'ENGINE_ERROR',
      message: error instanceof Error ? error.message : 'The engine failed.',
    };
  }
}
