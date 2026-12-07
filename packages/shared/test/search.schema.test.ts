/**
 * Checks Search configuration, candidate validation, normalization, and default independence.
 * Environment: pure Vitest contract tests without external services or fakes.
 * Run: `pnpm --filter @crypto-force/shared test -- test/search.schema.test.ts`.
 * Expected results: docs/UCs/discovery.md (configuration and finite search domain),
 * docs/build/feat/discovery/implementation/plan/README.md (Phase 3 Decisions).
 */
import { describe, expect, it } from 'vitest';
import {
  createDefaultSearchConfiguration,
  searchCandidateSchema,
  searchConfigurationSchema,
  searchSeedSchema,
  searchSpaceSchema,
} from '../src/index';

const smallSpace = () => ({
  blocks: [
    {
      kind: 'ma_crossover',
      parameters: {
        fastPeriod: [10, 20],
        slowPeriod: [20],
        maType: ['sma'],
        signalMode: ['trend'],
      },
    },
  ],
  voteMethods: ['majority'],
  risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
});
const maGrid = (input: ReturnType<typeof smallSpace>) => {
  const block = input.blocks[0];

  if (!block) throw new Error('The MA test grid is missing.');

  return block;
};

describe('Search contracts', () => {
  it('validates candidate sequence, identity, and executable rules', () => {
    const definition = {
      kind: 'rsi',
      period: 14,
      oversold: 25,
      overbought: 75,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    };
    const candidate = { sequence: 1, identity: 'candidate-one', definition };

    expect(searchCandidateSchema.safeParse(candidate).success).toBe(true);

    for (const patch of [
      { sequence: 0 },
      { sequence: 1.5 },
      { sequence: Infinity },
      { sequence: 9007199254740992 },
      { identity: '' },
      { definition: { ...definition, period: 0 } },
    ])
      expect(searchCandidateSchema.safeParse({ ...candidate, ...patch }).success).toBe(false);
  });
  it('accepts both seed boundaries and rejects values outside the unsigned integer range', () => {
    expect(searchSeedSchema.safeParse(0).success).toBe(true);
    expect(searchSeedSchema.safeParse(4294967295).success).toBe(true);

    for (const value of [-1, 4294967296, 1.5, NaN, Infinity])
      expect(searchSeedSchema.safeParse(value).success).toBe(false);
  });
  it('accepts a grid with some excluded cross-parameter tuples', () => {
    expect(searchSpaceSchema.safeParse(smallSpace()).success).toBe(true);
  });
  it('rejects invalid scalar values, empty grids, duplicate blocks, and grids with no valid tuple', () => {
    for (const fastPeriod of [[0], [], [30], [1.5], [Infinity]]) {
      const input = smallSpace();

      maGrid(input).parameters.fastPeriod = fastPeriod;
      expect(searchSpaceSchema.safeParse(input).success).toBe(false);
    }
    const duplicate = smallSpace();

    duplicate.blocks.push(maGrid(duplicate));
    expect(searchSpaceSchema.safeParse(duplicate).success).toBe(false);
  });
  it('normalizes duplicate grid values and rejects more than twenty distinct values', () => {
    const input = smallSpace();

    maGrid(input).parameters.fastPeriod = [10, 10];
    expect(searchSpaceSchema.parse(input).blocks[0]?.parameters).toMatchObject({
      fastPeriod: [10],
    });
    maGrid(input).parameters.fastPeriod = Array.from({ length: 21 }, (_, index) => index + 1);
    expect(searchSpaceSchema.safeParse(input).success).toBe(false);
  });
  it('requires domain groups and at least one enabled integer stop condition', () => {
    const base = createDefaultSearchConfiguration(0);

    expect(searchConfigurationSchema.safeParse({ ...base, method: 'genetic' }).success).toBe(false);
    expect(
      searchConfigurationSchema.safeParse({ ...base, method: 'domain_guided', space: smallSpace() })
        .success,
    ).toBe(false);
    expect(
      searchConfigurationSchema.safeParse({
        ...base,
        stopConditions: { candidates: null, timeMinutes: null, stagnantRounds: null },
      }).success,
    ).toBe(false);
    expect(
      searchConfigurationSchema.safeParse({
        ...base,
        stopConditions: { candidates: 10.5, timeMinutes: null, stagnantRounds: null },
      }).success,
    ).toBe(false);
    expect(
      searchConfigurationSchema.safeParse({
        ...base,
        stopConditions: { candidates: 10, timeMinutes: 1440, stagnantRounds: 500 },
        topK: 100,
      }).success,
    ).toBe(true);

    for (const patch of [{ topK: 0 }, { topK: 101 }, { seed: -1 }])
      expect(searchConfigurationSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
  it('creates independent defaults from the approved grids and limits', () => {
    const first = createDefaultSearchConfiguration(0);

    expect(searchConfigurationSchema.parse(first)).toMatchObject({
      method: 'random',
      seed: 0,
      topK: 10,
      stopConditions: { candidates: 500, timeMinutes: 60, stagnantRounds: 50 },
    });
    expect(first.space.blocks.map((block) => block.kind)).toEqual([
      'ma_crossover',
      'rsi',
      'bollinger_bands',
      'support_resistance',
    ]);
    first.space.blocks.pop();
    expect(createDefaultSearchConfiguration(0).space.blocks).toHaveLength(4);
  });
});

describe('Search contract boundaries', () => {
  it('rejects unknown fields at every input level', () => {
    const base = createDefaultSearchConfiguration(0);
    const block = maGrid(smallSpace());

    for (const input of [
      { ...base, extra: true },
      { ...base, stopConditions: { ...base.stopConditions, extra: true } },
      { ...base, space: { ...base.space, extra: true } },
      { ...base, space: { ...base.space, risk: { ...base.space.risk, extra: true } } },
      { ...base, space: { ...base.space, blocks: [{ ...block, extra: true }] } },
      {
        ...base,
        space: {
          ...base.space,
          blocks: [{ ...block, parameters: { ...block.parameters, mode: ['trend'] } }],
        },
      },
    ])
      expect(searchConfigurationSchema.safeParse(input).success).toBe(false);
    expect(
      searchCandidateSchema.safeParse({
        sequence: 1,
        identity: 'one',
        definition: {
          kind: 'rsi',
          period: 14,
          oversold: 25,
          overbought: 75,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('normalizes numeric and enum axes without changing the display block order', () => {
    const base = createDefaultSearchConfiguration(0);

    base.space.voteMethods = ['weighted', 'majority', 'weighted'];
    const block = base.space.blocks[0];

    if (!block || block.kind !== 'ma_crossover') throw new Error('The MA test grid is missing.');
    block.parameters.fastPeriod = [20, 10, 20];
    block.parameters.maType = ['ema', 'sma', 'ema'];
    block.parameters.signalMode = ['crossover', 'trend'];
    const parsed = searchConfigurationSchema.parse(base);

    expect(searchConfigurationSchema.parse(parsed).space.voteMethods).toEqual([
      'majority',
      'weighted',
    ]);
    expect(searchConfigurationSchema.parse(parsed).space.blocks[0]).toEqual({
      kind: 'ma_crossover',
      parameters: {
        fastPeriod: [10, 20],
        slowPeriod: [20, 50, 200],
        maType: ['sma', 'ema'],
        signalMode: ['trend', 'crossover'],
      },
    });
    expect(parsed.space.blocks.map((entry) => entry.kind)).toEqual([
      'ma_crossover',
      'rsi',
      'bollinger_bands',
      'support_resistance',
    ]);
    const manyDuplicates = smallSpace();

    maGrid(manyDuplicates).parameters.fastPeriod = Array.from({ length: 30 }, () => 10);
    expect(searchSpaceSchema.parse(manyDuplicates).blocks[0]?.parameters).toMatchObject({
      fastPeriod: [10],
    });
  });

  it('checks every strategy grid and allows a partly valid RSI grid', () => {
    const base = createDefaultSearchConfiguration(0);
    const risk = { allowShort: true, stopLossPercent: null, takeProfitPercent: null };
    const validRsi = {
      kind: 'rsi',
      parameters: { period: [2, 500], oversold: [25, 80], overbought: [75] },
    };

    expect(
      searchSpaceSchema.safeParse({ blocks: [validRsi], voteMethods: ['majority'], risk }).success,
    ).toBe(true);
    const invalidBlocks = [
      { ...validRsi, parameters: { ...validRsi.parameters, oversold: [80] } },
      { ...validRsi, parameters: { ...validRsi.parameters, oversold: [0, 25] } },
      { ...validRsi, parameters: { ...validRsi.parameters, overbought: [100] } },
      { ...validRsi, parameters: { ...validRsi.parameters, period: [501] } },
      {
        kind: 'bollinger_bands',
        parameters: { period: [20], stdDevMultiplier: [0], mode: ['reversion'] },
      },
      {
        kind: 'bollinger_bands',
        parameters: { period: [20], stdDevMultiplier: [11], mode: ['breakout'] },
      },
      {
        kind: 'support_resistance',
        parameters: { lookback: [1], tolerancePercent: [0], mode: ['reversion'] },
      },
      {
        kind: 'support_resistance',
        parameters: { lookback: [20], tolerancePercent: [-1], mode: ['reversion'] },
      },
      {
        kind: 'support_resistance',
        parameters: { lookback: [20], tolerancePercent: [11], mode: ['breakout'] },
      },
      { kind: 'macd', parameters: {} },
    ];

    for (const block of invalidBlocks)
      expect(searchSpaceSchema.safeParse({ ...base.space, blocks: [block] }).success).toBe(false);
    expect(searchSpaceSchema.safeParse({ ...base.space, blocks: [] }).success).toBe(false);
    expect(searchSpaceSchema.safeParse({ ...base.space, voteMethods: [] }).success).toBe(false);
    expect(searchSpaceSchema.safeParse({ ...base.space, voteMethods: ['unknown'] }).success).toBe(
      false,
    );
  });

  it('validates risk boundaries and requires every configuration field', () => {
    const base = createDefaultSearchConfiguration(0);

    for (const risk of [
      { allowShort: true, stopLossPercent: 0, takeProfitPercent: null },
      { allowShort: true, stopLossPercent: 100, takeProfitPercent: null },
      { allowShort: true, stopLossPercent: null, takeProfitPercent: 0 },
      { allowShort: true, stopLossPercent: null, takeProfitPercent: Infinity },
      { stopLossPercent: null, takeProfitPercent: null },
    ])
      expect(searchSpaceSchema.safeParse({ ...base.space, risk }).success).toBe(false);
    expect(
      searchSpaceSchema.safeParse({
        ...base.space,
        risk: { allowShort: false, stopLossPercent: 99.9, takeProfitPercent: 150 },
      }).success,
    ).toBe(true);

    for (const field of ['method', 'seed', 'space', 'stopConditions', 'topK']) {
      expect(searchConfigurationSchema.safeParse({ ...base, [field]: undefined }).success).toBe(
        false,
      );
    }
    expect(() => createDefaultSearchConfiguration(-1)).toThrow();
  });

  it('checks stop boundaries and each domain group', () => {
    const base = createDefaultSearchConfiguration(4294967295);

    for (const stopConditions of [
      { candidates: 9, timeMinutes: null, stagnantRounds: null },
      { candidates: 10001, timeMinutes: null, stagnantRounds: null },
      { candidates: null, timeMinutes: 0, stagnantRounds: null },
      { candidates: null, timeMinutes: 1441, stagnantRounds: null },
      { candidates: null, timeMinutes: 1.5, stagnantRounds: null },
      { candidates: null, timeMinutes: null, stagnantRounds: 0 },
      { candidates: null, timeMinutes: null, stagnantRounds: 501 },
      { candidates: null, timeMinutes: null, stagnantRounds: 1.5 },
    ])
      expect(searchConfigurationSchema.safeParse({ ...base, stopConditions }).success).toBe(false);

    for (const stopConditions of [
      { candidates: 10000, timeMinutes: null, stagnantRounds: null },
      { candidates: null, timeMinutes: 1, stagnantRounds: null },
      { candidates: null, timeMinutes: null, stagnantRounds: 1 },
    ])
      expect(
        searchConfigurationSchema.safeParse({ ...base, stopConditions, topK: 1 }).success,
      ).toBe(true);

    for (const excluded of ['ma_crossover', 'rsi']) {
      const blocks = base.space.blocks.filter((block) => block.kind !== excluded);

      expect(
        searchConfigurationSchema.safeParse({
          ...base,
          method: 'domain_guided',
          space: { ...base.space, blocks },
        }).success,
      ).toBe(false);
    }

    for (const structure of ['bollinger_bands', 'support_resistance']) {
      const blocks = base.space.blocks.filter(
        (block) =>
          block.kind === 'ma_crossover' || block.kind === 'rsi' || block.kind === structure,
      );

      expect(
        searchConfigurationSchema.safeParse({
          ...base,
          method: 'domain_guided',
          space: { ...base.space, blocks },
        }).success,
      ).toBe(true);
    }
  });

  it('copies all approved defaults and detaches nested arrays and risk settings', () => {
    const first = createDefaultSearchConfiguration(0);

    expect(searchConfigurationSchema.parse(first).space).toEqual({
      blocks: [
        {
          kind: 'ma_crossover',
          parameters: {
            fastPeriod: [10, 20, 50],
            slowPeriod: [20, 50, 200],
            maType: ['sma', 'ema'],
            signalMode: ['trend', 'crossover'],
          },
        },
        {
          kind: 'rsi',
          parameters: { period: [14, 21], oversold: [20, 25, 30], overbought: [70, 75, 80] },
        },
        {
          kind: 'bollinger_bands',
          parameters: {
            period: [20, 30],
            stdDevMultiplier: [1.5, 2, 2.5],
            mode: ['reversion', 'breakout'],
          },
        },
        {
          kind: 'support_resistance',
          parameters: {
            lookback: [20, 50, 100],
            tolerancePercent: [0.25, 0.5, 1],
            mode: ['reversion', 'breakout'],
          },
        },
      ],
      voteMethods: ['majority', 'weighted'],
      risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
    });
    const second = createDefaultSearchConfiguration(0);
    const block = first.space.blocks[0];

    if (!block || block.kind !== 'ma_crossover') throw new Error('The MA test grid is missing.');
    block.parameters.fastPeriod.push(1);
    first.space.risk.allowShort = false;
    first.space.voteMethods.pop();
    expect(searchConfigurationSchema.parse(second).space.blocks[0]?.parameters).toMatchObject({
      fastPeriod: [10, 20, 50],
    });
    expect(searchConfigurationSchema.parse(second).space.risk.allowShort).toBe(true);
    expect(searchConfigurationSchema.parse(second).space.voteMethods).toEqual([
      'majority',
      'weighted',
    ]);
  });
});
