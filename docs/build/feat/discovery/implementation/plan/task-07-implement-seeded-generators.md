# Task 7: Implement Seeded Generators

Read this file to implement non-repeating Random and Domain-guided generators.

**Type:** Code.

**Read first:**

- Global Constraints and Task protocol in `../README.md`, plus Phase 3 Decisions in `README.md`.
- `docs/architecture/15-search.md` and `docs/UCs/discovery.md` (generation and reproducibility).
- `docs/conventions/code.md`, `docs/conventions/project-structure.md`, `docs/conventions/testware.md`, and `docs/testing/test-strategy.md` (Unit tests).
- `packages/engine/src/search/types.ts`, `packages/engine/src/search/search-space.ts`, and `packages/shared/src/schemas/search.schema.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`, and `.agents/skills/asd-ste100/SKILL.md`.

**Files:** Create `packages/engine/src/search/seeded-generator.ts`, `packages/engine/src/search/random-generator.ts`, `packages/engine/src/search/domain-guided-generator.ts`, and `packages/engine/test/search-generators.test.ts`. Change `packages/engine/src/search/types.ts` and `packages/engine/src/index.ts` (generator exports).

**Interfaces:** Export `StrategyGenerator`, `RandomGenerator`, and `DomainGuidedGenerator` from the package root.
`StrategyGenerator` has readonly `id: string`, `version: string`, and `space: SearchSpace`, plus `next(): SearchCandidate | null`.
Both classes take `(space: SearchSpace, seed: number)`. IDs are `random` and `domain_guided`. Initial algorithm version is `1.0.0`.
Each class rejects a space with the other method. The internal `createSeededGenerator(space, seed, id, version): StrategyGenerator` supplies their shared mechanism.

**STOP when:** Task protocol only.

**Forbidden:** Use `Math.random`, current time, I/O, score feedback, or duplicate-rejection sampling. Change backtest, evaluation, or ranking production code.

- [x] **Step 1: Add the failing tests**

Add the Testware header and this test code. Each test constructs fresh state.

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultSearchConfiguration, executableStrategyDefinitionSchema } from '@crypto-force/shared';
import { createSearchSpace, DomainGuidedGenerator, RandomGenerator } from '../src/index';
import type { SearchSpace, StrategyGenerator } from '../src/index';

function drain(generator: StrategyGenerator) {
  const candidates = [];
  for (let candidate = generator.next(); candidate; candidate = generator.next()) candidates.push(candidate);
  return candidates;
}
const threeRsi = () => ({
  blocks: [{ kind: 'rsi' as const, parameters: { period: [2, 3, 4], oversold: [25], overbought: [75] } }],
  voteMethods: ['majority' as const], risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
});

