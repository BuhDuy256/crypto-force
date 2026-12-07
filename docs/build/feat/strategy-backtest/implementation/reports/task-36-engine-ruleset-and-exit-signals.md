# Task 36 Report: Rule-set strategy plugin and dedicated exit signals in engine

Read this report for the verification evidence and review outcome of Task 36.

## Scope

This change edits only the nine files listed in Task 36 `Files`, plus this report and the plan tracking files:

- `packages/engine/src/strategies/rule-set.strategy.ts` (new)
- `packages/engine/src/strategies/types.ts`
- `packages/engine/src/strategies/registry.ts`
- `packages/engine/src/backtesting/simulate-trades.ts`
- `packages/engine/src/backtesting/run-backtest.ts`
- `packages/engine/src/index.ts`
- `packages/engine/test/rule-set.test.ts` (new)
- `packages/engine/test/backtest-golden.test.ts`
- `packages/engine/test/backtest-properties.test.ts`

`graphify affected "ENGINE_VERSION"` and `graphify affected "StrategyPlugin"` both exited 0. Direct and downstream consumers span `packages/engine`, `apps/api/src/services/backtest.service.ts`, and `apps/worker` (`backtest.handler.ts`, `backtest-worker-thread.ts`, `candle-loader.ts`, `backtest-worker.test.ts`).

## Changes

- `types.ts`: adds optional `generateExitSignals?(candles, definition): EngineExitSignal[]` to `StrategyPlugin`.
- `rule-set.strategy.ts`: adds `ruleSetStrategy` (`kind: 'rule_set'`) with depth-2 AND/OR evaluation over `ma_compare`, `price_ma`, `rsi_threshold`, `bollinger_band`, and `support_resistance`. Computes maximum leaf warmup with 1 extra bar for `cross_above` and `cross_below`. Evaluates flat Bollinger and Support/Resistance candles to `false` (`BT-106`). Emits `'HOLD'` on simultaneous long and short entries and encodes exits as `'EXIT_BOTH'`, `'EXIT_LONG'`, `'EXIT_SHORT'`, or `'NONE'`.
- `registry.ts` and `index.ts`: registers `ruleSetStrategy` in `defaultStrategyRegistry` and exports `ruleSetStrategy` from `@crypto-force/engine`.
- `simulate-trades.ts`: accepts optional `exitSignals`, tracks `pendingExitSignal`, and closes matching open positions at bar open after open-gap SL/TP and before `pendingSignal` with `closeReason = 'SIGNAL'`. Blocks same-side reopen on that bar (`closedSideThisBar`) and queues `exitSignals?.[i] ?? 'NONE'` for bar `i + 1` (`ADR-020`, `BT-48`).
- `run-backtest.ts`: bumps `ENGINE_VERSION` from `'1.0.0'` to `'1.1.0'`, adds `'rule_set'` to built-in Zod validation, and passes `plugin.generateExitSignals?.(input.candles, strategy)` to `simulateTrades`.
- `rule-set.test.ts`, `backtest-golden.test.ts`, and `backtest-properties.test.ts`: adds unit and property tests for `rule_set` trees, crossover warmups, exit precedence, flat candles, zero look-ahead, and accounting invariants. Updates the golden `engineVersion` check to `'1.1.0'`.

## Pre-implementation failure evidence

Before creating `rule-set.strategy.ts`, `pnpm --filter @crypto-force/engine test -- test/rule-set.test.ts` exited 1 with `Error: Cannot find module '../src/strategies/rule-set.strategy'`.

## Verification

| Check | Result |
| --- | --- |
| `graphify affected "ENGINE_VERSION"` | Exit 0. |
| `graphify affected "StrategyPlugin"` | Exit 0. |
| `pnpm --filter @crypto-force/engine test` | Exit 0. 5 files, 32 tests passed. |
| `pnpm --filter @crypto-force/engine typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts` | Exit 0. 1 file, 9 tests passed. |
| `pnpm --filter @crypto-force/worker test` | Exit 0. 3 files, 26 tests passed. |
| `pnpm check:exports` | Exit 1. Zero unused exports in `packages/engine`. Only 11 pre-existing unused exports and 14 unused types remain outside Task 36 `Files`. |
| `pnpm exec eslint <9 changed TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <9 changed TypeScript files>` | Exit 0. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reviewed the diff and reported 0 high, 5 medium, and 1 low findings. The updated tests fix all six findings plus a same-bar SHORT exit and reopen guard test:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | Optional chaining on `generateExitSignals?.(...)` could pass exit look-ahead checks when the method returns `undefined`. | Fixed. Added non-empty and defined prefix assertions in `rule-set.test.ts` and required defined `exitSignals` for `rule_set` in `backtest-properties.test.ts`. |
| 2 | `ma_compare`, crossover signals, and per-leaf crossover `+1` warmup bars lacked direct behavioral assertions. | Fixed. Added a test checking `ma_compare` `cross_above` and `cross_below` signals and per-leaf warmup with and without crossover for all five leaf kinds. |
| 3 | File header claimed all five leaf kinds while `ma_compare` had no behavioral assertion. | Fixed. Direct `ma_compare` signal and warmup assertions now match the header claim. |
| 4 | Depth-2 tree test name claimed all truth combinations while asserting 4 of 8 combinations. | Fixed. Added the `(false, false, false)` assertion at `i=4` and narrowed the test name to match the checked branches. |
| 5 | Look-ahead test name claimed plural crossover warmup checks while asserting only `rsi_threshold`. | Fixed. Moved per-leaf warmup assertions to the dedicated crossover test and narrowed the look-ahead test name. |
| 6 | Comment in `rule-set.test.ts` stated `RSI(2)=22.22` instead of `12.5` at `i=6`. | Fixed. Updated the comment to `RSI(2)=12.5`. |

## What the checks do not prove

- `apps/api` does not extract `rule_set` definitions from River AI yet (Tasks 37 and 38).
- `apps/web` does not display AI preview metadata or `rule_set` rules in Strategy Engine yet (Task 39).
- End-to-end River AI extraction and backtest execution are pending (Task 40).
- `pnpm check:exports` still reports pre-existing unused exports outside Task 36 `Files`.
