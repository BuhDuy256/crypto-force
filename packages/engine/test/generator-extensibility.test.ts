/**
 * Checks a third generator through the public Search and backtest interfaces.
 * Runs on Node.js with synthetic closed candles and the compiled Search artifact.
 * No service or component uses a test double.
 * Fault proof: removal of the public generator or registry exports made the cases fail.
 * Run: pnpm --filter @crypto-force/engine exec vitest run test/generator-extensibility.test.ts
 * Expected results: extensibility requirements in docs/UCs/quality-attributes.md.
 * The ten-rank fixture divides into ranges of three, three, and four ranks.
 */
import type { SearchEngineArtifactModule } from '@crypto-force/shared';
import { expect, it } from 'vitest';
import {
  createDefaultGeneratorRegistry,
  createSearchSpace,
  defaultGeneratorRegistry,
  GeneratorRegistry,
  StratifiedGenerator,
  runBacktest,
} from '../src/index';

const space = () =>
  createSearchSpace(
    {
      blocks: [
        {
          kind: 'rsi',
          parameters: {
            period: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
            oversold: [25],
            overbought: [75],
          },
        },
      ],
      voteMethods: ['majority'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    },
    'random',
  );

it('covers every rank once across unequal strata and then stays exhausted', () => {
  const generator = new StratifiedGenerator(space(), 42, 3);
  const candidates = [];

  for (let candidate = generator.next(); candidate; candidate = generator.next())
    candidates.push(candidate);
  expect(
    candidates.map((candidate) =>
      candidate.definition.kind === 'rsi' ? candidate.definition.period : null,
    ),
  ).toEqual([2, 5, 10, 3, 6, 11, 4, 7, 8, 9]);
  expect(candidates.map((candidate) => candidate.sequence)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  ]);
  expect(new Set(candidates.map((candidate) => candidate.identity)).size).toBe(10);
  expect(generator.next()).toBeNull();
  expect(generator.next()).toBeNull();
});

it('replays canonical identities with the same seed and changes rank order with another seed', () => {
  const first = new StratifiedGenerator(space(), 42, 3);
  const replay = new StratifiedGenerator(space(), 42, 3);
  const other = new StratifiedGenerator(space(), 43, 3);
  const original = Array.from({ length: 10 }, () => first.next());
  const repeated = Array.from({ length: 10 }, () => replay.next());

  expect(new Set([JSON.stringify(original), JSON.stringify(repeated)]).size).toBe(1);
  expect(original[0]?.identity).toBe(
    '{"allowShort":true,"kind":"rsi","overbought":75,"oversold":25,"period":2,"stopLossPercent":null,"takeProfitPercent":null}',
  );
  expect(other.next()?.definition).toMatchObject({ kind: 'rsi', period: 3 });
});

it('uses four strata by default and skips empty rank ranges', () => {
  const generator = new StratifiedGenerator(space(), 0);

  expect(Array.from({ length: 4 }, () => generator.next()?.definition)).toMatchObject([
    { period: 2 },
    { period: 4 },
    { period: 7 },
    { period: 9 },
  ]);
  const small = createSearchSpace(
    {
      blocks: [{ kind: 'rsi', parameters: { period: [2], oversold: [25], overbought: [75] } }],
      voteMethods: ['majority'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    },
    'random',
  );
  const sparse = new StratifiedGenerator(small, 42, 10);

  expect(sparse.next()).toMatchObject({ sequence: 1, definition: { period: 2 } });
  expect(sparse.next()).toBeNull();
});

it.each([-1, 1.5, NaN, Infinity])('rejects invalid seed %s', (seed) => {
  expect(() => new StratifiedGenerator(space(), seed)).toThrow(RangeError);
});
it.each([0, -1, 1.5, NaN, Infinity])('rejects invalid stratum count %s', (count) => {
  expect(() => new StratifiedGenerator(space(), 42, count)).toThrow(RangeError);
});

it('executes all generated candidates through backtest and the compiled artifact', async () => {
  const artifact = (await import(
    import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs')
  )) as SearchEngineArtifactModule;
  const candles = Array.from({ length: 600 }, (_, index) => {
    const close = 100 + 10 * Math.sin(index / 12);

    return {
      openTime: 1767225600000 + index * 3600000,
      open: close - 0.5,
      high: close + 1,
      low: close - 1.5,
      close,
      volume: 10,
      isClosed: true,
    };
  });
  const packed = Float64Array.from(
    candles.flatMap((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume]),
  );
  const generator = new StratifiedGenerator(space(), 42, 3);
  const config = {
    pair: 'BTCUSDT',
    timeframe: '1h',
    capitalUsd: 1000,
    feePercent: 0.1,
    slippageBps: 5,
    warmupCount: 11,
    maxCandles: 500000,
    maxMissingRatio: 0,
  } as const;
  let evaluated = 0;

  for (let candidate = generator.next(); candidate; candidate = generator.next()) {
    const direct = runBacktest({ candles, strategy: candidate.definition, config });
    const compiled = artifact.evaluateSearchCandidate({
      definition: candidate.definition,
      config,
      candles: packed,
    });

    expect(compiled.kind).toBe('success');

    if (compiled.kind !== 'success') throw new Error('The candidate evaluation failed.');
    expect(Number.isFinite(direct.summary.score)).toBe(true);
    expect(Number.isFinite(compiled.metrics.score)).toBe(true);
    expect(direct.summary.totalTrades).toBeGreaterThan(0);
    expect(compiled.metrics.totalTrades).toBeGreaterThan(0);
    expect(Number.isInteger(compiled.metrics.totalTrades)).toBe(true);
    evaluated += 1;
  }
  expect(evaluated).toBe(10);
});

it('registers, validates, and creates generators through GeneratorRegistry', () => {
  expect(defaultGeneratorRegistry.listIds()).toEqual(['random', 'domain_guided', 'stratified']);
  const created = defaultGeneratorRegistry.create('stratified', space(), 42);

  expect(created.id).toBe('stratified');
  expect(created.next()).toMatchObject({ sequence: 1 });

  const custom = createDefaultGeneratorRegistry().register({
    id: 'custom_stratified',
    version: '2.0.0',
    create: (s, seed) => new StratifiedGenerator(s, seed, 2),
  });

  expect(custom.require('custom_stratified').version).toBe('2.0.0');
  expect(custom.create('custom_stratified', space(), 7).next()).toMatchObject({ sequence: 1 });
  expect(() =>
    new GeneratorRegistry()
      .register({
        id: 'dup',
        version: '1.0.0',
        create: (s, seed) => new StratifiedGenerator(s, seed),
      })
      .register({
        id: 'dup',
        version: '1.0.0',
        create: (s, seed) => new StratifiedGenerator(s, seed),
      }),
  ).toThrow('Generator "dup" is already registered.');
  expect(() => custom.require('missing')).toThrow('Unknown generator "missing".');
});
