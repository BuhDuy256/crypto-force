// Checks the pure measurement helpers used by the Phase 5 convergence evidence.
// Runs in Node with no DOM and no I/O.
// Run: pnpm --filter @crypto-force/web exec vitest run test/utils/search-measurement.test.ts
// Expected values: the task file
// docs/build/feat/discovery/implementation/plan/task-37-crash-race-and-convergence-tests.md
// (nearest-rank p95 and the conservative clock endpoints).
// Mutation evidence: reports/task-37-crash-race-and-convergence-tests.md.
import { expect, it } from 'vitest';
import { latencyUpperBound, p95 } from '../../e2e/discovery/measurement';

it('uses nearest-rank p95', () => {
  expect(p95([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])).toBe(19);
});
it('keeps the conservative clock endpoints', () => {
  expect(
    latencyUpperBound({
      dbStartMs: 1000,
      browserEndMs: 1100,
      dbOffset: { low: -10, high: 10 },
      browserOffset: { low: -20, high: 20 },
    }),
  ).toBe(130);
});
it('rejects invalid samples', () => {
  expect(() => p95([])).toThrow();
  expect(() => p95([NaN])).toThrow();
  expect(() =>
    latencyUpperBound({
      dbStartMs: 1200,
      browserEndMs: 1000,
      dbOffset: { low: 0, high: 0 },
      browserOffset: { low: 0, high: 0 },
    }),
  ).toThrow();
});
