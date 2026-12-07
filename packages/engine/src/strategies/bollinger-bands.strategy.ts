import {
  bollingerBandsStrategySchema,
  type BollingerBandsStrategyDefinition,
  type EngineSignal,
} from '@crypto-force/shared';
import { calculateBollingerBands } from '../indicators/bollinger-bands';
import type { StrategyOverlayPoint, StrategyPlugin, StrategySignalExplanation } from './types';

export const bollingerBandsStrategy: StrategyPlugin<BollingerBandsStrategyDefinition> = {
  kind: 'bollinger_bands',
  definitionSchema: bollingerBandsStrategySchema,
  searchParameterOrder: ['period', 'stdDevMultiplier', 'mode'],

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

  getOverlays(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const bands = calculateBollingerBands(closes, definition.period, definition.stdDevMultiplier);
    const upper: StrategyOverlayPoint[] = [];
    const middle: StrategyOverlayPoint[] = [];
    const lower: StrategyOverlayPoint[] = [];

    for (let i = 0; i < candles.length; i += 1) {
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
  },

  explainSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const bands = calculateBollingerBands(closes, definition.period, definition.stdDevMultiplier);
    const signals = this.generateSignals(candles, definition);

    return signals.map((signal, index): StrategySignalExplanation | null => {
      if (signal === 'HOLD') return null;

      const band = bands[index];
      const close = closes[index];

      if (!band || close === undefined) return null;

      const touchedBand = close >= band.upper ? 'upper' : 'lower';

      return {
        signal,
        reason: `Close ${close.toFixed(2)} touched BB ${touchedBand} (${definition.mode})`,
        indicators: {
          close,
          upper: band.upper,
          middle: band.middle,
          lower: band.lower,
        },
      };
    });
  },
};
