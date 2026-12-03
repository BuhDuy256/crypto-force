# Task 5: Define Search Contracts

Read this file to add shared contracts for pure Search configuration and generated candidates.

**Type:** Code.

**Read first:**

- Global Constraints and Task protocol in `../README.md`, plus Phase 3 Decisions in `README.md`.
- `docs/UCs/discovery.md` (Search space and defaults).
- `docs/architecture/15-search.md` (contracts and generation design).
- `docs/conventions/code.md`, `docs/conventions/project-structure.md`, and `docs/conventions/testware.md`.
- `docs/testing/test-strategy.md` (Unit and Contract tests).
- `packages/shared/src/schemas/engine.schema.ts` (single definitions and risk parameters).
- `packages/shared/src/index.ts` and `packages/shared/test/engine.schema.test.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`, and `.agents/skills/asd-ste100/SKILL.md`.

**Files:** Create `packages/shared/src/schemas/search.schema.ts` and `packages/shared/test/search.schema.test.ts`. Change `packages/shared/src/index.ts` (Search exports only).

**Interfaces:** Export `searchMethodSchema`, `searchSeedSchema`, `searchSpaceSchema`, `searchConfigurationSchema`, `searchCandidateSchema`, and `createDefaultSearchConfiguration(seed: number): SearchConfiguration`.
Export inferred types `SearchMethod`, `SearchSpaceInput`, `SearchConfiguration`, and `SearchCandidate`.
The Phase 3 Decisions give their exact shapes and defaults.

**STOP when:** Task protocol only.

**Forbidden:** Replace the Web stub contracts or change any existing engine definition schema.

- [x] **Step 1: Add the contract tests**

Add the test header required by Testware. Use these complete test bodies.

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultSearchConfiguration, searchCandidateSchema, searchConfigurationSchema, searchSeedSchema, searchSpaceSchema } from '../src/index';

const smallSpace = () => ({
  blocks: [{ kind: 'ma_crossover', parameters: { fastPeriod: [10, 20], slowPeriod: [20], maType: ['sma'], signalMode: ['trend'] } }],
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
    const definition = { kind: 'rsi', period: 14, oversold: 25, overbought: 75, allowShort: true, stopLossPercent: null, takeProfitPercent: null };
    const candidate = { sequence: 1, identity: 'candidate-one', definition };
    expect(searchCandidateSchema.safeParse(candidate).success).toBe(true);
    for (const patch of [{ sequence: 0 }, { sequence: 1.5 }, { sequence: Infinity }, { identity: '' }, { definition: { ...definition, period: 0 } }]) expect(searchCandidateSchema.safeParse({ ...candidate, ...patch }).success).toBe(false);
  });
  it('accepts both seed boundaries and rejects values outside the unsigned integer range', () => {
    expect(searchSeedSchema.safeParse(0).success).toBe(true);
    expect(searchSeedSchema.safeParse(4294967295).success).toBe(true);
    for (const value of [-1, 4294967296, 1.5, NaN, Infinity]) expect(searchSeedSchema.safeParse(value).success).toBe(false);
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
    expect(searchSpaceSchema.parse(input).blocks[0]?.parameters).toMatchObject({ fastPeriod: [10] });
    maGrid(input).parameters.fastPeriod = Array.from({ length: 21 }, (_, index) => index + 1);
    expect(searchSpaceSchema.safeParse(input).success).toBe(false);
  });
  it('requires domain groups and at least one enabled integer stop condition', () => {
    const base = createDefaultSearchConfiguration(0);
    expect(searchConfigurationSchema.safeParse({ ...base, method: 'genetic' }).success).toBe(false);
    expect(searchConfigurationSchema.safeParse({ ...base, method: 'domain_guided', space: smallSpace() }).success).toBe(false);
    expect(searchConfigurationSchema.safeParse({ ...base, stopConditions: { candidates: null, timeMinutes: null, stagnantRounds: null } }).success).toBe(false);
    expect(searchConfigurationSchema.safeParse({ ...base, stopConditions: { candidates: 10.5, timeMinutes: null, stagnantRounds: null } }).success).toBe(false);
    expect(searchConfigurationSchema.safeParse({ ...base, stopConditions: { candidates: 10, timeMinutes: 1440, stagnantRounds: 500 }, topK: 100 }).success).toBe(true);
    for (const patch of [{ topK: 0 }, { topK: 101 }, { seed: -1 }]) expect(searchConfigurationSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
  it('creates independent defaults from the approved grids and limits', () => {
    const first = createDefaultSearchConfiguration(0);
    expect(first).toMatchObject({ method: 'random', seed: 0, topK: 10, stopConditions: { candidates: 500, timeMinutes: 60, stagnantRounds: 50 } });
    expect(first.space.blocks.map((block) => block.kind)).toEqual(['ma_crossover', 'rsi', 'bollinger_bands', 'support_resistance']);
    first.space.blocks.pop();
    expect(createDefaultSearchConfiguration(0).space.blocks).toHaveLength(4);
  });
});
```

- [x] **Step 2: Check the red result**

Run `pnpm --filter @crypto-force/shared test -- test/search.schema.test.ts`.
Expected: exit 1 because the Search exports do not exist. Record the failure.

- [x] **Step 3: Implement the schemas and exports**

Use strict objects and Zod-inferred types. Reuse the scalar constraints of the existing strategy schemas.
Reject unknown parameter names, invalid scalars, duplicate block kinds, and an empty valid tuple set for any selected block.
Normalize each numeric grid to ascending distinct values. Use the declared enum order from Phase 3 Decisions.
Exclude invalid cross-parameter tuples later in SearchSpace. Do not reject a grid that still has a valid tuple.
Require an explicit seed when creating defaults. A later application boundary generates the visible seed when the user omits it.
Check enabled limits and domain groups without importing engine code into shared.

- [x] **Step 4: Check**

Run `pnpm --filter @crypto-force/shared test -- test/search.schema.test.ts` and `pnpm --filter @crypto-force/shared typecheck`.
Run `pnpm exec eslint packages/shared/src/schemas/search.schema.ts packages/shared/src/index.ts packages/shared/test/search.schema.test.ts`.
Run `pnpm exec prettier --check packages/shared/src/schemas/search.schema.ts packages/shared/src/index.ts packages/shared/test/search.schema.test.ts`.
Expected: exit 0 for the preceding commands.
Run `pnpm check:exports`. The permitted baseline is 16 unused exports and 16 unused exported types in unchanged API, Web, and Worker files.
Expected: exit 1 with this unchanged baseline and no Search issues, or exit 0 if no baseline issue remains.
Run `graphify update .`. Expected: exit 0.
Request independent review through the orchestrator. Record red/green evidence and the limits of contract tests.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol with `reports/task-05-define-search-contracts.md`.
