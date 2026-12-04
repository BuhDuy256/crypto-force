/**
 * Checks seeded replay, unique finite streams, domain groups, and bigint rank access.
 * Runs pure engine code with real indexed spaces and one synthetic SearchSpace.
 * The synthetic space records ranks only. It does not prove definition uniqueness.
 * Fault check: forcing rank zero failed rank uniqueness with 1 unique rank instead of 10.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-generators.test.ts
 * Expected results: Phase 3 Seeded Sampling and Task 7 in the Discovery implementation plan.
 */
import { describe, expect, it } from 'vitest';
import {
  createDefaultSearchConfiguration,
  executableStrategyDefinitionSchema,
} from '@crypto-force/shared';
import { createSearchSpace, DomainGuidedGenerator, RandomGenerator } from '../src/index';
import type { SearchSpace, StrategyGenerator } from '../src/index';

function drain(generator: StrategyGenerator) {
  const candidates = [];

  for (let candidate = generator.next(); candidate; candidate = generator.next())
    candidates.push(candidate);

  return candidates;
}

const threeRsi = () => ({
  blocks: [
    { kind: 'rsi' as const, parameters: { period: [2, 3, 4], oversold: [25], overbought: [75] } },
  ],
  voteMethods: ['majority' as const],
  risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
});

