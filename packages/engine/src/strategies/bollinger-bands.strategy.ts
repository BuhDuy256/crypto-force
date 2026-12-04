import type { BollingerBandsStrategyDefinition, EngineSignal } from '@crypto-force/shared';
import { calculateBollingerBands } from '../indicators/bollinger-bands';
import type { StrategyPlugin } from './types';

export const bollingerBandsStrategy: StrategyPlugin<BollingerBandsStrategyDefinition> = {
  kind: 'bollinger_bands',

  getWarmupBars(definition) {
    return definition.period - 1;
  },

  generateSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const bands = calculateBollingerBands(closes, definition.period, definition.stdDevMultiplier);
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');

    for (let i = 0; i < candles.length; i += 1) {
      const band = bands[i];
      const close = closes[i];

      if (!band || close === undefined) {
        continue;
      }

      // Flat candles collapse upper and lower bands to middle (BT-106); emit HOLD.
      if (band.upper <= band.lower) {
        continue;
      }
      const touchesLower = close <= band.lower;
      const touchesUpper = close >= band.upper;

      if (definition.mode === 'breakout') {
        if (touchesUpper) {
          signals[i] = 'BUY';
        } else if (touchesLower) {
          signals[i] = 'SELL';
        }
      } else if (touchesLower) {
        signals[i] = 'BUY';
      } else if (touchesUpper) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },
};
