// Pure clock and percentile helpers for the Phase 5 convergence evidence.
// No I/O and no DOM: the runner feeds samples measured on the real system.
// Upper bound = latest possible render minus earliest possible start. A clock offset is
// runner time minus remote time, so an offset interval gives the most conservative endpoints.

export interface ClockOffset {
  /** Lowest plausible value of (runner clock - remote clock) in milliseconds. */
  low: number;
  /** Highest plausible value of (runner clock - remote clock) in milliseconds. */
  high: number;
}

export interface LatencyUpperBoundInput {
  dbStartMs: number;
  browserEndMs: number;
  dbOffset: ClockOffset;
  browserOffset: ClockOffset;
}

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) throw new Error(`${label} is not a finite number.`);
}

function assertOffset(offset: ClockOffset, label: string): void {
  assertFinite(offset.low, `${label}.low`);
  assertFinite(offset.high, `${label}.high`);

  if (offset.low > offset.high) throw new Error(`${label} has an inverted interval.`);
}

/** Nearest-rank p95: the sorted sample at ceil(0.95 * n) - 1. */
export function p95(values: readonly number[]): number {
  if (values.length === 0) throw new Error('The sample set is empty.');

  for (const value of values) assertFinite(value, 'A sample');
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.ceil(0.95 * sorted.length) - 1;
  const value = sorted[index];

  if (value === undefined) throw new Error('The p95 index is outside the sample set.');

  return value;
}

/** Latest possible render minus earliest possible start, in runner time. */
export function latencyUpperBound(input: LatencyUpperBoundInput): number {
  assertFinite(input.dbStartMs, 'dbStartMs');
  assertFinite(input.browserEndMs, 'browserEndMs');
  assertOffset(input.dbOffset, 'dbOffset');
  assertOffset(input.browserOffset, 'browserOffset');
  const earliestStart = input.dbStartMs + input.dbOffset.low;
  const latestRender = input.browserEndMs + input.browserOffset.high;
  const upperBound = latestRender - earliestStart;

  if (!Number.isFinite(upperBound)) throw new Error('The latency upper bound is not finite.');

  if (upperBound < 0) throw new Error('The latency upper bound is negative.');

  return upperBound;
}

/** Union of two offset intervals: the conservative interval that contains both. */
export function unionOffset(left: ClockOffset, right: ClockOffset): ClockOffset {
  assertOffset(left, 'left offset');
  assertOffset(right, 'right offset');

  return { low: Math.min(left.low, right.low), high: Math.max(left.high, right.high) };
}
