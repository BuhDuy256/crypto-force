import {
  defaultStrategyRegistry,
  type StrategyExecutionContext,
  type StrategyOverlaySeries,
  type StrategyRegistry,
} from '@crypto-force/engine';
import {
  executableStrategyDefinitionSchema,
  newsAssetSchema,
  type Candle,
  type EngineExitSignal,
  type EngineNewsSentimentItem,
  type ExecutableStrategyDefinition,
  type MarketPair,
  type MarketTimeframe,
  type NewsAsset,
  type RealtimeOverlaySeries,
  type RealtimeSignalMarker,
  type RealtimeSignalSnapshot,
  type RealtimeSignalValue,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import { AppError } from '../errors/app-error';
import {
  MarketDataProviderError,
  type MarketDataProvider,
  type StreamCandleEvent,
} from '../providers/market-data/market-data-provider';
import type { StrategyService } from './strategy.service';

const DISPLAY_CANDLES = 500;
const MAX_PROVIDER_CANDLES = 1_000;
const DEFAULT_MA_PERIOD = 20;

const BUILTIN_SIGNAL_STRATEGY_NAME = 'MA Crossover (built-in)';

const BUILTIN_SIGNAL_DEFINITION: ExecutableStrategyDefinition = {
  kind: 'ma_crossover',
  maType: 'sma',
  fastPeriod: 20,
  slowPeriod: 50,
  signalMode: 'crossover',
  allowShort: false,
  stopLossPercent: null,
  takeProfitPercent: null,
};

interface ResolvedSignalStrategy {
  strategyId: string | null;
  strategyName: string;
  strategyKind: 'builtin' | 'strategy' | 'composite';
  definition: ExecutableStrategyDefinition;
  fallbackNotice?: string;
}

interface CachedCandleWindow {
  candles: Candle[];
  dataTime: number;
}

interface RealtimeNewsSentimentSource {
  listSentimentForWindow(input: {
    asset: NewsAsset;
    fromMs: number;
    toMs: number;
  }): Promise<EngineNewsSentimentItem[]>;
}

function getRequiredWarmup(
  definition: ExecutableStrategyDefinition,
  registry: StrategyRegistry,
): number {
  const plugin = registry.require(definition.kind);

  return Math.max(DEFAULT_MA_PERIOD, plugin.getWarmupBars(definition, { registry }));
}

function sliceVisibleOverlays(
  overlays: readonly StrategyOverlaySeries[],
  visibleStartOpenTime: number | undefined,
): RealtimeOverlaySeries[] {
  if (visibleStartOpenTime === undefined) return [];

  return overlays.map((series) => ({
    id: series.id,
    label: series.label,
    tone: series.tone,
    points: series.points
      .filter((point) => point.openTime >= visibleStartOpenTime)
      .map((point) => ({ openTime: point.openTime, value: point.value })),
  }));
}

function shouldResetSignalForExit(
  previousSignal: RealtimeSignalValue,
  exitSignal: EngineExitSignal | undefined,
): boolean {
  if (!exitSignal || exitSignal === 'NONE') return false;

  if (exitSignal === 'EXIT_BOTH') return true;

  if (exitSignal === 'EXIT_LONG' && previousSignal === 'BUY') return true;

  if (exitSignal === 'EXIT_SHORT' && previousSignal === 'SELL') return true;

  return false;
}

function evaluateRealtimeSignalSnapshot({
  pair,
  timeframe,
  candles,
  dataTime,
  strategy,
  registry,
  newsItems,
}: {
  pair: MarketPair;
  timeframe: MarketTimeframe;
  candles: readonly Candle[];
  dataTime: number;
  strategy: ResolvedSignalStrategy;
  registry: StrategyRegistry;
  newsItems?: readonly EngineNewsSentimentItem[] | undefined;
}): RealtimeSignalSnapshot {
  const visibleStart = Math.max(0, candles.length - DISPLAY_CANDLES);
  const plugin = registry.require(strategy.definition.kind);
  const context: StrategyExecutionContext = { newsItems, registry };
  const signals: RealtimeSignalValue[] =
    candles.length === 0 ? [] : plugin.generateSignals(candles, strategy.definition, context);
  const exitSignals: EngineExitSignal[] | undefined =
    candles.length === 0
      ? undefined
      : plugin.generateExitSignals?.(candles, strategy.definition, context);
  const explanations =
    candles.length === 0
      ? undefined
      : plugin.explainSignals?.(candles, strategy.definition, context);

  const markers: RealtimeSignalMarker[] = [];
  let previousSignal: RealtimeSignalValue = 'HOLD';

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const current = signals[i] ?? 'HOLD';
    const exitSignal = exitSignals?.[i];

    if (current === 'HOLD' && shouldResetSignalForExit(previousSignal, exitSignal)) {
      previousSignal = 'HOLD';
      continue;
    }

    if (
      i >= visibleStart &&
      candle?.isClosed &&
      (current === 'BUY' || current === 'SELL') &&
      current !== previousSignal
    ) {
      const detail = explanations?.[i];

      markers.push({
        openTime: candle.openTime,
        signal: current,
        ...(detail?.reason ? { explanation: detail.reason } : {}),
        ...(detail?.indicators ? { indicators: { ...detail.indicators } } : {}),
      });
    }
    previousSignal = current;
  }

  const lastCandle = candles.at(-1);
  const latestSignal: RealtimeSignalValue = signals.at(-1) ?? 'HOLD';
  const latestDetail = explanations?.at(-1);
  const rawOverlays =
    candles.length === 0 ? [] : (plugin.getOverlays?.(candles, strategy.definition, context) ?? []);
  const overlays = sliceVisibleOverlays(rawOverlays, candles[visibleStart]?.openTime);

  return {
    pair,
    timeframe,
    strategyId: strategy.strategyId,
    strategyName: strategy.strategyName,
    strategyKind: strategy.strategyKind,
    ...(strategy.fallbackNotice ? { fallbackNotice: strategy.fallbackNotice } : {}),
    latestSignal,
    ...(latestDetail?.reason ? { latestExplanation: latestDetail.reason } : {}),
    ...(latestDetail?.indicators ? { latestIndicators: { ...latestDetail.indicators } } : {}),
    provisional: lastCandle ? !lastCandle.isClosed : false,
    lastEvaluatedOpenTime: lastCandle ? lastCandle.openTime : null,
    markers,
    overlays,
    dataTime,
  };
}

