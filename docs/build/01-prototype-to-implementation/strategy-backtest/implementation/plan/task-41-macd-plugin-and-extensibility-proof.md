# Task 41: MACD strategy plugin and extensibility proof

Read this file to add `macdStrategy` with zero edits to core backtester, combiner, evaluator, worker, API, or web code.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 6 Decisions and Execution](../README.md#phase-6-decisions-and-execution) in `README.md`.
- `docs/UCs/quality-attributes.md` (row `QA-01`).
- `docs/architecture/11-strategy.md` (section `Quy trình thêm Strategy mới`).
- `packages/shared/src/schemas/engine.schema.ts` (`singleStrategyDefinitionSchema`, `executableStrategyDefinitionSchema`).
- `packages/shared/src/index.ts`.
- `packages/engine/src/strategies/types.ts`, `registry.ts`, and `ma-crossover.strategy.ts`.
- `packages/engine/src/indicators/moving-average.ts` (`calculateEma`).
- `packages/engine/src/index.ts`.
- `packages/shared/src/schemas/engine.schema.test.ts`.
- `packages/engine/test/strategies-and-composite.test.ts`.
- `apps/worker/test/backtest-worker.test.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `packages/shared/src/schemas/engine.schema.ts` (add `macdStrategySchema` and `MacdStrategyDefinition`).
- Change: `packages/shared/src/index.ts` (export `MacdStrategyDefinition`).
- Create: `packages/engine/src/strategies/macd.strategy.ts`.
- Change: `packages/engine/src/strategies/registry.ts` (register `macdStrategy`).
- Change: `packages/engine/src/index.ts` (export `macdStrategy`).
- Change: `packages/shared/src/schemas/engine.schema.test.ts`.
- Create: `packages/engine/test/macd-extensibility.test.ts`.
- Create: `apps/worker/test/macd-extensibility.test.ts`.
- Create: `docs/testing/evidence/strategy-backtest/extensibility-macd.json`.

**Interfaces:**

- `packages/shared/src/schemas/engine.schema.ts`:
  - Add `macdStrategySchema` with `z.strictObject`:
    - `kind: z.literal('macd')`
    - `fastPeriod: z.number().int().min(1).max(500)`
    - `slowPeriod: z.number().int().min(2).max(1000)`
    - `signalPeriod: z.number().int().min(1).max(200)`
    - `signalMode: z.enum(['crossover', 'histogram']).default('crossover')`
    - Spread `riskParamsShape` (`allowShort`, `stopLossPercent`, `takeProfitPercent`).
    - Refine `fastPeriod < slowPeriod` with path `['fastPeriod']` and message `'fastPeriod must be smaller than slowPeriod.'`.
  - Add `macdStrategySchema` to `singleStrategyDefinitionSchema` and `executableStrategyDefinitionSchema`.
  - Export `type MacdStrategyDefinition = z.infer<typeof macdStrategySchema>` from `engine.schema.ts` and `packages/shared/src/index.ts`.
- `packages/engine/src/strategies/macd.strategy.ts`:
  - Export `macdStrategy: StrategyPlugin<MacdStrategyDefinition>` with `kind: 'macd'`.
  - Reject invalid integer periods (`fastPeriod < 1`, `slowPeriod < 2`, `fastPeriod >= slowPeriod`, `signalPeriod < 1`) with `RangeError`.
  - Compute `fast = calculateEma(closes, fastPeriod)` and `slow = calculateEma(closes, slowPeriod)`.
  - Compute `macdLine[i] = fast[i] - slow[i]` for `i >= slowPeriod - 1` (`null` earlier).
  - Compute `signalValues = calculateEma(definedMacdValues, signalPeriod)` on the non-null MACD slice. Map values back to `signalLine` starting at `slowPeriod + signalPeriod - 2`.
  - `getWarmupBars(definition)` returns `slowPeriod + signalPeriod - 2` when `signalMode === 'histogram'`, or `slowPeriod + signalPeriod - 1` when `signalMode === 'crossover'`.
  - In `crossover` mode, emit `'BUY'` when `prevMacd <= prevSignal && currMacd > currSignal`, `'SELL'` when `prevMacd >= prevSignal && currMacd < currSignal`, and `'HOLD'` otherwise.
  - In `histogram` mode, emit `'BUY'` when `currMacd > currSignal`, `'SELL'` when `currMacd < currSignal`, and `'HOLD'` when equal.
  - On flat candles, MACD and signal both equal `0`, so every bar emits `'HOLD'` (`BT-106`).
- `packages/engine/src/strategies/registry.ts`:
  - Import `macdStrategy` and call `.register(macdStrategy)` in `createDefaultStrategyRegistry()`.
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json`:
  - Record JSON fields: `recordedUtc`, `requirementId: 'QA-01'`, `pluginKind: 'macd'`, `changedProductionFiles`, `coreLayersEdited` (`backtesting`, `combinations`, `evaluation`, `worker`, `api`, `web` — all `0`), and `testCounts`.

**STOP when:**

- Any file under `packages/engine/src/backtesting/`, `packages/engine/src/combinations/`, `packages/engine/src/evaluation/`, `apps/worker/src/`, `apps/api/src/`, or `apps/web/app/` needs an edit.
- Any existing test in `packages/shared`, `packages/engine`, `apps/api`, `apps/worker`, or `apps/web` fails.
- The same step fails two times.

**Forbidden:**

- Edit any file under `packages/engine/src/backtesting/`, `packages/engine/src/combinations/`, `packages/engine/src/evaluation/`, `apps/worker/src/`, `apps/api/src/`, or `apps/web/app/`.
- Add I/O, `process`, `Date.now`, or `Math.random` inside `packages/engine`.
- Export unused symbols that fail `pnpm check:exports`.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Write failing tests for MACD schema, engine plugin, and worker execution**

1. Add tests to `packages/shared/src/schemas/engine.schema.test.ts` checking valid `macd` single definitions, default `signalMode: 'crossover'`, invalid `fastPeriod >= slowPeriod`, and `composite` containing a `macd` block.
2. Create `packages/engine/test/macd-extensibility.test.ts` checking:
   - Golden crossover test on closes `[10, 10, 10, 10, 20, 20, 5, 5]` (`fastPeriod: 2`, `slowPeriod: 3`, `signalPeriod: 2`, `allowShort: false`, `capitalUsd: 1000`, `feePercent: 0`, `slippageBps: 0`): `BUY` at index 4, `SELL` at index 6, 1 LONG trade opened at `20`, closed at `5`, `netPnlUsd: -750`, `finalEquity: 250`.
   - Histogram mode emits `'BUY'` when `macd > signal` and `'SELL'` when `macd < signal`.
   - Flat candles emit only `'HOLD'` with zero `NaN` values (`BT-106`).
   - Mutating candles after index `t` never changes `signals[0..t]` (`BT-48`).
   - Repeated `runBacktest` calls return identical summaries (`BT-111`), and `grossPnlUsd - totalFeeUsd - totalSlippageUsd = netPnlUsd` and `initialCapital + sum(netPnlUsd) = finalEquityUsd` hold within `1e-6` (`BT-31`, `BT-109`).
   - Composite `majority` and `weighted` strategies combining `macd` with `rsi` and `ma_crossover` execute through `runBacktest`.
3. Create `apps/worker/test/macd-extensibility.test.ts` running both a single `macd` definition and a `composite` containing `macd` through `createBacktestJobHandler` with real `startBacktestThread`.

Run: `pnpm --filter @crypto-force/shared test -- src/schemas/engine.schema.test.ts`.
Expected: FAIL with exit 1 on unknown kind `'macd'`.

Run: `pnpm --filter @crypto-force/engine test -- test/macd-extensibility.test.ts`.
Expected: FAIL with exit 1 on missing `macdStrategy`.

- [ ] **Step 2: Implement `macdStrategySchema`, `macdStrategy`, and registry entry**

Update `packages/shared/src/schemas/engine.schema.ts` and `packages/shared/src/index.ts`.
Create `packages/engine/src/strategies/macd.strategy.ts`.
Register `macdStrategy` in `packages/engine/src/strategies/registry.ts` and export it in `packages/engine/src/index.ts`.

- [ ] **Step 3: Run scoped checks and record extensibility diff evidence**

Run: `pnpm --filter @crypto-force/shared test`, `pnpm --filter @crypto-force/engine test`, `pnpm --filter @crypto-force/worker test`, and `pnpm --filter @crypto-force/api test -- test/strategy-backtest/`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/shared typecheck`, `pnpm --filter @crypto-force/engine typecheck`, `pnpm --filter @crypto-force/worker typecheck`, `pnpm --filter @crypto-force/api typecheck`, and `pnpm --filter @crypto-force/web typecheck`.
Expected: PASS with exit 0.

Run: `pnpm check:exports`.
Expected: PASS with exit 0.

Run: `git diff --name-only -- packages/engine/src/backtesting packages/engine/src/combinations packages/engine/src/evaluation apps/worker/src apps/api/src apps/web/app`.
Expected: no line.

Write `docs/testing/evidence/strategy-backtest/extensibility-macd.json` with exact changed files, zero core-layer edit counts, and observed test counts.

Run: `pnpm exec eslint packages/shared/src/schemas/engine.schema.ts packages/shared/src/index.ts packages/shared/src/schemas/engine.schema.test.ts packages/engine/src/strategies/macd.strategy.ts packages/engine/src/strategies/registry.ts packages/engine/src/index.ts packages/engine/test/macd-extensibility.test.ts apps/worker/test/macd-extensibility.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 4: Review, report, commit, and stop**

Do the Phase 6 completion step in `README.md`.
