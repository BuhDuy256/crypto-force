import type { EngineSignal, RsiStrategyDefinition } from '@crypto-force/shared';
import { calculateRsi } from '../indicators/rsi';
import type { StrategyPlugin } from './types';

export const rsiStrategy: StrategyPlugin<RsiStrategyDefinition> = {
  kind: 'rsi',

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
};
