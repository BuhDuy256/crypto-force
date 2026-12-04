import type { EngineSignal, SupportResistanceStrategyDefinition } from '@crypto-force/shared';
import { calculateSupportResistance } from '../indicators/support-resistance';
import type { StrategyPlugin } from './types';

export const supportResistanceStrategy: StrategyPlugin<SupportResistanceStrategyDefinition> = {
  kind: 'support_resistance',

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
};
