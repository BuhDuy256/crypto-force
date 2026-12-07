# Task 6: Index the Finite Search Space

Read this file to implement exact counts and indexed access without a full Cartesian candidate list.

**Type:** Code.

**Read first:**

- Global Constraints and Task protocol in `../README.md`, plus Phase 3 Decisions in `README.md`.
- `docs/architecture/15-search.md` and `docs/UCs/discovery.md` (Search space).
- `docs/conventions/code.md`, `docs/conventions/project-structure.md`, `docs/conventions/testware.md`, and `docs/testing/test-strategy.md` (Unit tests).
- `packages/shared/src/schemas/search.schema.ts` and `packages/shared/src/schemas/engine.schema.ts` (strategy definitions).
- `packages/engine/src/strategies/registry.ts` and the four built-in plugins (`getWarmupBars`).
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`, and `.agents/skills/asd-ste100/SKILL.md`.

**Files:** Create `packages/engine/src/search/types.ts`, `packages/engine/src/search/search-space.ts`, `packages/engine/src/search/canonical-identity.ts`, and `packages/engine/test/search-space.test.ts`. Change `packages/engine/src/index.ts` (Search exports only).

**Interfaces:** Export `SearchSpace`, `createSearchSpace(input: SearchSpaceInput, method: SearchMethod, registry?: StrategyRegistry): SearchSpace`, and `canonicalSearchIdentity(definition: ExecutableStrategyDefinition): string`.
`SearchSpace` has readonly `method: SearchMethod`, `size: bigint`, `excludedCount: bigint`, and `requiredWarmupBars: number`. Its `at(index: bigint): ExecutableStrategyDefinition` rejects indices outside `[0, size)`.

**STOP when:** Task protocol only.

**Forbidden:** Materialize full candidate combinations, change existing backtest/evaluation/combination code, or use floating-point counts.

- [x] **Step 1: Add the failing tests**

Add the Testware header and this test code. The tiny input has one excluded MA tuple.

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { canonicalSearchIdentity, createSearchSpace } from '../src/index';

const tiny = () => ({
  blocks: [
    { kind: 'ma_crossover' as const, parameters: { fastPeriod: [10, 20], slowPeriod: [20], maType: ['sma' as const], signalMode: ['trend' as const] } },
    { kind: 'rsi' as const, parameters: { period: [14], oversold: [25], overbought: [75] } },
  ],
  voteMethods: ['majority' as const, 'weighted' as const],
  risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
});

describe('Indexed Search space', () => {
  it('counts valid candidates, excluded candidates, and maximum warm-up', () => {
    const space = createSearchSpace(tiny(), 'random');
    expect(space.size).toBe(12n);
    expect(space.excludedCount).toBe(11n);
    expect(space.requiredWarmupBars).toBe(19);
    expect(space.at(0n)).toMatchObject({ kind: 'ma_crossover', fastPeriod: 10, slowPeriod: 20 });
    expect(space.at(1n)).toMatchObject({ kind: 'rsi', period: 14 });
    expect(space.at(2n)).toMatchObject({ kind: 'composite', voteMethod: 'majority', weights: [1, 1] });
    expect(space.at(3n)).toMatchObject({ kind: 'composite', voteMethod: 'weighted', weights: [0.1, 0.9] });
    expect(space.at(11n)).toMatchObject({ kind: 'composite', weights: [0.9, 0.1] });
    expect(() => space.at(-1n)).toThrow(RangeError);
    expect(() => space.at(12n)).toThrow(RangeError);
  });
  it('keeps weight ownership when blocks change order', () => {
    const space = createSearchSpace(tiny(), 'random');
    const definition = space.at(3n);
    if (definition.kind !== 'composite') throw new Error('The test requires a composite.');
    const reordered = { ...definition, blocks: [...definition.blocks].reverse(), weights: [...definition.weights].reverse() };
    expect(canonicalSearchIdentity(reordered)).toBe(canonicalSearchIdentity(definition));
    expect(canonicalSearchIdentity({ ...definition, weights: [1, 9] })).toBe(canonicalSearchIdentity(definition));
    expect(canonicalSearchIdentity({ ...definition, weights: [0.9, 0.1] })).not.toBe(canonicalSearchIdentity(definition));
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
    expect(space.size).toBe(12n);
    expect(space.at(0n)).toMatchObject({ fastPeriod: 10 });
  });
  it('indexes a large domain without enumerating candidate products', () => {
    const input = createDefaultSearchConfiguration(0).space;
    const numbers = (start: number) => Array.from({ length: 20 }, (_, index) => start + index);
    input.blocks = [
      { kind: 'ma_crossover', parameters: { fastPeriod: numbers(1), slowPeriod: numbers(21), maType: ['sma', 'ema'], signalMode: ['trend', 'crossover'] } },
      { kind: 'rsi', parameters: { period: numbers(2), oversold: numbers(1), overbought: numbers(71) } },
      { kind: 'bollinger_bands', parameters: { period: numbers(2), stdDevMultiplier: numbers(1).map((value) => value / 10), mode: ['reversion', 'breakout'] } },
      { kind: 'support_resistance', parameters: { lookback: numbers(2), tolerancePercent: numbers(1).map((value) => value / 10), mode: ['reversion', 'breakout'] } },
    ];
    const space = createSearchSpace(input, 'domain_guided');
    expect(space.size).toBe(697077760000000n);
    expect(space.excludedCount).toBe(0n);
    expect(space.requiredWarmupBars).toBe(40);
    expect(space.at(space.size - 1n).kind).toBe('composite');
  });
});
```

- [x] **Step 2: Check the red result**

Run `pnpm --filter @crypto-force/engine test -- test/search-space.test.ts`.
Expected: exit 1 because the Search space exports do not exist. Record the failure.

- [x] **Step 3: Implement indexed access**

Follow the Phase 3 Decisions exactly. Parse and detach input. Enumerate valid per-block variants only.
Get warm-up through the supplied registry or the existing default registry. Do not duplicate warm-up formulas.
Build subset/vote segments with bigint sizes. Count raw segments before tuple exclusion and subtract valid segment counts for `excludedCount`.
Use mixed-radix lookup inside each segment. Return a new definition at each access.
Keep full-block risk on single candidates and outer composite risk on composites. Composite blocks carry null stop loss and take profit.
Use normalized canonical JSON as the identity. Do not use names, rank, or completion time.
Export the new public functions and type from the package root.

- [x] **Step 4: Check and request review**

Run `pnpm --filter @crypto-force/engine test -- test/search-space.test.ts` and `pnpm --filter @crypto-force/engine typecheck`.
Run `pnpm exec eslint packages/engine/src/search packages/engine/src/index.ts packages/engine/test/search-space.test.ts`.
Run `pnpm exec prettier --check packages/engine/src/search packages/engine/src/index.ts packages/engine/test/search-space.test.ts`.
Run `pnpm check:exports`. Expected: only the unchanged export baseline in Global Constraints.
Run `graphify update .`. Expected: exit 0.
Request independent review through the orchestrator. Include the red result and inspect the implementation for product-space materialization.
The large-domain test proves indexed access and exact counts. It does not prove production throughput or memory limits.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol with `reports/task-06-index-search-space.md`.
