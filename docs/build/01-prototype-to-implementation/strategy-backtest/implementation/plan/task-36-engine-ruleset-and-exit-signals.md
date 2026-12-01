# Task 36: Rule-set strategy plugin and dedicated exit signals in engine

Read this file to implement `ruleSetStrategy`, dedicated `generateExitSignals` in `simulateTrades`, and `ENGINE_VERSION = '1.1.0'` inside `packages/engine`.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 5b Decisions and Execution](../README.md#phase-5b-decisions-and-execution) in `README.md`.
- `docs/architecture/11-strategy.md` and `docs/architecture/13-backtesting.md`.
- `docs/architecture/30-decisions.md` (sections `ADR-015` and `ADR-020`).
- `packages/shared/src/schemas/engine.schema.ts` (`ruleSetStrategySchema`, `engineExitSignalSchema`).
- `packages/engine/src/strategies/types.ts`.
- `packages/engine/src/strategies/registry.ts`.
- `packages/engine/src/strategies/ma-crossover.strategy.ts`, `bollinger-bands.strategy.ts`, and `support-resistance.strategy.ts`.
- `packages/engine/src/backtesting/simulate-trades.ts`.
- `packages/engine/src/backtesting/run-backtest.ts`.
- `packages/engine/src/indicators/moving-average.ts`, `rsi.ts`, `bollinger-bands.ts`, and `support-resistance.ts`.
- `packages/engine/test/strategies-and-composite.test.ts`, `backtest-golden.test.ts`, and `backtest-properties.test.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `packages/engine/src/strategies/rule-set.strategy.ts`.
- Change: `packages/engine/src/strategies/types.ts`.
- Change: `packages/engine/src/strategies/registry.ts`.
- Change: `packages/engine/src/backtesting/simulate-trades.ts`.
- Change: `packages/engine/src/backtesting/run-backtest.ts`.
- Change: `packages/engine/src/index.ts`.
- Create: `packages/engine/test/rule-set.test.ts`.
- Change: `packages/engine/test/backtest-golden.test.ts`.
- Change: `packages/engine/test/backtest-properties.test.ts`.

**Interfaces:**

- `packages/engine/src/strategies/types.ts`:
  - Add optional `generateExitSignals?(candles: readonly EngineCandle[], definition: TDef): EngineExitSignal[]` to `StrategyPlugin`.
- `packages/engine/src/strategies/rule-set.strategy.ts`:
  - Export `ruleSetStrategy: StrategyPlugin<RuleSetStrategyDefinition>` with `kind: 'rule_set'`.
  - `getWarmupBars(definition)` returns the maximum warmup across all leaves in `entryLong`, `entryShort`, `exitLong`, and `exitShort`. Add 1 extra bar for `cross_above` and `cross_below` leaves because crossover needs bar `i - 1`.
  - Evaluate all leaves causally on `candles[0..i]` by reusing `calculateSma`, `calculateEma`, `calculateRsi`, `calculateBollingerBands`, and `calculateSupportResistance`.
  - Use exact boundary operators:
    - `above`: `currLeft > currRight`. `below`: `currLeft < currRight`. `above_or_equal`: `currLeft >= currRight`. `below_or_equal`: `currLeft <= currRight`.
    - `cross_above`: `prevLeft <= prevRight && currLeft > currRight`. `cross_below`: `prevLeft >= prevRight && currLeft < currRight`.
    - `support_resistance`: `near_support` is `close <= support * (1 + tol / 100)`. `break_below_support` is `close < support * (1 - tol / 100)`. `near_resistance` is `close >= resistance * (1 - tol / 100)`. `break_above_resistance` is `close > resistance * (1 + tol / 100)`.
  - Flat candles (`upper === lower` for Bollinger Bands, `support === resistance` for Support/Resistance) evaluate leaf to `false` (`BT-106`).
  - `generateSignals` returns `'BUY'` when only `entryLong` is true, `'SELL'` when only `entryShort` is true, and `'HOLD'` when neither or both are true.
  - `generateExitSignals` returns `'EXIT_BOTH'` when both `exitLong` and `exitShort` are true, `'EXIT_LONG'` when only `exitLong` is true, `'EXIT_SHORT'` when only `exitShort` is true, and `'NONE'` otherwise.
- `packages/engine/src/strategies/registry.ts`:
  - Register `ruleSetStrategy` in `defaultStrategyRegistry`.
- `packages/engine/src/backtesting/simulate-trades.ts`:
  - Add optional `exitSignals?: readonly EngineExitSignal[] | undefined` to `SimulateTradesInput`.
  - Track `pendingExitSignal: EngineExitSignal` (initially `'NONE'`).
  - After open-gap SL/TP (step 1) and before `pendingSignal` (step 3):
    - If holding `'LONG'` and `pendingExitSignal` is `'EXIT_LONG'` or `'EXIT_BOTH'`, close at `bar.open` with `closeReason = 'SIGNAL'` and record `closedSideThisBar = 'LONG'`.
    - If holding `'SHORT'` and `pendingExitSignal` is `'EXIT_SHORT'` or `'EXIT_BOTH'`, close at `bar.open` with `closeReason = 'SIGNAL'` and record `closedSideThisBar = 'SHORT'`.
  - When processing `pendingSignal`, do not open side `S` on bar `i` when `closedSideThisBar === S`.
  - At step 6, queue `pendingExitSignal = exitSignals?.[i] ?? 'NONE'` for bar `i + 1` (`BT-48`).
- `packages/engine/src/backtesting/run-backtest.ts`:
  - Bump `ENGINE_VERSION` from `'1.0.0'` to `'1.1.0'`.
  - Include `'rule_set'` in the built-in strategy kind list so `executableStrategyDefinitionSchema.safeParse` validates it.
  - Call `plugin.generateExitSignals?.(input.candles, strategy)` and pass `exitSignals` to `simulateTrades`.

**STOP when:**

- Any existing test for `ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`, or `composite` changes trade count, prices, or P/L (only `engineVersion` may change from `'1.0.0'` to `'1.1.0'`).
- The same step fails two times.

**Forbidden:**

- Add I/O, `process`, `Date.now`, or `Math.random` inside `packages/engine`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing rule-set and exit-signal tests**

Create `packages/engine/test/rule-set.test.ts` testing:
1. Combined AND entry (`rsi_threshold` < 30 AND `bollinger_band` close <= lower) opens LONG only when both hold on the same bar. Dedicated `exitLong` (`rsi_threshold` > 60) closes LONG at the next bar open with `closeReason = 'SIGNAL'`.
2. Nested depth-2 OR/AND tree (`price_ma` AND (`rsi_threshold` OR `support_resistance`)) evaluates boolean logic accurately.
3. Simultaneous `entryLong` and `entryShort` on one bar yields `'HOLD'`.
4. Simultaneous `entryLong` and `exitLong` on bar `i - 1` while holding LONG closes LONG on bar `i` open and does NOT reopen LONG on bar `i`.
5. Look-ahead bias test: mutating candles after index `t` never changes `signals[0..t]` or `exitSignals[0..t]` (`BT-48`).
6. Flat-candle test produces zero `NaN` values and returns `false` on Bollinger and S/R leaves (`BT-106`).
7. Accounting invariants `grossPnl - fee - slippage = netPnl` (`BT-31`) and `initialCapital + sum(netPnl) = finalEquity` (`BT-109`) hold within `1e-6`, and `engineVersion` equals `'1.1.0'`.

Run: `pnpm --filter @crypto-force/engine test -- test/rule-set.test.ts`.
Expected: FAIL with exit 1 on missing `rule-set.strategy.ts`.

- [x] **Step 2: Implement `ruleSetStrategy`, exit signals, and `ENGINE_VERSION = '1.1.0'`**

Create `packages/engine/src/strategies/rule-set.strategy.ts` and update `types.ts`, `registry.ts`, `simulate-trades.ts`, `run-backtest.ts`, and `packages/engine/src/index.ts`. Update `engineVersion` expectations in `backtest-golden.test.ts` and add a `rule_set` property test in `backtest-properties.test.ts`.

- [x] **Step 3: Run scoped validation**

Run: `pnpm --filter @crypto-force/engine test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/engine typecheck`, `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts`, and `pnpm --filter @crypto-force/worker test`.
Expected: PASS with exit 0 (report STOP if an existing API or worker test hardcodes `'1.0.0'`).

Run: `pnpm check:exports`.
Expected: exit 0 or only pre-existing unused exports outside Files.

Run: `pnpm exec eslint packages/engine/src/strategies/rule-set.strategy.ts packages/engine/src/strategies/types.ts packages/engine/src/strategies/registry.ts packages/engine/src/backtesting/simulate-trades.ts packages/engine/src/backtesting/run-backtest.ts packages/engine/src/index.ts packages/engine/test/rule-set.test.ts packages/engine/test/backtest-golden.test.ts packages/engine/test/backtest-properties.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5b completion step in `README.md`.
