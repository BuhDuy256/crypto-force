/**
 * Check indexed Search counts, ordering, identity, and detached data in a pure Node environment.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-space.test.ts.
 * Fault check: ignoring the supplied registry made the warm-up assertion fail: 19 instead of 123.
 * Expected results: docs/build/feat/discovery/implementation/plan/task-06-index-search-space.md.
 */
import { describe, expect, it } from 'vitest';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { canonicalSearchIdentity, createSearchSpace, StrategyRegistry } from '../src/index';

const tiny = () => ({
  blocks: [
    {
      kind: 'ma_crossover' as const,
      parameters: {
        fastPeriod: [10, 20],
        slowPeriod: [20],
        maType: ['sma' as const],
        signalMode: ['trend' as const],
      },
    },
    { kind: 'rsi' as const, parameters: { period: [14], oversold: [25], overbought: [75] } },
  ],
  voteMethods: ['majority' as const, 'weighted' as const],
  risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
});

describe('Indexed Search space', () => {
  it('rejects missing domain groups and unknown methods at construction', () => {
    expect(() => createSearchSpace(tiny(), 'domain_guided')).toThrow();
    expect(() => {
      Reflect.apply(createSearchSpace, undefined, [tiny(), 'genetic']);
    }).toThrow();
  });
  it('uses registry warm-up and keeps risk and nested outputs detached', () => {
    const registry = new StrategyRegistry()
      .register({ kind: 'ma_crossover', getWarmupBars: () => 123, generateSignals: () => [] })
      .register({ kind: 'rsi', getWarmupBars: () => 17, generateSignals: () => [] });
    const input = tiny();

    input.risk = { allowShort: false, stopLossPercent: null, takeProfitPercent: null };
    const space = createSearchSpace(input, 'random', registry);

    input.risk.allowShort = true;
    input.voteMethods.pop();
    const definition = space.at(3n);

    expect({ warmup: space.requiredWarmupBars }).toEqual({ warmup: 123 });
    expect(space.at(0n)).toMatchObject({ allowShort: false });

    if (definition.kind !== 'composite') throw new Error('The test requires a composite.');
    definition.weights[0] = 100;
    definition.blocks.pop();
    expect(space.at(3n)).toMatchObject({
      weights: [0.1, 0.9],
      blocks: [{ allowShort: false }, { allowShort: false }],
    });
  });
  it('counts valid candidates, excluded candidates, and maximum warm-up', () => {
    const space = createSearchSpace(tiny(), 'random');

    expect({ size: space.size }).toEqual({ size: 12n });
    expect({ excluded: space.excludedCount }).toEqual({ excluded: 11n });
    expect({ warmup: space.requiredWarmupBars }).toEqual({ warmup: 19 });
    expect(space.at(0n)).toMatchObject({ kind: 'ma_crossover', fastPeriod: 10, slowPeriod: 20 });
    expect(space.at(1n)).toMatchObject({ kind: 'rsi', period: 14 });
    expect(space.at(2n)).toMatchObject({
      kind: 'composite',
      voteMethod: 'majority',
      weights: [1, 1],
    });
    expect(space.at(3n)).toMatchObject({
      kind: 'composite',
      voteMethod: 'weighted',
      weights: [0.1, 0.9],
    });
    expect(space.at(11n)).toMatchObject({ kind: 'composite', weights: [0.9, 0.1] });
    expect(() => space.at(-1n)).toThrow(RangeError);
    expect(() => space.at(12n)).toThrow(RangeError);
  });
  it('keeps weight ownership when blocks change order', () => {
    const space = createSearchSpace(tiny(), 'random');
    const definition = space.at(3n);

    if (definition.kind !== 'composite') throw new Error('The test requires a composite.');
    const reordered = {
      ...definition,
      blocks: [...definition.blocks].reverse(),
      weights: [...definition.weights].reverse(),
    };
    const expected =
      '{"blocks":[{"allowShort":true,"fastPeriod":10,"kind":"ma_crossover","maType":"sma","signalMode":"trend","slowPeriod":20,"stopLossPercent":null,"takeProfitPercent":null},{"allowShort":true,"kind":"rsi","overbought":75,"oversold":25,"period":14,"stopLossPercent":null,"takeProfitPercent":null}],"kind":"composite","stopLossPercent":null,"takeProfitPercent":null,"voteMethod":"weighted","weights":[0.1,0.9]}';

    expect(canonicalSearchIdentity(definition)).toBe(expected);
    expect(canonicalSearchIdentity(reordered)).toBe(expected);
    expect(canonicalSearchIdentity({ ...definition, weights: [1, 9] })).toBe(expected);
    expect(canonicalSearchIdentity({ ...definition, weights: [0.9, 0.1] })).not.toBe(expected);
  });
  it('normalizes decimal scales, overflowing sums, majority weights, and schema defaults', () => {
    const definition = {
      kind: 'composite' as const,
      voteMethod: 'weighted' as const,
      blocks: [
        {
          kind: 'bollinger_bands' as const,
          period: 20,
          stdDevMultiplier: 2,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        {
          kind: 'rsi' as const,
          period: 14,
          oversold: 25,
          overbought: 75,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      ],
      weights: [0.1, 0.9],
      stopLossPercent: 5,
      takeProfitPercent: 10,
    };
    const expected =
      '{"blocks":[{"allowShort":true,"kind":"bollinger_bands","mode":"reversion","period":20,"stdDevMultiplier":2,"stopLossPercent":null,"takeProfitPercent":null},{"allowShort":true,"kind":"rsi","overbought":75,"oversold":25,"period":14,"stopLossPercent":null,"takeProfitPercent":null}],"kind":"composite","stopLossPercent":5,"takeProfitPercent":10,"voteMethod":"weighted","weights":[0.1,0.9]}';

    for (const weights of [
      [0.1, 0.9],
      [0.01, 0.09],
      [1, 9],
      [1e307, 9e307],
    ]) {
      expect(Reflect.apply(canonicalSearchIdentity, undefined, [{ ...definition, weights }])).toBe(
        expected,
      );
    }
    expect(
      Reflect.apply(canonicalSearchIdentity, undefined, [
        { ...definition, weights: [1e308, 1e308] },
      ]),
    ).toBe(expected.replace('[0.1,0.9]', '[0.5,0.5]'));
    expect(
      Reflect.apply(canonicalSearchIdentity, undefined, [
        { ...definition, voteMethod: 'majority', weights: [0, 100] },
      ]),
    ).toBe(expected.replace('weighted', 'majority').replace('[0.1,0.9]', '[1,1]'));
  });
  it('detaches source arrays and returned definitions', () => {
    const input = tiny();
    const space = createSearchSpace(input, 'random');
    const firstBlock = input.blocks[0];

    if (firstBlock?.kind !== 'ma_crossover') throw new Error('The test requires an MA grid.');
    firstBlock.parameters.fastPeriod.push(15);
    firstBlock.parameters.slowPeriod[0] = 200;
    input.blocks.pop();
    const definition = space.at(0n);

    if (definition.kind !== 'ma_crossover') throw new Error('The test requires MA.');
    definition.fastPeriod = 999;
    expect({ size: space.size }).toEqual({ size: 12n });
    expect(space.at(0n)).toMatchObject({ fastPeriod: 10 });
  });
  it('indexes a large domain without enumerating candidate products', () => {
    const input = createDefaultSearchConfiguration(0).space;
    const numbers = (start: number) => Array.from({ length: 20 }, (_, index) => start + index);

    input.blocks = [
      {
        kind: 'ma_crossover',
        parameters: {
          fastPeriod: numbers(1),
          slowPeriod: numbers(21),
          maType: ['sma', 'ema'],
          signalMode: ['trend', 'crossover'],
        },
      },
      {
        kind: 'rsi',
        parameters: { period: numbers(2), oversold: numbers(1), overbought: numbers(71) },
      },
      {
        kind: 'bollinger_bands',
        parameters: {
          period: numbers(2),
          stdDevMultiplier: numbers(1).map((value) => value / 10),
          mode: ['reversion', 'breakout'],
        },
      },
      {
        kind: 'support_resistance',
        parameters: {
          lookback: numbers(2),
          tolerancePercent: numbers(1).map((value) => value / 10),
          mode: ['reversion', 'breakout'],
        },
      },
    ];
    const space = createSearchSpace(input, 'domain_guided');

    expect({ size: space.size }).toEqual({ size: 697077760000000n });
    expect({ excluded: space.excludedCount }).toEqual({ excluded: 0n });
    expect({ warmup: space.requiredWarmupBars }).toEqual({ warmup: 40 });
    expect(space.at(space.size - 1n).kind).toBe('composite');
  });
});
