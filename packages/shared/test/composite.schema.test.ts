// Checks the composite input contract that the Composite Builder sends to the API.
// Runs in Node with Vitest. Run with `pnpm --filter @crypto-force/shared test`.
// The 2 to 4 distinct blocks, one weight per block, 0 to 1 weight range, Weighted positive total,
// Majority zero total, and strict-field rules come from the Interfaces in
// docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-10-composite-contracts-and-stubs.md.
// The supported block list and the save normalization decision come from the Composite Builder
// scope in docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md.
import { expect, test } from 'vitest';
import {
  compositeInputSchema,
  toCompositeStrategyDefinition,
} from '../src/schemas/composite.schema';

test('maps Builder blocks to executable definitions with explicit parameters', () => {
  const definitionOf = () =>
    toCompositeStrategyDefinition({
      blocks: ['MA', 'Support / Resistance'],
      voteMethod: 'weighted',
      weights: [0.6, 0.4],
    });
  expect(definitionOf().blocks.map((block) => block.kind)).toEqual([
    'ma_crossover',
    'support_resistance',
  ]);
  expect(definitionOf().blocks[0]).toMatchObject({
    maType: 'sma',
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'trend',
  });
  expect(definitionOf().blocks[1]).toMatchObject({
    lookback: 20,
    tolerancePercent: 0.5,
    mode: 'reversion',
  });
  expect(definitionOf().weights).toEqual([0.6, 0.4]);
  expect(definitionOf().voteMethod).toBe('weighted');
});

test('requires supported distinct blocks and positive weighted total', () => {
  const input = { blocks: ['MA', 'RSI'], voteMethod: 'weighted', weights: [0.4, 0.3] };
  expect(compositeInputSchema.safeParse(input).success).toBe(true);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA', 'MA'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, blocks: ['MA', 'SMC'] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [0, 0] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [1] }).success).toBe(false);
});

test('rejects unknown fields and accepts a zero total for Majority vote', () => {
  const input = { blocks: ['MA', 'RSI'], voteMethod: 'majority', weights: [0, 0] };
  expect(compositeInputSchema.safeParse(input).success).toBe(true);
  expect(compositeInputSchema.safeParse({ ...input, votes: 2 }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [1.1, 0] }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, weights: [0.5] }).success).toBe(false);
});

test('accepts an optional positive expectedRevision on composite edits', () => {
  const input = { blocks: ['MA', 'RSI'], voteMethod: 'weighted', weights: [0.4, 0.3] };
  expect(compositeInputSchema.safeParse({ ...input, expectedRevision: 3 }).success).toBe(true);
  expect(compositeInputSchema.safeParse({ ...input, expectedRevision: 0 }).success).toBe(false);
  expect(compositeInputSchema.safeParse({ ...input, expectedRevision: 1.5 }).success).toBe(false);
});
