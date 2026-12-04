import type { EngineSignal, MaCrossoverStrategyDefinition } from '@crypto-force/shared';
import { calculateEma, calculateSma } from '../indicators/moving-average';
import type { StrategyPlugin } from './types';

export const maCrossoverStrategy: StrategyPlugin<MaCrossoverStrategyDefinition> = {
  kind: 'ma_crossover',

  getWarmupBars(definition) {
    // Crossover mode compares bar i with bar i-1, so it needs one extra bar after slowPeriod - 1.
    return definition.signalMode === 'trend' ? definition.slowPeriod - 1 : definition.slowPeriod;
  },

  generateSignals(candles, definition) {
    const closes = candles.map((candle) => candle.close);
    const calc = definition.maType === 'ema' ? calculateEma : calculateSma;
    const fast = calc(closes, definition.fastPeriod);
    const slow = calc(closes, definition.slowPeriod);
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
};
