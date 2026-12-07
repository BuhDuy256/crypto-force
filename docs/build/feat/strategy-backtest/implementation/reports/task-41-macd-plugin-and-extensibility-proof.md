# Task 41 Report: MACD strategy plugin and extensibility proof

Read this report for the verification evidence and review outcome of Task 41.

## Scope

This change edits only the nine files listed in Task 41 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `packages/shared/src/schemas/engine.schema.ts`
- `packages/shared/src/index.ts`
- `packages/engine/src/strategies/macd.strategy.ts` (new)
- `packages/engine/src/strategies/registry.ts`
- `packages/engine/src/index.ts`
- `packages/shared/src/schemas/engine.schema.test.ts`
- `packages/engine/test/macd-extensibility.test.ts` (new)
- `apps/worker/test/macd-extensibility.test.ts` (new)
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json` (new)

`graphify affected "singleStrategyDefinitionSchema"` exited 0. Direct and downstream consumers span `packages/shared`, `packages/engine`, `apps/api`, `apps/worker`, and `apps/web`.

## Changes

- `packages/shared/src/schemas/engine.schema.ts` and `packages/shared/src/index.ts`: add `macdStrategySchema` (`kind: 'macd'`, `fastPeriod`, `slowPeriod`, `signalPeriod`, `signalMode` defaulting to `'crossover'`, and `riskParamsShape`, refining `fastPeriod < slowPeriod`), include it in `singleStrategyDefinitionSchema` and `executableStrategyDefinitionSchema`, and export `MacdStrategyDefinition`.
- `packages/engine/src/strategies/macd.strategy.ts`: implement `macdStrategy` using `calculateEma`, integer period validation with `RangeError`, `crossover` and `histogram` modes, warmup bar calculation, and flat-candle `HOLD` output (`BT-106`).
- `packages/engine/src/strategies/registry.ts` and `packages/engine/src/index.ts`: register `macdStrategy` in `createDefaultStrategyRegistry()` and export `macdStrategy` from `@crypto-force/engine`.
- `engine.schema.test.ts`, `packages/engine/test/macd-extensibility.test.ts`, and `apps/worker/test/macd-extensibility.test.ts`: test schema parsing, golden crossover trade, histogram signals, invalid period rejection, flat candles, zero look-ahead (`BT-48`), deterministic accounting (`BT-31`, `BT-109`, `BT-111`), composite execution, and real worker-thread execution via `createBacktestJobHandler` and `startBacktestThread`.
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json`: record `QA-01` proof with changed production files, zero core-layer edits, and observed test counts.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/shared test -- src/schemas/engine.schema.test.ts`: exit 1, 2 failed (11 passed) on unknown kind `'macd'`.
- `pnpm --filter @crypto-force/engine test -- test/macd-extensibility.test.ts`: exit 1, 7 failed on missing `macdStrategy` and unknown `'macd'` discriminator.
- `pnpm --filter @crypto-force/worker test -- test/macd-extensibility.test.ts`: exit 1, 2 failed with `status: 'failed'` and `progress_percent: 0` on snapshot parsing.

## Verification

| Check | Result |
| --- | --- |
| `graphify affected "singleStrategyDefinitionSchema"` | Exit 0. |
| `pnpm --filter @crypto-force/shared test` | Exit 0. 11 files, 229 tests passed. |
| `pnpm --filter @crypto-force/engine test` | Exit 0. 6 files, 39 tests passed. |
| `pnpm --filter @crypto-force/worker test` | Exit 0. 4 files, 28 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | Exit 0. 10 passed, 1 skipped (live test); 137 passed, 4 skipped. |
| `pnpm --filter @crypto-force/{shared,engine,worker,api,web} typecheck` | Exit 0 across all 5 workspaces. |
| `pnpm check:exports` | Exit 1. Zero unused exports in `packages/shared` and `packages/engine`. Only 14 pre-existing unused exports and 16 unused exported types remain outside Task 41 `Files`. |
| `git diff --name-only -- packages/engine/src/backtesting packages/engine/src/combinations packages/engine/src/evaluation apps/worker/src apps/api/src apps/web/app` | Exit 0. Empty output (0 core-layer files edited). |
| `pnpm exec eslint <8 changed/new TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed/new files>` | Exit 0. |
| `pnpm check:docs` | Exit 1. Only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reviewed the diff and reported 0 high, 1 medium, and 1 low findings:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `apps/worker/test/macd-extensibility.test.ts` did not document a stub fault check for `candleSource.fetchKlineBatch`. | Fixed. Returned `[]` from `candleSource.fetchKlineBatch`, observed both tests fail (`status: 'failed'`), restored the stub, documented the fault check in the header comment, and re-ran tests, ESLint, and Prettier (all exit 0). |
| 2 | `packages/engine/src/index.ts` re-exports `macdStrategy`, which only tests import directly. | Kept. Task 41 `Files` explicitly requires exporting `macdStrategy` from `packages/engine/src/index.ts`, matching the five existing strategy plugins on the public `@crypto-force/engine` entry point. |

## What the checks do not prove

- `apps/web` Strategy Engine and Composite Builder UIs do not expose MACD controls (out of scope for `QA-01` engine extensibility proof).
- Pure engine throughput benchmarks (`QA-18`) and concurrent API isolation benchmarks (`QA-19`, `QA-04`, `QA-07`) are pending in Tasks 42 to 44.
- `pnpm check:exports` still reports pre-existing unused exports outside Task 41 `Files`.
