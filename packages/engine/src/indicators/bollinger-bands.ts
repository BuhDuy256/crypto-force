import { calculateSma } from './moving-average';

export interface BollingerBandPoint {
  upper: number;
  middle: number;
  lower: number;
}

export function calculateBollingerBands(
  values: readonly number[],
  period: number,
  stdDevMultiplier: number,
): (BollingerBandPoint | null)[] {
  if (!Number.isInteger(period) || period < 2) {
    throw new RangeError('Bollinger Bands period must be an integer greater than or equal to 2.');
  }

  if (!Number.isFinite(stdDevMultiplier) || stdDevMultiplier <= 0) {
    throw new RangeError('Bollinger Bands stdDevMultiplier must be a finite positive number.');
  }

  const middleSeries = calculateSma(values, period);
  const result: (BollingerBandPoint | null)[] = new Array<BollingerBandPoint | null>(
    values.length,
  ).fill(null);

  for (let i = period - 1; i < values.length; i += 1) {
    const middle = middleSeries[i];

    if (middle === null || middle === undefined) {
      continue;
    }
    let varianceSum = 0;

    for (let j = i - period + 1; j <= i; j += 1) {
      const diff = (values[j] ?? 0) - middle;

      varianceSum += diff * diff;
    }
    const sigma = Math.sqrt(varianceSum / period);
    const offset = stdDevMultiplier * sigma;

    result[i] = {
      upper: middle + offset,
      middle,
      lower: middle - offset,
    };
  }

  return result;
}
