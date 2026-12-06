import {
  calculateBollingerBands,
  calculateSma,
  calculateSupportResistance,
  defaultStrategyRegistry,
  evaluateCompositeSignals,
} from '@crypto-force/engine';
import {
  executableStrategyDefinitionSchema,
  type Candle,
  type ExecutableStrategyDefinition,
  type MarketPair,
  type MarketTimeframe,
  type RealtimeOverlayPoint,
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

function getRequiredWarmup(definition: ExecutableStrategyDefinition): number {
  if (definition.kind === 'composite') {
    let maxWarmup = DEFAULT_MA_PERIOD;

    for (const block of definition.blocks) {
      const plugin = defaultStrategyRegistry.require(block.kind);
      const warmup = plugin.getWarmupBars(block);

      if (warmup > maxWarmup) maxWarmup = warmup;
    }

    return maxWarmup;
  }

  const plugin = defaultStrategyRegistry.require(definition.kind);

  return Math.max(DEFAULT_MA_PERIOD, plugin.getWarmupBars(definition));
}

function buildSmaOverlay(
  candles: readonly Candle[],
  visibleStart: number,
  period: number,
  id: string,
  label: string,
  tone: RealtimeOverlaySeries['tone'],
): RealtimeOverlaySeries {
  const closes = candles.map((candle) => candle.close);
  const values = calculateSma(closes, period);
  const points: RealtimeOverlayPoint[] = [];

  for (let i = visibleStart; i < candles.length; i += 1) {
    const value = values[i];
    const candle = candles[i];

    if (value !== null && value !== undefined && candle) {
      points.push({ openTime: candle.openTime, value });
    }
  }

  return { id, label, tone, points };
}

function buildOverlays(
  candles: readonly Candle[],
  visibleStart: number,
  definition: ExecutableStrategyDefinition,
): RealtimeOverlaySeries[] {
  if (definition.kind === 'ma_crossover') {
    return [
      buildSmaOverlay(
        candles,
        visibleStart,
        definition.fastPeriod,
        `ma-${definition.fastPeriod}`,
        `MA(${definition.fastPeriod})`,
        'primary',
      ),
      buildSmaOverlay(
        candles,
        visibleStart,
        definition.slowPeriod,
        `ma-${definition.slowPeriod}`,
        `MA(${definition.slowPeriod})`,
        'secondary',
      ),
    ];
  }

  if (definition.kind === 'bollinger_bands') {
    const closes = candles.map((candle) => candle.close);
    const bands = calculateBollingerBands(closes, definition.period, definition.stdDevMultiplier);
    const upper: RealtimeOverlayPoint[] = [];
    const middle: RealtimeOverlayPoint[] = [];
    const lower: RealtimeOverlayPoint[] = [];

    for (let i = visibleStart; i < candles.length; i += 1) {
      const band = bands[i];
      const candle = candles[i];

      if (band && candle) {
        upper.push({ openTime: candle.openTime, value: band.upper });
        middle.push({ openTime: candle.openTime, value: band.middle });
        lower.push({ openTime: candle.openTime, value: band.lower });
      }
    }

    return [
      { id: 'bb-upper', label: `BB Upper(${definition.period})`, tone: 'upper', points: upper },
      { id: 'bb-middle', label: `BB Mid(${definition.period})`, tone: 'primary', points: middle },
      { id: 'bb-lower', label: `BB Lower(${definition.period})`, tone: 'lower', points: lower },
    ];
  }

  if (definition.kind === 'support_resistance') {
    const levels = calculateSupportResistance(candles, definition.lookback);
    const resistance: RealtimeOverlayPoint[] = [];
    const support: RealtimeOverlayPoint[] = [];

    for (let i = visibleStart; i < candles.length; i += 1) {
      const point = levels[i];
      const candle = candles[i];

      if (point && candle) {
        resistance.push({ openTime: candle.openTime, value: point.resistance });
        support.push({ openTime: candle.openTime, value: point.support });
      }
    }

    return [
      {
        id: 'sr-resistance',
        label: `Resistance(${definition.lookback})`,
        tone: 'resistance',
        points: resistance,
      },
      {
        id: 'sr-support',
        label: `Support(${definition.lookback})`,
        tone: 'support',
        points: support,
      },
    ];
  }

  return [
    buildSmaOverlay(
      candles,
      visibleStart,
      DEFAULT_MA_PERIOD,
      `ma-${DEFAULT_MA_PERIOD}`,
      `MA(${DEFAULT_MA_PERIOD})`,
      'primary',
    ),
  ];
}

function evaluateRealtimeSignalSnapshot({
  pair,
  timeframe,
  candles,
  dataTime,
  strategy,
}: {
  pair: MarketPair;
  timeframe: MarketTimeframe;
  candles: readonly Candle[];
  dataTime: number;
  strategy: ResolvedSignalStrategy;
}): RealtimeSignalSnapshot {
  const visibleStart = Math.max(0, candles.length - DISPLAY_CANDLES);
  const signals: RealtimeSignalValue[] =
    candles.length === 0
      ? []
      : strategy.definition.kind === 'composite'
        ? evaluateCompositeSignals(candles, strategy.definition, defaultStrategyRegistry).signals
        : defaultStrategyRegistry
            .require(strategy.definition.kind)
            .generateSignals(candles, strategy.definition);

  const markers: RealtimeSignalMarker[] = [];
  let previousSignal: RealtimeSignalValue = 'HOLD';

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const current = signals[i] ?? 'HOLD';

    if (
      i >= visibleStart &&
      candle?.isClosed &&
      (current === 'BUY' || current === 'SELL') &&
      current !== previousSignal
    ) {
      markers.push({ openTime: candle.openTime, signal: current });
    }
    previousSignal = current;
  }

  const lastCandle = candles.at(-1);
  const latestSignal: RealtimeSignalValue = signals.at(-1) ?? 'HOLD';
  const overlays = buildOverlays(candles, visibleStart, strategy.definition);

  return {
    pair,
    timeframe,
    strategyId: strategy.strategyId,
    strategyName: strategy.strategyName,
    strategyKind: strategy.strategyKind,
    ...(strategy.fallbackNotice ? { fallbackNotice: strategy.fallbackNotice } : {}),
    latestSignal,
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
  logger,
}: {
  provider: MarketDataProvider;
  strategyService?: StrategyService | undefined;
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
      const requiredCandles = DISPLAY_CANDLES + getRequiredWarmup(strategy.definition);
      const window = await loadCandleWindow(pair, timeframe, requiredCandles);

      return evaluateRealtimeSignalSnapshot({
        pair,
        timeframe,
        candles: window.candles,
        dataTime: window.dataTime,
        strategy,
      });
    },

    async evaluateFromCache({ userId, pair, timeframe, strategyId }) {
      const strategy = await resolveStrategy(userId, strategyId);
      const requiredCandles = Math.min(
        MAX_PROVIDER_CANDLES,
        DISPLAY_CANDLES + getRequiredWarmup(strategy.definition),
      );
      const cached = candleCache.get(cacheKey(pair, timeframe));

      if (cached && cached.candles.length >= Math.min(requiredCandles, DISPLAY_CANDLES)) {
        return evaluateRealtimeSignalSnapshot({
          pair,
          timeframe,
          candles: cached.candles,
          dataTime: cached.dataTime,
          strategy,
        });
      }

      const window = await loadCandleWindow(pair, timeframe, requiredCandles);

      return evaluateRealtimeSignalSnapshot({
        pair,
        timeframe,
        candles: window.candles,
        dataTime: window.dataTime,
        strategy,
      });
    },

    onLiveCandle(event) {
      const cached = candleCache.get(cacheKey(event.pair, event.timeframe));

      if (!cached) return;
      mergeLiveCandleIntoWindow(cached, event);
    },
  };
}
