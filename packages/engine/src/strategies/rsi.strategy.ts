import {
  rsiStrategySchema,
  type EngineSignal,
  type RsiStrategyDefinition,
} from '@crypto-force/shared';
import { calculateRsi } from '../indicators/rsi';
import type { StrategyPlugin, StrategySignalExplanation } from './types';

export const rsiStrategy: StrategyPlugin<RsiStrategyDefinition> = {
  kind: 'rsi',
  definitionSchema: rsiStrategySchema,
  searchParameterOrder: ['period', 'oversold', 'overbought'],

  getWarmupBars(definition) {
    return definition.period;
  },

  generateSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const rsiSeries = calculateRsi(closes, definition.period);
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');

    for (let i = 0; i < candles.length; i += 1) {
      const value = rsiSeries[i];

      if (value === null || value === undefined) {
        continue;
      }

      if (value <= definition.oversold) {
        signals[i] = 'BUY';
      } else if (value >= definition.overbought) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },

  explainSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const rsiSeries = calculateRsi(closes, definition.period);

    return rsiSeries.map((value): StrategySignalExplanation | null => {
      if (value === null) return null;

      if (value <= definition.oversold) {
        return {
          signal: 'BUY',
          reason: `RSI(${definition.period}) ${value.toFixed(2)} <= oversold ${definition.oversold}`,
          indicators: {
            rsi: value,
            oversold: definition.oversold,
            overbought: definition.overbought,
          },
        };
      }

      if (value >= definition.overbought) {
        return {
          signal: 'SELL',
          reason: `RSI(${definition.period}) ${value.toFixed(2)} >= overbought ${definition.overbought}`,
          indicators: {
            rsi: value,
            oversold: definition.oversold,
            overbought: definition.overbought,
          },
        };
      }

      return null;
    });
  },
};
