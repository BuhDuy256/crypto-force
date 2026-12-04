function rsiFromAverages(avgGain: number, avgLoss: number): number {
  if (avgGain === 0 && avgLoss === 0) {
    return 50;
  }

  if (avgLoss === 0) {
    return 100;
  }
  const rs = avgGain / avgLoss;

  return 100 - 100 / (1 + rs);
}

export function calculateRsi(values: readonly number[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period < 2) {
    throw new RangeError('RSI period must be an integer greater than or equal to 2.');
  }

  const result: (number | null)[] = new Array<number | null>(values.length).fill(null);

  if (values.length <= period) {
    return result;
  }

  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i += 1) {
    const delta = (values[i] ?? 0) - (values[i - 1] ?? 0);

    if (delta > 0) {
      gainSum += delta;
    } else if (delta < 0) {
      lossSum += -delta;
    }
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  result[period] = rsiFromAverages(avgGain, avgLoss);

  for (let i = period + 1; i < values.length; i += 1) {
    const delta = (values[i] ?? 0) - (values[i - 1] ?? 0);
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = rsiFromAverages(avgGain, avgLoss);
  }

  return result;
}