function mergeLiveCandleIntoWindow(window: CachedCandleWindow, event: StreamCandleEvent): void {
  if (event.dataTime < window.dataTime) return;

  const existingIndex = window.candles.findIndex(
    (candle) => candle.openTime === event.candle.openTime,
  );

  if (existingIndex >= 0) {
    window.candles[existingIndex] = event.candle;
  } else {
    const last = window.candles.at(-1);

    if (!last || event.candle.openTime > last.openTime) {
      window.candles.push(event.candle);

      if (window.candles.length > MAX_PROVIDER_CANDLES) {
        window.candles.splice(0, window.candles.length - MAX_PROVIDER_CANDLES);
      }
    }
  }

  window.dataTime = event.dataTime;
}

export interface RealtimeSignalService {
  getSignalSnapshot(input: {
    userId: string;
    pair: MarketPair;
    timeframe: MarketTimeframe;
    strategyId?: string | null | undefined;
  }): Promise<RealtimeSignalSnapshot>;
  evaluateFromCache(input: {
    userId: string;
    pair: MarketPair;
    timeframe: MarketTimeframe;
    strategyId?: string | null | undefined;
  }): Promise<RealtimeSignalSnapshot>;
  onLiveCandle(event: StreamCandleEvent): void;
}

export function createRealtimeSignalService({
  provider,
  strategyService,
  newsSentimentSource,
  registry = defaultStrategyRegistry,
  logger,
}: {
  provider: MarketDataProvider;
  strategyService?: StrategyService | undefined;
  newsSentimentSource?: RealtimeNewsSentimentSource | undefined;
  registry?: StrategyRegistry | undefined;
  logger: Logger;
}): RealtimeSignalService {
  const candleCache = new Map<string, CachedCandleWindow>();

  function cacheKey(pair: MarketPair, timeframe: MarketTimeframe): string {
    return `${pair}:${timeframe}`;
  }

  async function resolveStrategy(
    userId: string,
    strategyId?: string | null,
  ): Promise<ResolvedSignalStrategy> {
    if (!strategyId || !strategyService) {
      return {
        strategyId: null,
        strategyName: BUILTIN_SIGNAL_STRATEGY_NAME,
        strategyKind: 'builtin',
        definition: BUILTIN_SIGNAL_DEFINITION,
      };
    }

    try {
      const detail = await strategyService.getDetail(userId, strategyId);
      const parsed = executableStrategyDefinitionSchema.safeParse(detail.executableDefinition);

      if (!parsed.success) {
        return {
          strategyId: null,
          strategyName: BUILTIN_SIGNAL_STRATEGY_NAME,
          strategyKind: 'builtin',
          definition: BUILTIN_SIGNAL_DEFINITION,
          fallbackNotice:
            'The selected strategy definition is not executable. Showing MA Crossover (built-in).',
        };
      }

      return {
        strategyId: detail.id,
        strategyName: detail.name,
        strategyKind: detail.kind,
        definition: parsed.data,
      };
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        return {
          strategyId: null,
          strategyName: BUILTIN_SIGNAL_STRATEGY_NAME,
          strategyKind: 'builtin',
          definition: BUILTIN_SIGNAL_DEFINITION,
          fallbackNotice:
            'The selected strategy was deleted from your library. Showing MA Crossover (built-in).',
        };
      }
      throw error;
    }
  }

  async function loadNewsItemsIfRequired(
    pair: MarketPair,
    candles: readonly Candle[],
    definition: ExecutableStrategyDefinition,
  ): Promise<readonly EngineNewsSentimentItem[] | undefined> {
    if (!newsSentimentSource || candles.length === 0) return undefined;

    const plugin = registry.require(definition.kind);
    const lookbackHours = plugin.getRequiredNewsLookbackHours?.(definition, { registry }) ?? null;

    if (lookbackHours === null) return undefined;

    const firstCandle = candles[0];
    const lastCandle = candles.at(-1);

    if (!firstCandle || !lastCandle) return undefined;

    const parsedAsset = newsAssetSchema.safeParse(pair.replace(/USDT$/, ''));

    if (!parsedAsset.success) return undefined;

    return newsSentimentSource.listSentimentForWindow({
      asset: parsedAsset.data,
      fromMs: firstCandle.openTime - lookbackHours * 3_600_000,
      toMs: lastCandle.openTime,
    });
  }

  async function loadCandleWindow(
    pair: MarketPair,
    timeframe: MarketTimeframe,
    requiredCandles: number,
  ): Promise<CachedCandleWindow> {
    const limit = Math.min(MAX_PROVIDER_CANDLES, requiredCandles);

    try {
      const snapshot = await provider.getCandles({ pair, timeframe, limit });
      const window: CachedCandleWindow = {
        candles: [...snapshot.candles],
        dataTime: snapshot.dataTime,
      };

      candleCache.set(cacheKey(pair, timeframe), window);

      return window;
    } catch (error) {
      const kind = error instanceof MarketDataProviderError ? error.kind : 'unexpected';

      logger.warn({ pair, timeframe, kind }, 'The realtime signal candle request failed.');

      if (kind === 'invalid') {
        throw new AppError(502, 'MARKET_DATA_INVALID', 'The market data is invalid.', {
          cause: error,
        });
      }

      if (kind === 'unavailable') {
        throw new AppError(503, 'MARKET_DATA_UNAVAILABLE', 'The market data is unavailable.', {
          cause: error,
        });
      }
      throw error;
    }
  }

  return {
    async getSignalSnapshot({ userId, pair, timeframe, strategyId }) {
      const strategy = await resolveStrategy(userId, strategyId);
      const requiredCandles = DISPLAY_CANDLES + getRequiredWarmup(strategy.definition, registry);
      const window = await loadCandleWindow(pair, timeframe, requiredCandles);
      const newsItems = await loadNewsItemsIfRequired(pair, window.candles, strategy.definition);

      return evaluateRealtimeSignalSnapshot({
        pair,
        timeframe,
        candles: window.candles,
        dataTime: window.dataTime,
        strategy,
        registry,
        newsItems,
      });
    },

    async evaluateFromCache({ userId, pair, timeframe, strategyId }) {
      const strategy = await resolveStrategy(userId, strategyId);
      const requiredCandles = Math.min(
        MAX_PROVIDER_CANDLES,
        DISPLAY_CANDLES + getRequiredWarmup(strategy.definition, registry),
      );
      const cached = candleCache.get(cacheKey(pair, timeframe));
      const window =
        cached && cached.candles.length >= Math.min(requiredCandles, DISPLAY_CANDLES)
          ? cached
          : await loadCandleWindow(pair, timeframe, requiredCandles);
      const newsItems = await loadNewsItemsIfRequired(pair, window.candles, strategy.definition);

      return evaluateRealtimeSignalSnapshot({
        pair,
        timeframe,
        candles: window.candles,
        dataTime: window.dataTime,
        strategy,
        registry,
        newsItems,
      });
    },

    onLiveCandle(event) {
      const cached = candleCache.get(cacheKey(event.pair, event.timeframe));

      if (!cached) return;
      mergeLiveCandleIntoWindow(cached, event);
    },
  };
}
