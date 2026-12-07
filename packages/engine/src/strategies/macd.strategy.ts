import {
  macdStrategySchema,
  type EngineSignal,
  type MacdStrategyDefinition,
} from '@crypto-force/shared';
import { calculateEma } from '../indicators/moving-average';
import type { StrategyPlugin, StrategySignalExplanation } from './types';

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

function computeMacdSeries(
  closes: readonly number[],
  definition: MacdStrategyDefinition,
): { macdLine: (number | null)[]; signalLine: (number | null)[] } {
  const macdLine: (number | null)[] = new Array<number | null>(closes.length).fill(null);
  const signalLine: (number | null)[] = new Array<number | null>(closes.length).fill(null);

  if (closes.length === 0) {
    return { macdLine, signalLine };
  }

  const fast = calculateEma(closes, definition.fastPeriod);
  const slow = calculateEma(closes, definition.slowPeriod);
  const macdStartIndex = definition.slowPeriod - 1;
  const definedMacdValues: number[] = [];

  for (let i = macdStartIndex; i < closes.length; i += 1) {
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
    return { macdLine, signalLine };
  }

  const signalValues = calculateEma(definedMacdValues, definition.signalPeriod);

  for (let j = definition.signalPeriod - 1; j < signalValues.length; j += 1) {
    const signalValue = signalValues[j];

    if (signalValue !== null && signalValue !== undefined) {
      signalLine[macdStartIndex + j] = signalValue;
    }
  }

  return { macdLine, signalLine };
}

export const macdStrategy: StrategyPlugin<MacdStrategyDefinition> = {
  kind: 'macd',
  definitionSchema: macdStrategySchema,
  searchParameterOrder: ['fastPeriod', 'slowPeriod', 'signalPeriod', 'signalMode'],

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
    const { macdLine, signalLine } = computeMacdSeries(closes, definition);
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

  explainSignals(candles, definition) {
    assertValidMacdPeriods(definition);
    const closes = candles.map((candle) => candle.close);
    const { macdLine, signalLine } = computeMacdSeries(closes, definition);
    const signals = this.generateSignals(candles, definition);

    return signals.map((signal, index): StrategySignalExplanation | null => {
      if (signal === 'HOLD') return null;

      const macdVal = macdLine[index] ?? null;
      const signalVal = signalLine[index] ?? null;
      const histogram = macdVal !== null && signalVal !== null ? macdVal - signalVal : null;
      const verb =
        definition.signalMode === 'histogram'
          ? signal === 'BUY'
            ? 'above'
            : 'below'
          : signal === 'BUY'
            ? 'crossed above'
            : 'crossed below';

      return {
        signal,
        reason: `MACD(${definition.fastPeriod},${definition.slowPeriod},${definition.signalPeriod}) ${verb} signal`,
        indicators: {
          macd: macdVal,
          signalLine: signalVal,
          histogram,
        },
      };
    });
  },
};