function expectedRsiStream() {
  return [2, 4, 3].map((period, index) => ({
    sequence: index + 1,
    identity: `{"allowShort":true,"kind":"rsi","overbought":75,"oversold":25,"period":${period},"stopLossPercent":null,"takeProfitPercent":null}`,
    definition: {
      kind: 'rsi',
      period,
      oversold: 25,
      overbought: 75,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
  }));
}

describe('Seeded Search generators', () => {
  it('replays the complete finite stream and stays exhausted', () => {
    const first = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);
    const second = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);
    const candidates = drain(first);

    expect(drain(second)).toEqual(expectedRsiStream());
    expect([...candidates]).toEqual(expectedRsiStream());
    expect(candidates.map((candidate) => candidate.sequence)).toEqual([1, 2, 3]);
    expect(candidates.map((candidate) => candidate.definition.kind)).toEqual(['rsi', 'rsi', 'rsi']);
    expect(
      candidates.map(({ definition }) => (definition.kind === 'rsi' ? definition.period : null)),
    ).toEqual([2, 4, 3]);
    expect(new Set(candidates.map((candidate) => candidate.identity)).size).toBe(3);
    expect(first.next()).toBeNull();
    expect(first.next()).toBeNull();
    const interleavedA = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);
    const interleavedB = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);

    for (const candidate of expectedRsiStream()) {
      expect(interleavedA.next()).toEqual(candidate);
      expect(interleavedB.next()).toEqual(candidate);
    }
    expect(interleavedA.next()).toBeNull();
    expect(interleavedB.next()).toBeNull();
    expect({ id: first.id, version: first.version }).toEqual({ id: 'random', version: '1.0.0' });
  });
  it('rejects invalid seeds and a mismatched space method', () => {
    for (const seed of [-1, 4294967296, 0.5, NaN, Infinity]) {
      expect(() => new RandomGenerator(createSearchSpace(threeRsi(), 'random'), seed)).toThrow(
        expect.objectContaining({ name: 'ZodError' }),
      );
    }
    expect(() => new DomainGuidedGenerator(createSearchSpace(threeRsi(), 'random'), 0)).toThrow(
      new RangeError('Search space method must match the generator ID.'),
    );
    const domainSpace = createSearchSpace(
      createDefaultSearchConfiguration(0).space,
      'domain_guided',
    );

    expect(() => new RandomGenerator(domainSpace, 0)).toThrow(
      new RangeError('Search space method must match the generator ID.'),
    );
    expect(() => new DomainGuidedGenerator(domainSpace, -1)).toThrow(
      expect.objectContaining({ name: 'ZodError' }),
    );
  });
  it('normalizes equivalent input order and duplicate grid values', () => {
    const input = threeRsi();
    const firstBlock = input.blocks[0];

    if (!firstBlock) throw new Error('The test requires an RSI grid.');
    firstBlock.parameters.period = [4, 2, 3, 2];
    expect(drain(new RandomGenerator(createSearchSpace(input, 'random'), 42))).toEqual(
      expectedRsiStream(),
    );
  });
  it('changes order for fixed different seeds while retaining the same domain', () => {
    const a = drain(new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 1));
    const b = drain(new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42));

    expect(
      a.map(({ definition }) => (definition.kind === 'rsi' ? definition.period : null)),
    ).toEqual([3, 4, 2]);
    expect(
      b.map(({ definition }) => (definition.kind === 'rsi' ? definition.period : null)),
    ).toEqual([2, 4, 3]);
    expect(
      a.map(({ definition }) => (definition.kind === 'rsi' ? definition.period : null)).sort(),
    ).toEqual([2, 3, 4]);
    expect(
      b.map(({ definition }) => (definition.kind === 'rsi' ? definition.period : null)).sort(),
    ).toEqual([2, 3, 4]);
  });
  it('emits only the three permitted domain group subsets', () => {
    const input = createDefaultSearchConfiguration(0).space;

    input.blocks = [
      {
        kind: 'ma_crossover',
        parameters: { fastPeriod: [10], slowPeriod: [20], maType: ['sma'], signalMode: ['trend'] },
      },
      { kind: 'rsi', parameters: { period: [14], oversold: [25], overbought: [75] } },
      {
        kind: 'bollinger_bands',
        parameters: { period: [20], stdDevMultiplier: [2], mode: ['reversion'] },
      },
      {
        kind: 'support_resistance',
        parameters: { lookback: [20], tolerancePercent: [0.5], mode: ['reversion'] },
      },
    ];
    input.voteMethods = ['majority'];
    const generator = new DomainGuidedGenerator(createSearchSpace(input, 'domain_guided'), 0);
    const stream = drain(generator);
    const replay = drain(new DomainGuidedGenerator(createSearchSpace(input, 'domain_guided'), 0));

    expect(
      replay.map(({ definition }) =>
        definition.kind === 'composite'
          ? definition.blocks.map((block) => block.kind).join(',')
          : null,
      ),
    ).toEqual([
      'bollinger_bands,ma_crossover,rsi,support_resistance',
      'ma_crossover,rsi,support_resistance',
      'bollinger_bands,ma_crossover,rsi',
    ]);
    expect([...stream]).toHaveLength(3);
    expect(new Set(stream.map((candidate) => candidate.identity)).size).toBe(3);
    expect(generator.next()).toBeNull();
    expect({ id: generator.id, version: generator.version }).toEqual({
      id: 'domain_guided',
      version: '1.0.0',
    });

    for (const { definition } of stream) {
      expect({ valid: executableStrategyDefinitionSchema.safeParse(definition).success }).toEqual({
        valid: true,
      });
    }
    expect(
      stream.map(({ definition }) => {
        if (definition.kind !== 'composite') throw new Error('Domain-guided must emit composites.');

        return definition.blocks
          .map((block) => block.kind)
          .sort()
          .join(',');
      }),
    ).toEqual([
      'bollinger_bands,ma_crossover,rsi,support_resistance',
      'ma_crossover,rsi,support_resistance',
      'bollinger_bands,ma_crossover,rsi',
    ]);
  });
  it('samples bigint ranks without scanning a huge space', () => {
    const seen: bigint[] = [];
    const space: SearchSpace = {
      method: 'random',
      size: 1000000000000000000000000000000n,
      excludedCount: 0n,
      requiredWarmupBars: 14,
      at(index) {
        seen.push(index);

        return {
          kind: 'rsi',
          period: 14,
          oversold: 25,
          overbought: 75,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        };
      },
    };
    const generator = new RandomGenerator(space, 4294967295);

    for (let index = 0; index < 10; index += 1) expect(generator.next()).not.toBeNull();
    expect(seen).toHaveLength(10);
    expect(new Set(seen).size).toBe(10);
    expect(seen.slice(0, 2)).toEqual([
      252696501673885026626556520708n,
      315997136781249076851952395262n,
    ]);
    expect(seen.every((rank) => rank >= 0n && rank < 1000000000000000000000000000000n)).toBe(true);
    expect(seen.some((rank) => rank > 18446744073709551615n)).toBe(true);
  });
});