describe('Seeded Search generators', () => {
  it('replays the complete finite stream and stays exhausted', () => {
    const first = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);
    const second = new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42);
    const candidates = drain(first);
    expect(candidates).toEqual(drain(second));
    expect(candidates.map((candidate) => candidate.sequence)).toEqual([1, 2, 3]);
    expect(candidates.map((candidate) => candidate.definition.kind)).toEqual(['rsi', 'rsi', 'rsi']);
    expect(candidates.map(({ definition }) => definition.kind === 'rsi' ? definition.period : null)).toEqual([2, 4, 3]);
    expect(new Set(candidates.map((candidate) => candidate.identity)).size).toBe(3);
    expect(first.next()).toBeNull();
    expect(first.next()).toBeNull();
  });
  it('rejects invalid seeds and a mismatched space method', () => {
    expect(() => new RandomGenerator(createSearchSpace(threeRsi(), 'random'), -1)).toThrow();
    expect(() => new DomainGuidedGenerator(createSearchSpace(threeRsi(), 'random'), 0)).toThrow();
  });
  it('normalizes equivalent input order and duplicate grid values', () => {
    const input = threeRsi();
    const firstBlock = input.blocks[0];
    if (!firstBlock) throw new Error('The test requires an RSI grid.');
    firstBlock.parameters.period = [4, 2, 3, 2];
    const canonical = drain(new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42));
    expect(drain(new RandomGenerator(createSearchSpace(input, 'random'), 42))).toEqual(canonical);
  });
  it('changes order for fixed different seeds while retaining the same domain', () => {
    const a = drain(new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 1));
    const b = drain(new RandomGenerator(createSearchSpace(threeRsi(), 'random'), 42));
    expect(a.map((candidate) => candidate.identity)).not.toEqual(b.map((candidate) => candidate.identity));
    expect(a.map((candidate) => candidate.identity).sort()).toEqual(b.map((candidate) => candidate.identity).sort());
  });
  it('emits only the three permitted domain group subsets', () => {
    const input = createDefaultSearchConfiguration(0).space;
    input.blocks = [
      { kind: 'ma_crossover', parameters: { fastPeriod: [10], slowPeriod: [20], maType: ['sma'], signalMode: ['trend'] } },
      { kind: 'rsi', parameters: { period: [14], oversold: [25], overbought: [75] } },
      { kind: 'bollinger_bands', parameters: { period: [20], stdDevMultiplier: [2], mode: ['reversion'] } },
      { kind: 'support_resistance', parameters: { lookback: [20], tolerancePercent: [0.5], mode: ['reversion'] } },
    ];
    input.voteMethods = ['majority'];
    const stream = drain(new DomainGuidedGenerator(createSearchSpace(input, 'domain_guided'), 0));
    expect(stream).toHaveLength(3);
    const subsets = stream.map(({ definition }) => {
      expect(executableStrategyDefinitionSchema.safeParse(definition).success).toBe(true);
      if (definition.kind !== 'composite') throw new Error('Domain-guided must emit composites.');
      return definition.blocks.map((block) => block.kind).sort().join(',');
    });
    expect(subsets.sort()).toEqual(['bollinger_bands,ma_crossover,rsi', 'bollinger_bands,ma_crossover,rsi,support_resistance', 'ma_crossover,rsi,support_resistance']);
  });
  it('samples bigint ranks without scanning a huge space', () => {
    const seen: bigint[] = [];
    const space: SearchSpace = { method: 'random', size: 1000000000000000000000000000000n, excludedCount: 0n, requiredWarmupBars: 14,
      at(index) { seen.push(index); return { kind: 'rsi', period: 14, oversold: 25, overbought: 75, allowShort: true, stopLossPercent: null, takeProfitPercent: null }; },
    };
    const generator = new RandomGenerator(space, 4294967295);
    for (let index = 0; index < 10; index += 1) expect(generator.next()).not.toBeNull();
    expect(seen).toHaveLength(10);
    expect(new Set(seen).size).toBe(10);
    expect(seen.every((rank) => rank >= 0n && rank < 1000000000000000000000000000000n)).toBe(true);
  });
});
```

- [x] **Step 2: Check the red result**

Run `pnpm --filter @crypto-force/engine test -- test/search-generators.test.ts`.
Expected: exit 1 because the generator exports do not exist. Record the failure.

- [x] **Step 3: Implement the algorithm**

Use the exact Mulberry32 and bigint rejection-sampling procedure in Phase 3 Decisions.
Use sparse Fisher-Yates on the entire eligible indexed space. Never select a subset or vote segment with equal probability.
Return sequence numbers from 1, canonical identities, and detached definitions. Return null after exhaustion without advancing the PRNG.
Keep one generator's state inside that instance. Parse the concrete seed with `searchSeedSchema`.
Do not persist generator state in this phase. Replay uses the same versions, input, seed, and emitted prefix length.

- [x] **Step 4: Check and request review**

Run `pnpm --filter @crypto-force/engine test -- test/search-generators.test.ts` and `pnpm --filter @crypto-force/engine typecheck`.
Run `pnpm exec eslint packages/engine/src/search packages/engine/src/index.ts packages/engine/test/search-generators.test.ts`.
Run `pnpm exec prettier --check packages/engine/src/search packages/engine/src/index.ts packages/engine/test/search-generators.test.ts`.
Run `pnpm check:exports`. Expected: only the unchanged export baseline in Global Constraints.
Run `graphify update .`. Expected: exit 0.
Request independent review through the orchestrator.
The synthetic space checks rank access only. It does not prove unique definitions or real-domain behavior.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol with `reports/task-07-implement-seeded-generators.md`.
