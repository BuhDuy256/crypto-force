// Downsampling helper for persisted Backtest chart series. Runs with at most
// `MAX_CHART_SERIES_POINTS` candles are kept verbatim; longer runs (such as 100,800 1m candles)
// are uniformly sampled while preserving the exact first and last points so chart rendering and
// PostgreSQL JSONB persistence stay fast without affecting engine calculations or trade rows.

const MAX_CHART_SERIES_POINTS = 1_000;

export function downsampleSeries<T>(
  items: readonly T[],
  maxPoints: number = MAX_CHART_SERIES_POINTS,
): T[] {
  if (items.length <= maxPoints || maxPoints < 2) {
    return [...items];
  }

  const sampled: T[] = [];
  const lastIndex = items.length - 1;
  const step = lastIndex / (maxPoints - 1);

  for (let index = 0; index < maxPoints; index += 1) {
    const sourceIndex = index === maxPoints - 1 ? lastIndex : Math.round(index * step);
    const item = items[sourceIndex];

    if (item !== undefined) {
      sampled.push(item);
    }
  }

  return sampled;
}
