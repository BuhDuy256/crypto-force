# Task 41: Generator Extensibility Proof

Read this file to add a third deterministic `StrategyGenerator` and prove zero edits to backtesting, evaluation, and ranking.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/quality-attributes.md` (`QA-02`, `QA-20`)
- `docs/architecture/15-search.md` (`ThÃ nh pháº§n vÃ  ranh giá»›i`, `Sinh khÃ´ng láº·p, identity vÃ  replay`)
- `packages/engine/src/search/types.ts`, `packages/engine/src/search/search-space.ts`, `packages/engine/src/search/random-generator.ts`, `packages/engine/src/search/canonical-identity.ts`
- `packages/engine/src/artifact/entry.ts`
- `packages/engine/test/search-integration.test.ts`
- `apps/api/src/repositories/search-read.repository.ts`
- `apps/worker/src/repositories/worker-search.repository.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `packages/engine/src/search/stratified-generator.ts`
- Change: `packages/engine/src/index.ts` (export `StratifiedGenerator`)
- Create: `packages/engine/test/generator-extensibility.test.ts`
- Create: `apps/api/test/search/generator-extensibility.test.ts`
- Create: `docs/testing/evidence/discovery/extensibility-generator.json`
- Change: `docs/testing/evidence/README.md` (link `extensibility-generator.json`)

**Interfaces:**

- `packages/engine/src/search/stratified-generator.ts`:
  - Export `class StratifiedGenerator implements StrategyGenerator`.
  - Set `readonly id = 'stratified'` and `readonly version = '1.0.0'`.
  - Accept `(space: SearchSpace, seed: number, strataCount?: number)` in the constructor.
  - Reject non-integer or negative `seed`, or `strataCount < 1`, with `RangeError`.
  - Default `strataCount` to `4` (agent-proposed value: divides the finite domain into four equal rank ranges for deterministic coverage).
  - Use the seeded Mulberry32 generator from `seeded-generator.ts` or pure deterministic arithmetic with zero I/O, zero `Date.now`, and zero `Math.random`.
  - Round-robin across non-empty strata on each `next()` call, emit every rank at most once, and return `null` when the domain ends.
  - Return `{ sequence, identity: canonicalSearchIdentity(definition), definition }` for each candidate.
- `packages/engine/src/index.ts`:
  - Export `StratifiedGenerator` from `./search/stratified-generator`.
- `docs/testing/evidence/discovery/extensibility-generator.json`:
  - Record `recordedUtc`, `gitHead`, `requirementIds: ['QA-02', 'QA-20']`, `generatorId: 'stratified'`, `generatorVersion: '1.0.0'`, `changedProductionFiles`, `coreLayersEdited` (`backtesting: 0`, `combinations: 0`, `evaluation: 0`, `workerEvaluateHandler: 0`, `apiRankingReadRepository: 0`, `web: 0`), `artifactVerified: true`, `rankingVerified: true`, and `testCounts`.

**STOP when:**

- Any file under `packages/engine/src/backtesting/`, `packages/engine/src/combinations/`, `packages/engine/src/evaluation/`, `apps/worker/src/jobs/search-evaluate.handler.ts`, `apps/api/src/repositories/search-read.repository.ts`, or `apps/web/app/` needs an edit.
- `SearchMethod` in `packages/shared/src/schemas/search.schema.ts` needs a new UI enum value (`15-search.md` keeps the UI enum to `random` and `domain_guided`).
- `pnpm check:exports` reports any new unused export beyond the accepted baseline.

**Forbidden:**

- Edit any file under `packages/engine/src/backtesting/`, `packages/engine/src/combinations/`, `packages/engine/src/evaluation/`, `apps/worker/src/`, `apps/api/src/`, or `apps/web/app/`.
- Add I/O, system clock reads, or `Math.random` inside `packages/engine`.
- Weaken an existing test or lint rule.

- [x] **Step 1: Write failing extensibility tests in Engine and API**

1. Create `packages/engine/test/generator-extensibility.test.ts` with a Testware header.
   - Check that `StratifiedGenerator` emits every rank in a finite `SearchSpace` without duplicates and returns `null` after exhaustion.
   - Check that two instances with the same `space` and `seed` emit the exact same sequence and canonical identities.
   - Check that candidates from `StratifiedGenerator` run through both `runBacktest` and the compiled Search artifact `evaluateSearchCandidate` with finite scores and valid trade counts.
   - Check that invalid `seed` or `strataCount < 1` throws `RangeError`.
2. Create `apps/api/test/search/generator-extensibility.test.ts` with a Testware header.
   - Generate candidates with `StratifiedGenerator`, evaluate them through `evaluateSearchCandidate` from the compiled Search artifact, persist them through `createWorkerSearchRepository`, and read Top-K through `createSearchReadRepository`.
   - Assert that the Top-K Leaderboard ranks candidates by `score` descending with tie-break rules and zero edits to ranking code.
3. Run `pnpm --filter @crypto-force/engine exec vitest run test/generator-extensibility.test.ts`.
   - Expected: FAIL with exit 1 because `StratifiedGenerator` does not exist yet. Record the failing output.

- [x] **Step 2: Implement `StratifiedGenerator` and export it**

1. Create `packages/engine/src/search/stratified-generator.ts` implementing `StrategyGenerator`.
2. Export `StratifiedGenerator` from `packages/engine/src/index.ts`.
3. Run `pnpm --filter @crypto-force/engine build` to rebuild the engine package and Search artifact.
4. Run `pnpm --filter @crypto-force/engine exec vitest run test/generator-extensibility.test.ts`.
   - Expected: PASS with exit 0.
5. Run `pnpm db:up`, then run `pnpm --filter @crypto-force/api exec vitest run test/search/generator-extensibility.test.ts`.
   - Expected: PASS with exit 0.

- [x] **Step 3: Check zero core edits and write evidence JSON**

1. Run `git diff --name-only`. Separate concurrent changes from task-owned changes. Check that task-owned production files contain only `packages/engine/src/search/stratified-generator.ts` and `packages/engine/src/index.ts`.
2. Check that this task changed `0` files in `backtesting`, `combinations`, `evaluation`, `apps/worker/src/`, `apps/api/src/`, and `apps/web/app/`.
3. Write `docs/testing/evidence/discovery/extensibility-generator.json` with the exact diff list, git HEAD, and test counts.
4. Link `extensibility-generator.json` in `docs/testing/evidence/README.md`.

- [x] **Step 4: Run scoped checks and independent review**

1. Run `pnpm --filter @crypto-force/engine typecheck` and `pnpm --filter @crypto-force/api typecheck`.
2. Run `pnpm exec eslint packages/engine/src/search/stratified-generator.ts packages/engine/src/index.ts packages/engine/test/generator-extensibility.test.ts apps/api/test/search/generator-extensibility.test.ts`.
3. Run `pnpm exec prettier --check` on all changed files.
4. Run `pnpm check:exports` and `pnpm check:docs` and check that only the accepted baselines appear.
5. Omit independent review under the direct user instruction for Tasks 41 through 45.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol in `README.md`. Record the initial red output, the green test results, the `git diff --name-only` proof, and what the commands do not prove.
