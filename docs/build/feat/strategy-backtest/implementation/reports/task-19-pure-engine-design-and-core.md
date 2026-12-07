# Task 19 Report: Pure engine design and core

Read this file to see the Phase 3 architecture documents, ADRs, shared engine contracts, pure engine implementation, and verification results.

## Scope and delegation

On 2026-11-30, the product owner authorized the agent to execute Phase 3.
The authorization covers proposing and resolving open design decisions, skipping `review-change`, and running `commit-push` on completion.
This task covers `docs/architecture/11-strategy.md` to `14-evaluation.md`, `docs/architecture/30-decisions.md`, `docs/architecture/README.md`, `packages/shared`, `packages/engine`, and Phase 3 tracking files.

## Architecture and decisions

The agent resolved three architecture trade-offs as Accepted ADRs in `docs/architecture/30-decisions.md` under product-owner delegation:

- `ADR-012`: Separate `ExecutableStrategyDefinition` Zod contracts from UI text rules, and execute strategies through `StrategyPlugin` and `StrategyRegistry`.
- `ADR-013`: Execute bar-by-bar simulation in `float64` with fixed order (open-gap SL/TP, pending signal, intrabar SL before TP, end-of-period close, equity, next signal). Enforce the exact accounting identity.
- `ADR-014`: Return `null` for ratio metrics with a zero denominator (`profitFactor`, `sharpeRatio`) and attach `ENGINE_VERSION = '1.0.0'` to every backtest output.

The agent updated `docs/architecture/11-strategy.md`, `12-combination.md`, `13-backtesting.md`, `14-evaluation.md`, and the driver matrix in `docs/architecture/README.md`.

## Shared contracts and pure engine core

- `packages/shared/src/schemas/engine.schema.ts`: Added Zod schemas and types for candles, four MVP single strategies, composite strategies, backtest configuration, trades, equity points, evaluation summary, and backtest output.
- `packages/engine/src/indicators/`: Implemented zero-I/O `calculateSma`, `calculateEma`, `calculateRsi` (Wilder smoothing with flat-candle value `50`), `calculateBollingerBands` (population standard deviation), and `calculateSupportResistance` (prior lookback candles).
- `packages/engine/src/strategies/`: Implemented `StrategyPlugin`, `StrategyRegistry`, and four MVP plugins (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`).
- `packages/engine/src/combinations/`: Implemented `normalizeCompositeWeights`, `combineSignalAtBar` (`Majority Vote` tie-to-HOLD and `Weighted` `±0.3` threshold), and `evaluateCompositeSignals`.
- `packages/engine/src/backtesting/`: Implemented `validateCandles` (OHLCV validation, missing-candle threshold, candle cap), `simulateTrades`, and `runBacktest` with `ENGINE_VERSION = '1.0.0'`, monotonic progress callback, and cooperative cancellation.
- `packages/engine/src/evaluation/`: Implemented `calculateBacktestScore` (`BT-64`) and `evaluateBacktest`.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/shared typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/engine typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/shared test` | 9 test files passed, 203 tests passed (7 new schema tests). |
| `pnpm --filter @crypto-force/engine test` | 4 test files passed, 22 tests passed (indicators, plugins, breakout modes, Builder composite, composite voting, golden trades, determinism, zero look-ahead bias, accounting invariance). |
| `pnpm exec eslint <24 changed TS files>` | Exit 0, zero errors and zero warnings. |
| `node --test scripts/vitest-configs.test.mjs` | 6 of 6 tests passed, including `packages/engine`. |
| `pnpm check:docs` | Zero findings in changed files. Exit 1 from 28 pre-existing findings in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm check:exports` | Zero findings in changed files. Exit 1 from 1 pre-existing unused export (`formatRunTitle` in `apps/web/app/utils/strategy-draft.ts`). |
| `pnpm exec prettier --check <changed files>` | Exit 0. |
| `ste-lint.py` on Task 19 plan and report | Exit 0, zero hard violations. |

## Follow-up after scope review

The product owner asked for a review of decisions that narrowed scope. The agent made these changes:

- Added `mode` (`reversion` or `breakout`) to Bollinger Bands and Support / Resistance. The Project Brief names the breakout form.
- Added `toCompositeStrategyDefinition` in `packages/shared`. It maps Builder block names to full definitions with explicit default parameters. The agent proposed every default value. `12-combination.md` lists the source and reason of each value. The product owner has not yet approved them.
- Fixed the `winRatePercent` text in `14-evaluation.md`. Recorded in `13-backtesting.md` that the 10-minute run limit belongs to the worker.
- Wrote `ADR-015` with status `Proposed`. It adds a `rule_set` plugin with AND/OR conditions and a separate exit rule. No code exists for it. It waits for approval.

## What the checks do not prove

- Throughput (`QA-18`) and concurrent worker isolation (`QA-19`) remain unmeasured targets until Phase 6 runs reproducible benchmarks. A one-time run took 262 to 368 ms on this machine. It used a composite of 3 blocks, 100,000 candles of 1m, and 5 runs. A temporary test made the run and the agent deleted it. It is not a benchmark.
- `graphify update .` failed with a Windows lock permission error on `graphify-out/.rebuild.lock` inside the sandbox. The code graph did not update in this run.
- The agent skipped `review-change` per explicit product-owner instruction.
