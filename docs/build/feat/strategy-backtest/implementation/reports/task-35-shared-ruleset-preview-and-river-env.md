# Task 35 Report: Shared rule-set, preview, and River AI environment contracts

Read this report for the verification evidence and review outcome of Task 35.

## Scope

This change edits only the eight files listed in Task 35 `Files`, plus this report and the plan tracking files:

- `packages/shared/src/schemas/engine.schema.ts`
- `packages/shared/src/schemas/engine.schema.test.ts`
- `packages/shared/src/schemas/strategy.schema.ts`
- `packages/shared/src/schemas/strategy.schema.test.ts`
- `packages/shared/src/schemas/env.schema.ts`
- `packages/shared/src/schemas/env.schema.test.ts` (new)
- `packages/shared/src/index.ts`
- `.env.example`

`graphify affected "executableStrategyDefinitionSchema"` and `graphify affected "strategyPreviewResponseSchema"` both exited 0. Direct and downstream consumers span `packages/shared`, `packages/engine` (`run-backtest.ts`, `simulate-trades.ts`, `strategies/`), `apps/api` (`strategy.service.ts`, `backtest.service.ts`, `configs/env.ts`, routes, controllers), `apps/worker` (`backtest.handler.ts`, `configs/env.ts`), and `apps/web` (`StrategyEnginePage.tsx`, `StrategyPreviewCard.tsx`, `mocks/strategy-backtest.test.ts`).

## Changes

- `engine.schema.ts`: adds `engineExitSignalSchema` (`EXIT_LONG`, `EXIT_SHORT`, `EXIT_BOTH`, `NONE`), `ruleConditionLeafSchema` (`ma_compare`, `price_ma`, `rsi_threshold`, `bollinger_band`, `support_resistance`), depth-2 `ruleGroupSchema` (1 to 6 conditions per group), and `ruleSetStrategySchema` with `.superRefine` checks for `SE-41` and `SE-42`. Adds `ruleSetStrategySchema` to `executableStrategyDefinitionSchema`. Exports `EngineExitSignal`, `RuleConditionLeaf`, `RuleGroup`, and `RuleSetStrategyDefinition`.
- `strategy.schema.ts`: updates `strategyPreviewResponseSchema` with optional `longRules`, `exitSummary`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, and `canSave`. Allows empty `rules` only when `canSave` is `false`. Allows empty `shortRuleText` only when `hasShortExample` is `false`. Keeps `strategyLibraryItemSchema.rules` and `createStrategyInputSchema.rules` at `.min(1)`.
- `env.schema.ts` and `.env.example`: adds `RIVER_API_KEY`, `RIVER_BASE_URL` (default `https://api.river.ai/v1`), and `RIVER_MODEL` (default `deepseek-ai/DeepSeek-V4.1-Flash-1017`) to `apiEnvSchema`. Requires `RIVER_API_KEY` when `NODE_ENV` is `production`.
- `index.ts`: re-exports all new schemas and types from `engine.schema.ts`.

## Pre-implementation failure evidence

Before editing source schemas, `pnpm --filter @crypto-force/shared test -- src/schemas/env.schema.test.ts src/schemas/engine.schema.test.ts src/schemas/strategy.schema.test.ts` exited 1 with 10 failures across all 10 new tests (12 existing tests passed):

- `env.schema.test.ts` (3 failures): `RIVER_BASE_URL` and `RIVER_API_KEY` parsed as `undefined`, and production without `RIVER_API_KEY` returned `true`.
- `engine.schema.test.ts` (5 failures): `ruleSetStrategySchema`, `ruleGroupSchema`, and `engineExitSignalSchema` threw `TypeError` because the exports did not exist.
- `strategy.schema.test.ts` (2 failures): `strategyPreviewResponseSchema` rejected the new optional preview metadata and rejected `rules: []` when `canSave` was `false`.

## Verification

| Check | Result |
| --- | --- |
| `graphify affected "executableStrategyDefinitionSchema"` | Exit 0. |
| `graphify affected "strategyPreviewResponseSchema"` | Exit 0. |
| `pnpm --filter @crypto-force/shared test` | Exit 0. 11 files, 227 tests passed. |
| `pnpm --filter @crypto-force/web test -- mocks/strategy-backtest.test.ts` | Exit 0. 11 tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/engine typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/web typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/worker typecheck` | Exit 0. |
| `pnpm check:exports` | Exit 1. Zero unused exports in `packages/shared`. Only 11 pre-existing unused exports and 14 unused types remain in `apps/api`, `apps/web`, and `apps/worker`. |
| `pnpm exec eslint <7 changed TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <7 changed TypeScript files>` | Exit 0. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent checked the diff and reported 0 high, 0 medium, and 2 low findings. The updated tests fix both findings:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `strategy.schema.test.ts` had no positive test for `hasShortExample: true` with non-empty `shortRuleText`. | Fixed. Added a positive assertion with `hasShortExample: true` and `shortRuleText: 'SHORT when RSI(14) > 70'`. |
| 2 | The header comment in `engine.schema.test.ts` claimed backtest output coverage (`BT-107`, `BT-110`) that the file does not assert. | Fixed. Removed `backtest output`, `BT-107`, and `BT-110` from the file header comment. |

## What the checks do not prove

- `packages/engine` does not execute `rule_set` definitions or `generateExitSignals` yet (Task 36).
- `apps/api` does not read `RIVER_API_KEY`, `RIVER_BASE_URL`, or `RIVER_MODEL`, and does not call River AI yet (Tasks 37 and 38).
- `apps/web` does not render `notConverted`, conditional `(assumed)` badges, or `canSave` blocking yet (Task 39).
- `pnpm check:exports` still reports pre-existing unused exports outside Task 35 `Files`.
