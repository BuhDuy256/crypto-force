// Behaviour of chart series downsampling for Backtest run persistence: keeps small and medium
// series unchanged, caps large series (such as 100,800 1m candles) at 1,000 points,
// and preserves the exact first point, last point, and monotonic index order.
// Tests run purely in memory with synthetic arrays and no I/O.
//
// How these tests run: `pnpm --filter @crypto-force/worker test -- test/services/chart-series.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-44b-optimize-backtest-isolation-and-throughput.md`.
import { describe, expect, it } from 'vitest';
import { downsampleSeries } from '../../src/services/chart-series';

function sample<T>(items: readonly T[], maxPoints?: number): T[] {
  return downsampleSeries(items, maxPoints);
}

describe('downsampleSeries', () => {
  it('returns the original items unchanged when length is at or below maxPoints', () => {
    const items = Array.from({ length: 10 }, (_, index) => ({ index }));

    const result = sample(items, 10);

    expect(result).toHaveLength(10);
    expect(result[0]).toEqual({ index: 0 });
    expect(result.at(-1)).toEqual({ index: 9 });
  });

  it('caps a 100,800-point series to 1,000 points while preserving endpoints and order', () => {
    const items = Array.from({ length: 100_800 }, (_, index) => ({ timeSec: index * 60 }));

    const result = sample(items);

    expect(result).toHaveLength(1_000);
    expect(result[0]).toEqual({ timeSec: 0 });
    expect(result.at(-1)).toEqual({ timeSec: 100_799 * 60 });
    const strictlyIncreasing = result.every(
      (point, index) => index === 0 || point.timeSec > (result[index - 1]?.timeSec ?? -1),
    );
    expect(strictlyIncreasing).toBe(true);
  });
});
