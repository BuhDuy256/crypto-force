/**
 * Checks full Backtest and Search summaries against a pinned artifact baseline.
 * Runs pure Engine entry points without a database or test doubles.
 * Run: pnpm --filter @crypto-force/engine exec vitest run test/search-summary-regression.test.ts
 * Expected values: fixtures/search-summary-regression.json, captured before the summary optimization.
 * Cases cover six strategies, composite votes, zero trades, warm-up, and bankruptcy.
 * Fault check: adding one to the artifact score failed all 19 metric cases.
 * Replacing validation codes with ENGINE_ERROR failed all three invalid-data cases.
 */
import type { EngineCandle } from '@crypto-force/shared';
import {
  engineBacktestConfigSchema,
  executableStrategyDefinitionSchema,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import { evaluateSearchCandidate } from '../src/artifact/entry';
import { runBacktest } from '../src/index';
import baseline from './fixtures/search-summary-regression.json';

function candlesFor(scenario: string): EngineCandle[] {
  return Array.from({ length: 600 }, (_, index) => {
    const close = 100 + 10 * Math.sin(index / 12);
    const candle = {
      openTime: 1767225600000 + index * 3_600_000,
      open: close - 0.5,
      high: close + 1,
      low: close - 1.5,
      close,
      volume: 10 + index,
      isClosed: true,
    };

    if (scenario === 'flat') return { ...candle, open: 100, high: 100, low: 100, close: 100 };

    if (scenario === 'bankruptcy' && index >= 300) {
      return { ...candle, open: 100000, high: 100001, low: 99999, close: 100000 };
    }

    return candle;
  });
}

function pack(candles: EngineCandle[]): Float64Array {
  return Float64Array.from(
    candles.flatMap((candle) => [
      candle.openTime,
      candle.open,
      candle.high,
      candle.low,
      candle.close,
      candle.volume,
    ]),
  );
}

describe('Search summary regression', () => {
  it.each(baseline.cases)('preserves pinned full and Search metrics for $name', (fixture) => {
    const candles = candlesFor(fixture.scenario);
    const definition = executableStrategyDefinitionSchema.parse(fixture.definition);
    const config = engineBacktestConfigSchema.parse(fixture.config);
    const full = runBacktest({ candles, strategy: definition, config });
    const result = evaluateSearchCandidate({ definition, config, candles: pack(candles) });

    expect(result.kind).toBe('success');

    if (result.kind !== 'success') throw new Error('The Search evaluation failed.');

    for (const metrics of [full.summary, result.metrics]) {
      expect(metrics.score).toBeCloseTo(fixture.expected.score, 10);
      expect(metrics.netReturnPercent).toBeCloseTo(fixture.expected.netReturnPercent, 10);
      expect(metrics.maxDrawdownPercent).toBeCloseTo(fixture.expected.maxDrawdownPercent, 10);
      expect(metrics.winRatePercent).toBeCloseTo(fixture.expected.winRatePercent, 10);
      expect(metrics.totalTrades).toBe(fixture.expected.totalTrades);

      if (fixture.expected.profitFactor === null) expect(metrics.profitFactor).toBeNull();
      else expect(metrics.profitFactor).toBeCloseTo(fixture.expected.profitFactor, 10);

      if (fixture.expected.sharpeRatio === null) expect(metrics.sharpeRatio).toBeNull();
      else expect(metrics.sharpeRatio).toBeCloseTo(fixture.expected.sharpeRatio, 10);
    }
  });

  it.each(['nonfinite', 'ohlc', 'order'])('rejects invalid candle data: %s', (fault) => {
    const fixture = baseline.cases[0];

    if (!fixture) throw new Error('The regression fixture is absent.');
    const candles = pack(candlesFor('wave'));

    if (fault === 'nonfinite') candles[61] = Infinity;

    if (fault === 'ohlc') candles[62] = 1;

    if (fault === 'order') candles[60] = 1767225600000;
    expect(
      evaluateSearchCandidate({ definition: fixture.definition, config: fixture.config, candles }),
    ).toMatchObject({ kind: 'failure', code: 'INVALID_MARKET_DATA' });
  });
});
