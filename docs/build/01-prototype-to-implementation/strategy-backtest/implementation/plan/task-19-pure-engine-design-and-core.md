# Task 19: Pure engine design and core

Read this file to execute Phase 3 for Strategy and Backtest architecture, shared contracts, and the zero-I/O engine.

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`
- `docs/UCs/strategy-engine.md`
- `docs/UCs/backtest.md`
- `docs/UCs/quality-attributes.md`
- `docs/conventions/architecture.md`
- `docs/conventions/code.md`
- `docs/conventions/testware.md`
- `docs/conventions/docs.md`
- `.agents/skills/write-architecture-doc/SKILL.md`

**Files:**

- Change: `docs/architecture/11-strategy.md`
- Change: `docs/architecture/12-combination.md`
- Change: `docs/architecture/13-backtesting.md`
- Change: `docs/architecture/14-evaluation.md`
- Change: `docs/architecture/30-decisions.md`
- Change: `docs/architecture/README.md`
- Create: `packages/shared/src/schemas/engine.schema.ts`
- Create: `packages/shared/src/schemas/engine.schema.test.ts`
- Change: `packages/shared/src/index.ts`
- Change: `packages/engine/package.json`
- Create: `packages/engine/vitest.config.ts`
- Change: `packages/engine/src/index.ts`
- Create: `packages/engine/src/indicators/` modules
- Create: `packages/engine/src/strategies/` modules
- Create: `packages/engine/src/combinations/` modules
- Create: `packages/engine/src/backtesting/` modules
- Create: `packages/engine/src/evaluation/` modules
- Create: `packages/engine/test/` test suites
- Change: `package.json`
- Change: `knip.jsonc` (only if `packages/engine` public API needs library entry rules)
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-19-pure-engine-design-and-core.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-19-pure-engine-design-and-core.md`

**STOP when:**

- A command output does not match `Expected`.
- A check reports a new error in a changed file.
- The same step fails two times.

**Forbidden:**

- Add I/O, `process.env`, network calls, or unseeded randomness to `packages/engine`.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.
- Fabricate benchmark numbers as measured values.

- [x] **Step 1: Write architecture documents and ADRs**

Write `docs/architecture/11-strategy.md`, `12-combination.md`, `13-backtesting.md`, and `14-evaluation.md`.
Add ADRs `ADR-012`, `ADR-013`, and `ADR-014` in `docs/architecture/30-decisions.md`.
Update the driver matrix in `docs/architecture/README.md`.

- [x] **Step 2: Define shared engine contracts in `packages/shared`**

Create `packages/shared/src/schemas/engine.schema.ts` with Zod schemas for structured strategy definitions, composite definitions, engine backtest config, trade outputs, equity points, and evaluation metrics.
Export the new schemas and types from `packages/shared/src/index.ts`.
Write schema tests in `packages/shared/src/schemas/engine.schema.test.ts`.

- [x] **Step 3: Implement pure engine core in `packages/engine`**

Configure Vitest with `requireAssertions: true` in `packages/engine/vitest.config.ts`.
Implement zero-I/O indicators (`sma`, `ema`, `rsi`, `bollingerBands`, `supportResistance`).
Implement the strategy plugin registry (`MA`, `RSI`, `Bollinger Bands`, `Support / Resistance`).
Implement the composite combiner (`Majority Vote` and `Weighted`).
Implement the deterministic trade simulator and evaluator with `ENGINE_VERSION`.

- [x] **Step 4: Pass unit, golden, and property tests**

Run Vitest in `packages/shared` and `packages/engine`.
Check determinism, zero look-ahead bias, P/L accounting invariance, flat-candle handling, bankruptcy floor, and ratio nullability.

- [x] **Step 5: Run scoped checks and independent review**

Run ESLint on all changed TypeScript files.
Run `typecheck` for `@crypto-force/shared` and `@crypto-force/engine`.
Run `pnpm check:docs`, `pnpm check:exports`, `pnpm exec prettier --check`, and `ste-lint.py`.
Run `graphify update .`.
Run the `review-change` skill and fix any findings.

- [x] **Step 6: Update tracking, write the report, and commit-push**

Mark Phase 3 and Task 19 as `Done` in `README.md`.
Add Task 19 to `reports/README.md` and write `reports/task-19-pure-engine-design-and-core.md`.
Run `commit-push` per the user instruction.
