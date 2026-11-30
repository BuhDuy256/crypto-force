// Checks the composite input contract that the Composite Builder sends to the API.
// Runs in Node with Vitest. Run with `pnpm --filter @crypto-force/shared test`.
// The 2 to 4 distinct blocks, one weight per block, 0 to 1 weight range, Weighted positive total,
// Majority zero total, and strict-field rules come from the Interfaces in
// docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-10-composite-contracts-and-stubs.md.
// The supported block list and the save normalization decision come from the Composite Builder
// scope in docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md.
import { expect, test } from 'vitest';
import { compositeInputSchema } from './composite.schema';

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
