import {
  supportResistanceStrategySchema,
  type EngineSignal,
  type SupportResistanceStrategyDefinition,
} from '@crypto-force/shared';
import { calculateSupportResistance } from '../indicators/support-resistance';
import type { StrategyOverlayPoint, StrategyPlugin, StrategySignalExplanation } from './types';

export const supportResistanceStrategy: StrategyPlugin<SupportResistanceStrategyDefinition> = {
  kind: 'support_resistance',
  definitionSchema: supportResistanceStrategySchema,
  searchParameterOrder: ['lookback', 'tolerancePercent', 'mode'],

  getWarmupBars(definition) {
    return definition.lookback;
  },

  generateSignals(candles, definition) {
    const levels = calculateSupportResistance(candles, definition.lookback);
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');
    const tolerance = definition.tolerancePercent / 100;

    for (let i = 0; i < candles.length; i += 1) {
      const level = levels[i];
      const candle = candles[i];

      if (!level || !candle) {
        continue;
      }

      // Flat range has no meaningful support/resistance level (BT-106).
      if (level.resistance <= level.support) {
        continue;
      }

      if (definition.mode === 'breakout') {
        if (candle.close > level.resistance * (1 + tolerance)) {
          signals[i] = 'BUY';
        } else if (candle.close < level.support * (1 - tolerance)) {
          signals[i] = 'SELL';
        }
        continue;
      }

      const supportThreshold = level.support * (1 + tolerance);
      const resistanceThreshold = level.resistance * (1 - tolerance);

      if (candle.close <= supportThreshold && candle.close < resistanceThreshold) {
        signals[i] = 'BUY';
      } else if (candle.close >= resistanceThreshold && candle.close > supportThreshold) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },

  getOverlays(candles, definition) {
    const levels = calculateSupportResistance(candles, definition.lookback);
    const resistance: StrategyOverlayPoint[] = [];
    const support: StrategyOverlayPoint[] = [];

    for (let i = 0; i < candles.length; i += 1) {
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
  },

  explainSignals(candles, definition) {
    const levels = calculateSupportResistance(candles, definition.lookback);
    const signals = this.generateSignals(candles, definition);

    return signals.map((signal, index): StrategySignalExplanation | null => {
      if (signal === 'HOLD') return null;

      const level = levels[index];
      const candle = candles[index];

      if (!level || !candle) return null;

      const zone =
        definition.mode === 'breakout'
          ? signal === 'BUY'
            ? 'broke above resistance'
            : 'broke below support'
          : signal === 'BUY'
            ? 'near support'
            : 'near resistance';

      return {
        signal,
        reason: `Close ${candle.close.toFixed(2)} ${zone} (${definition.mode})`,
        indicators: {
          close: candle.close,
          support: level.support,
          resistance: level.resistance,
        },
      };
    });
  },
};
