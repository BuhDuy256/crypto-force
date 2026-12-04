import type { EngineSignal, MacdStrategyDefinition } from '@crypto-force/shared';
import { calculateEma } from '../indicators/moving-average';
import type { StrategyPlugin } from './types';

function assertValidMacdPeriods(definition: MacdStrategyDefinition): void {
  const { fastPeriod, slowPeriod, signalPeriod } = definition;

  if (!Number.isInteger(fastPeriod) || fastPeriod < 1) {
    throw new RangeError('MACD fastPeriod must be an integer greater than or equal to 1.');
  }

  if (!Number.isInteger(slowPeriod) || slowPeriod < 2) {
    throw new RangeError('MACD slowPeriod must be an integer greater than or equal to 2.');
  }

  if (fastPeriod >= slowPeriod) {
    throw new RangeError('MACD fastPeriod must be smaller than slowPeriod.');
  }

  if (!Number.isInteger(signalPeriod) || signalPeriod < 1) {
    throw new RangeError('MACD signalPeriod must be an integer greater than or equal to 1.');
  }
}

export const macdStrategy: StrategyPlugin<MacdStrategyDefinition> = {
  kind: 'macd',

  getWarmupBars(definition) {
    assertValidMacdPeriods(definition);
    const signalReadyIndex = definition.slowPeriod + definition.signalPeriod - 2;

    return definition.signalMode === 'histogram' ? signalReadyIndex : signalReadyIndex + 1;
  },

  generateSignals(candles, definition) {
    assertValidMacdPeriods(definition);
    const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');

    if (candles.length === 0) {
      return signals;
    }

    const closes = candles.map((candle) => candle.close);
    const fast = calculateEma(closes, definition.fastPeriod);
    const slow = calculateEma(closes, definition.slowPeriod);
    const macdStartIndex = definition.slowPeriod - 1;
    const macdLine: (number | null)[] = new Array<number | null>(candles.length).fill(null);
    const definedMacdValues: number[] = [];

    for (let i = macdStartIndex; i < candles.length; i += 1) {
      const fastValue = fast[i];
      const slowValue = slow[i];

      if (
        fastValue === null ||
        fastValue === undefined ||
        slowValue === null ||
        slowValue === undefined
      ) {
        continue;
      }
      const macdValue = fastValue - slowValue;

      macdLine[i] = macdValue;
      definedMacdValues.push(macdValue);
    }

    if (definedMacdValues.length < definition.signalPeriod) {
      return signals;
    }

    const signalValues = calculateEma(definedMacdValues, definition.signalPeriod);
    const signalLine: (number | null)[] = new Array<number | null>(candles.length).fill(null);

    for (let j = definition.signalPeriod - 1; j < signalValues.length; j += 1) {
      const signalValue = signalValues[j];

      if (signalValue !== null && signalValue !== undefined) {
        signalLine[macdStartIndex + j] = signalValue;
      }
    }

    const firstSignalIndex = definition.slowPeriod + definition.signalPeriod - 2;

    for (let i = firstSignalIndex; i < candles.length; i += 1) {
      const currMacd = macdLine[i];
      const currSignal = signalLine[i];

      if (
        currMacd === null ||
        currMacd === undefined ||
        currSignal === null ||
        currSignal === undefined
      ) {
        continue;
      }

      if (definition.signalMode === 'histogram') {
        if (currMacd > currSignal) {
          signals[i] = 'BUY';
        } else if (currMacd < currSignal) {
          signals[i] = 'SELL';
        }
        continue;
      }

      if (i === 0) {
        continue;
      }
      const prevMacd = macdLine[i - 1];
      const prevSignal = signalLine[i - 1];

      if (
        prevMacd === null ||
        prevMacd === undefined ||
        prevSignal === null ||
        prevSignal === undefined
      ) {
        continue;
      }

      if (prevMacd <= prevSignal && currMacd > currSignal) {
        signals[i] = 'BUY';
      } else if (prevMacd >= prevSignal && currMacd < currSignal) {
        signals[i] = 'SELL';
      }
    }

    return signals;
  },
};
