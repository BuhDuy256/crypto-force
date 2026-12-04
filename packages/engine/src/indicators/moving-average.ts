export function calculateSma(values: readonly number[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError('SMA period must be an integer greater than or equal to 1.');
  }

  const result: (number | null)[] = new Array<number | null>(values.length).fill(null);

  if (values.length < period) {
    return result;
  }

  let windowSum = 0;

  for (let i = 0; i < values.length; i += 1) {
    const current = values[i] ?? 0;

    windowSum += current;

    if (i >= period) {
      windowSum -= values[i - period] ?? 0;

      // Periodic recalibration avoids cumulative float64 drift on long series.
      if ((i & 1023) === 0) {
        let exact = 0;

        for (let j = i - period + 1; j <= i; j += 1) {
          exact += values[j] ?? 0;
        }
        windowSum = exact;
      }
    }

    if (i >= period - 1) {
      result[i] = windowSum / period;
    }
  }

  return result;
}

export function calculateEma(values: readonly number[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError('EMA period must be an integer greater than or equal to 1.');
  }

  const result: (number | null)[] = new Array<number | null>(values.length).fill(null);

  if (values.length < period) {
    return result;
  }

  let seedSum = 0;

  for (let i = 0; i < period; i += 1) {
    seedSum += values[i] ?? 0;
  }

  let ema = seedSum / period;

  result[period - 1] = ema;

  const multiplier = 2 / (period + 1);

  for (let i = period; i < values.length; i += 1) {
    const current = values[i] ?? 0;

    ema = current * multiplier + ema * (1 - multiplier);
    result[i] = ema;
  }

  return result;
}
