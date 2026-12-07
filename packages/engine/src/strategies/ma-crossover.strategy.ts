import {
  maCrossoverStrategySchema,
  type EngineSignal,
  type MaCrossoverStrategyDefinition,
} from '@crypto-force/shared';
import { calculateEma, calculateSma } from '../indicators/moving-average';
import type {
  StrategyOverlayPoint,
  StrategyOverlaySeries,
  StrategyPlugin,
  StrategySignalExplanation,
} from './types';

function computeMovingAverages(
  closes: readonly number[],
  definition: MaCrossoverStrategyDefinition,
) {
  const calc = definition.maType === 'ema' ? calculateEma : calculateSma;

  return {
    fast: calc(closes, definition.fastPeriod),
    slow: calc(closes, definition.slowPeriod),
  };
}

function buildMaOverlay(
  candles: readonly { readonly openTime: number }[],
  values: readonly (number | null)[],
  id: string,
  label: string,
  tone: StrategyOverlaySeries['tone'],
): StrategyOverlaySeries {
  const points: StrategyOverlayPoint[] = [];

  for (let i = 0; i < candles.length; i += 1) {
    const value = values[i];
    const candle = candles[i];

    if (value !== null && value !== undefined && candle) {
      points.push({ openTime: candle.openTime, value });
    }
  }

  return { id, label, tone, points };
}

export const maCrossoverStrategy: StrategyPlugin<MaCrossoverStrategyDefinition> = {
  kind: 'ma_crossover',
  definitionSchema: maCrossoverStrategySchema,
  searchParameterOrder: ['fastPeriod', 'slowPeriod', 'maType', 'signalMode'],

  getWarmupBars(definition) {
    // Crossover mode compares bar i with bar i-1, so it needs one extra bar after slowPeriod - 1.
    return definition.signalMode === 'trend' ? definition.slowPeriod - 1 : definition.slowPeriod;
  },

  generateSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const { fast, slow } = computeMovingAverages(closes, definition);
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');

    for (let i = 0; i < candles.length; i += 1) {
      const currFast = fast[i];
      const currSlow = slow[i];

      if (
        currFast === null ||
        currFast === undefined ||
        currSlow === null ||
        currSlow === undefined
      ) {
        continue;
      }

      if (definition.signalMode === 'trend') {
        if (currFast > currSlow) {
          signals[i] = 'BUY';
        } else if (currFast < currSlow) {
          signals[i] = 'SELL';
        }
        continue;
      }

      if (i === 0) {
        continue;
      }
      const prevFast = fast[i - 1];
      const prevSlow = slow[i - 1];

      if (
        prevFast === null ||
        prevFast === undefined ||
        prevSlow === null ||
        prevSlow === undefined
      ) {
        continue;
      }

      if (prevFast <= prevSlow && currFast > currSlow) {
        signals[i] = 'BUY';
      } else if (prevFast >= prevSlow && currFast < currSlow) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },

  getOverlays(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const { fast, slow } = computeMovingAverages(closes, definition);
    const prefix = definition.maType === 'ema' ? 'ema' : 'ma';
    const labelPrefix = definition.maType === 'ema' ? 'EMA' : 'MA';

    return [
      buildMaOverlay(
        candles,
        fast,
        `${prefix}-${definition.fastPeriod}`,
        `${labelPrefix}(${definition.fastPeriod})`,
        'primary',
      ),
      buildMaOverlay(
        candles,
        slow,
        `${prefix}-${definition.slowPeriod}`,
        `${labelPrefix}(${definition.slowPeriod})`,
        'secondary',
      ),
    ];
  },

  explainSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const { fast, slow } = computeMovingAverages(closes, definition);
    const signals = this.generateSignals(candles, definition);
    const labelPrefix = definition.maType === 'ema' ? 'EMA' : 'MA';

    return signals.map((signal, index): StrategySignalExplanation | null => {
      if (signal === 'HOLD') return null;

      const fastVal = fast[index] ?? null;
      const slowVal = slow[index] ?? null;
      const verb =
        definition.signalMode === 'trend'
          ? signal === 'BUY'
            ? 'above'
            : 'below'
          : signal === 'BUY'
            ? 'crossed above'
            : 'crossed below';

      return {
        signal,
        reason: `${labelPrefix}(${definition.fastPeriod}) ${verb} ${labelPrefix}(${definition.slowPeriod})`,
        indicators: {
          fastMa: fastVal,
          slowMa: slowVal,
        },
      };
    });
  },
};
