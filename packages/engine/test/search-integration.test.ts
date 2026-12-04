/**
 * Checks seeded Search candidates through the public backtest boundary.
 * Runs pure engine code with closed synthetic candles and real strategy plugins.
 * The fixed generator checks extension through the public StrategyGenerator contract.
 * Fault checks: ordered ranks fail the golden order. HOLD-only RSI fails trade assertions.
 * Empty generated weights fail both composite executions at the backtest boundary.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-integration.test.ts
 * Expected results: Task 8 and Seeded Sampling in the Discovery implementation plan.
 */
import { describe, expect, it } from 'vitest';
import {
  canonicalSearchIdentity,
  createSearchSpace,
  DomainGuidedGenerator,
  RandomGenerator,
  runBacktest,
} from '../src/index';
import type { StrategyGenerator } from '../src/index';

const rsiSpace = () =>
  createSearchSpace(
    {
      blocks: [
        { kind: 'rsi', parameters: { period: [2, 3, 4], oversold: [25], overbought: [75] } },
      ],
      voteMethods: ['majority'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    },
    'random',
  );

function evaluateFirst(generator: StrategyGenerator) {
  const candidate = generator.next();

  if (!candidate) throw new Error('The test requires a candidate.');
  const candles = Array.from({ length: 80 }, (_, index) => {
    const price = 100 + (index % 10 < 5 ? index % 5 : 5 - (index % 5));

    return {
      openTime: index * 60000,
      open: price,
      high: price + 1,
      low: price - 1,
      close: price,
      volume: 10,
      isClosed: true,
    };
  });

  return runBacktest({
    candles,
    strategy: candidate.definition,
    config: {
      pair: 'BTCUSDT',
      timeframe: '1m',
      capitalUsd: 10000,
      feePercent: 0.1,
      slippageBps: 5,
      warmupCount: generator.space.requiredWarmupBars,
      maxCandles: 500000,
      maxMissingRatio: 0,
    },
  });
}

describe('Search core integration', () => {
  it('pins algorithm version one to the exact seeded RSI order', () => {
    const generator = new RandomGenerator(rsiSpace(), 42);
    const periods = [];

    for (let candidate = generator.next(); candidate; candidate = generator.next()) {
      if (candidate.definition.kind !== 'rsi') throw new Error('The test requires RSI.');
      periods.push(candidate.definition.period);
    }
    expect(periods).toEqual([2, 4, 3]);
    expect({ version: generator.version }).toEqual({ version: '1.0.0' });
  });
  it('feeds an added generator into the same backtest consumer', () => {
    const space = rsiSpace();
    let emitted = false;
    const additional: StrategyGenerator = {
      id: 'fixed_test_generator',
      version: '1.0.0',
      space,
      next() {
        if (emitted) return null;
        emitted = true;
        const definition = space.at(0n);

        return { sequence: 1, definition, identity: canonicalSearchIdentity(definition) };
      },
    };
    const result = evaluateFirst(additional);

    expect({ trades: result.summary.totalTrades > 0 }).toEqual({ trades: true });
    expect(Number.isFinite(result.summary.score)).toBe(true);
    expect({ warmup: result.warmupCount }).toEqual({ warmup: 4 });
    expect(additional.next()).toBeNull();
  });
  it('replays candidate and engine output with the same seed and inputs', () => {
    const first = evaluateFirst(new RandomGenerator(rsiSpace(), 42));
    const second = evaluateFirst(new RandomGenerator(rsiSpace(), 42));

    expect(new Set([JSON.stringify(first), JSON.stringify(second)]).size).toBe(1);
    expect({ trades: first.summary.totalTrades > 0 }).toEqual({ trades: true });
  });
  it.each(['majority', 'weighted'] as const)(
    'executes a generated %s composite with the common maximum warm-up',
    (voteMethod) => {
      const space = createSearchSpace(
        {
          blocks: [
            {
              kind: 'ma_crossover',
              parameters: {
                fastPeriod: [2],
                slowPeriod: [4],
                maType: ['sma'],
                signalMode: ['trend'],
              },
            },
            { kind: 'rsi', parameters: { period: [2], oversold: [25], overbought: [75] } },
            {
              kind: 'bollinger_bands',
              parameters: { period: [3], stdDevMultiplier: [1], mode: ['reversion'] },
            },
          ],
          voteMethods: [voteMethod],
          risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
        },
        'domain_guided',
      );
      const result = evaluateFirst(new DomainGuidedGenerator(space, 42));

      expect({ warmup: result.warmupCount, start: result.tradingStartTimeMs }).toEqual({
        warmup: 3,
        start: 180000,
      });
      expect({ trades: result.summary.totalTrades > 0 }).toEqual({ trades: true });
      expect(
        Object.values(result.summary)
          .filter((value) => typeof value === 'number')
          .every(Number.isFinite),
      ).toBe(true);
    },
  );
});
