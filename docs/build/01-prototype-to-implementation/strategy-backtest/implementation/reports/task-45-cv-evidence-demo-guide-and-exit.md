# Task 45 Report: Verified CV evidence, demo guide, and Phase 6 exit

Read this report for the recorded Phase 6 evidence, demo guide deliverables, verification commands, and review outcome of Task 45.

## Scope

This change updates only the documentation files listed in Task 45 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/cv-goal.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/demo-guide.md` (new)
- `docs/architecture/11-strategy.md`
- `docs/architecture/13-backtesting.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-45-cv-evidence-demo-guide-and-exit.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-45-cv-evidence-demo-guide-and-exit.md` (new)
- `CHANGELOG.md`

Zero production source files under `apps/` or `packages/` changed.

## Changes

- `cv-goal.md`: replaced planned placeholders (`{N}`, `{T}`, `{L}`, `{K}`) and future-tense caveats with measured results from `extensibility-macd.json`, `engine-throughput-v1/` (`manifest.json`, `summary.json`), `api-isolation-v1/summary.json`, and fresh scoped Vitest runs. Added `## Kết quả đo kiểm chứng` with host environment, dataset specs, `QA-01` diff table, `QA-18` engine throughput table, `QA-19`/`QA-04`/`QA-07` Baseline vs Under Load API isolation table, WebSocket progress lag, scoped test counts with explicit exclusions (`LL-007`), and the controlled-benchmark disclaimer.
- `demo-guide.md`: wrote the Vietnamese demo guide covering local setup, live UI walkthrough (Strategy Engine, Strategy Library, Composite Builder, Backtest), `macdStrategy` extensibility verification, and reproducible benchmark commands (`engine-benchmark.mjs`, `isolation-run.mjs seed`, and `isolation-run.mjs run --runs=3`) with saved evidence paths and paper-style references.
- `docs/architecture/11-strategy.md` and `docs/architecture/13-backtesting.md`: updated stale Phase 5b and Phase 6 future-tense notes to reflect the implemented plugins (`ruleSetStrategy`, `macdStrategy`), `RiverStrategyExtractor`, and measured Phase 6 benchmark evidence.
- `README.md`, `plan/task-45-cv-evidence-demo-guide-and-exit.md`, and `reports/README.md`: linked `demo-guide.md`, marked all Task 45 steps `- [x]`, and closed Phase 6 and Task 45 as `Done`.

## Pre-implementation failure evidence

Not applicable. Task 45 changes documentation only and adds no new tests or production code.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/engine test` | Exit 0. 6 files, 39 tests passed, 0 skipped. |
| `pnpm --filter @crypto-force/worker test` | Exit 0. 5 files, 35 tests passed, 0 skipped. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | Exit 0. 10 files passed, 1 file skipped (`river-strategy-extractor.live.test.ts`); 137 tests passed, 4 skipped (141 total). |
| `pnpm exec prettier --check <all changed/new docs>` | Exit 0. |
| `pnpm check:docs` | Exit 1. Only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. Zero findings in changed files. |

## Review findings

An independent `review-change` subagent reviewed the diff and reported 1 high, 2 medium, and 1 low findings:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `demo-guide.md` omitted `node apps/api/perf/strategy-backtest/isolation-run.mjs seed` before `run --runs=3` (`high`). | Fixed. Added the required `seed` command and explained that it prepares `<POSTGRES_DB>_backtest_perf` and `credentials.json`. |
| 2 | `docs/architecture/11-strategy.md` lines 21–23 still described Phase 5b components as future target design and omitted `macdStrategy` (`medium`). | Fixed. Updated lines 21–23 to list all 6 implemented plugins, `MacdStrategyDefinition`, `RuleSetStrategyDefinition`, `EngineExitSignal`, `SafeUrlFetcher`, and `RiverStrategyExtractor`. |
| 3 | `demo-guide.md` had four `[[n, <section>]]` citations pointing to wrong or nonexistent headings in `strategy-engine.md` and `backtest.md` (`medium`). | Fixed. Updated citations to `Tạo và lưu strategy` and `Xử lý xung đột run đang chạy và hủy run`. |
| 4 | `cv-goal.md` stated `accountingMaxDelta <= 5.82e-11` for 50,000 candles while `summary.json` records `5.820766091346741e-11` (`low`). | Fixed. Changed bound to `<= 5.83e-11`. |

## What the checks do not prove

- The three fresh Vitest runs cover `packages/engine`, `apps/worker`, and `apps/api/test/strategy-backtest/` only (`211` passed, `4` live River AI tests skipped without `RIVER_LIVE_TEST=true`); they exclude `packages/shared`, `apps/web`, `apps/api/test/auth/`, `apps/api/test/market-data/`, and `apps/api/perf/` tests.
- Benchmark numbers in `cv-goal.md` come from controlled local runs against deterministic seeded candles and a local kline stub (`127.0.0.1:3098`), not live production traffic or Binance network latency.
- The live UI walkthrough in `demo-guide.md` was not re-executed in a browser during Task 45 because no UI or backend code changed.
