# Task 40 Report: Full-stack Playwright E2E with River AI and Phase 5b exit

Read this report for the changed files, command results, failure evidence, review outcomes, and remaining limits of Task 40.

## Scope and changed files

Task 40 wires a deterministic local River AI stub and a live River AI passthrough into the full-stack Playwright E2E runner.
It adds deterministic fault-injection E2E cases, live River AI browser E2E cases, and Phase 5b UI updates to the mock-mode E2E specs.

| Path | Change |
| --- | --- |
| `apps/web/e2e/server.ts` | Start a local River AI stub on `127.0.0.1:3101` for `main` in default mode. Pass live River AI env values when `RIVER_LIVE_TEST=true` and close all stubs on exit. |
| `apps/web/e2e/strategy-backtest-e2e.spec.ts` | Update Phase 5b labels (`Analyze strategy`, `Remove short rule`, `Short`), skip when `RIVER_LIVE_TEST=true`, and add four full-stack tests for `rule_set` backtest (`1.1.0`), `503` recovery, `502`/`422` errors, and `missing_exit` save blocking. |
| `apps/web/e2e/strategy-backtest-river-live.spec.ts` | Add two live River AI full-stack browser tests (`RIVER_LIVE_TEST=true`) covering multi-condition `rule_set` extraction with MACD in `Not converted` plus Worker backtest (`1.1.0`), and `422 PREVIEW_NO_STRATEGY`. |
| `apps/web/e2e/strategy-backtest/flows.spec.ts` | Update Strategy Engine labels (`Analyze strategy`, `Remove short rule`, `Short`) and SHORT assumption text for Phase 5b UI. |
| `apps/web/e2e/strategy-backtest/states.spec.ts` | Update `Analyze strategy` button label and Phase 5b preview fixture fields (`longRules`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, `canSave`, executable JSON). |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-40-phase5b-e2e-and-exit-verification.md` | Mark Steps 1 to 5 complete. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md` | Mark Phase 5b and Task 40 as `Done` and link this report. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md` | Add the Task 40 report row. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-40-phase5b-e2e-and-exit-verification.md` | Record Task 40 execution evidence and Phase 5b exit verification. |

## Verification commands and results

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/shared test` | 0 | 11 test files, 227 tests passed. |
| `pnpm --filter @crypto-force/engine test` | 0 | 5 test files, 32 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | 0 | 10 files passed and 1 live file skipped. 137 tests passed and 4 skipped. |
| `pnpm --filter @crypto-force/worker test` | 0 | 3 test files, 26 tests passed. |
| `pnpm --filter @crypto-force/web test` | 0 | 13 test files, 63 tests passed. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | `react-router typegen` and `tsc --noEmit` passed. |
| `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts` | 0 | 10 of 10 deterministic full-stack E2E tests passed (2.9 min). |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts` | 1 | 39 passed, 2 failed in `flows.spec.ts` (lines 243 and 295) on pre-existing Phase 5 MSW handler gaps (`/api/strategies/st-rsi-bb`, `/api/backtests/R-1042/trades`). All 5 tests in `states.spec.ts` and both edited Strategy Engine tests in `flows.spec.ts` passed. |
| `pnpm build` | 0 | `apps/web`, `apps/api`, and `apps/worker` built with no errors. |
| `pnpm exec eslint <5 Task 40 E2E files>` | 0 | Zero ESLint errors. |
| `pnpm exec prettier --check <changed code and docs files>` | 0 | All checked files matched Prettier style. |
| `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.live.test.ts` | 0 | 4 of 4 live River AI API tests passed (8.17 s). |
| `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-river-live.spec.ts` | 0 | 2 of 2 live River AI full-stack browser tests passed (1.1 min after review fixes). |
| Host `netstat -ano` check on ports 5173, 5174, 3000, 3001, 3100, and 3101 | 0 | Zero `LISTENING` sockets remained after Playwright exited. |
| `graphify update .` | 0 | Code knowledge graph updated with no errors. |
| `pnpm check:docs` | 1 | Only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. Zero findings in changed files. |
| `ste-lint.py` on this report | 0 | Zero violations. |

## Failure and mutant evidence

All temporary faults and product mutants reverted before the final passing runs.

| Case | Observed failure |
| --- | --- |
| Step 1 before `e2e/server.ts` update | All 10 tests in `strategy-backtest-e2e.spec.ts` failed with `connect ECONNREFUSED 127.0.0.1:3101`. |
| River stub fault: default `rule_set` mode returns HTTP 503 | Test 7 in `strategy-backtest-e2e.spec.ts` failed (`Expected: 200, Received: 503`). |
| Mutant: hide `notConverted` in `StrategyPreviewCard.tsx` | Test 7 (`strategy-backtest-e2e.spec.ts`) and Live Test 1 (`strategy-backtest-river-live.spec.ts`) failed waiting for heading `Not converted`. |
| Mutant: map `PREVIEW_PROVIDER_UNAVAILABLE` to HTTP 500 in `strategy.service.ts` | Test 8 (`strategy-backtest-e2e.spec.ts`) failed (`Expected: 503, Received: 500`). |
| Mutant: map `PREVIEW_INVALID_RESPONSE` to HTTP 500 in `strategy.service.ts` | Test 9 (`strategy-backtest-e2e.spec.ts`) failed (`Expected: 502, Received: 500`). |
| Mutant: map `PREVIEW_NO_STRATEGY` to HTTP 500 in `strategy.service.ts` | Live Test 2 (`strategy-backtest-river-live.spec.ts`) failed (`Expected: 422, Received: 500`). |
| Mutant: drop `isSaveBlocked` from Save `disabled` in `StrategySaveCard.tsx` | Test 10 (`strategy-backtest-e2e.spec.ts`) failed (`Expected: disabled, Received: enabled`). |

## Independent review findings

An independent `review-change` subagent reviewed all five Task 40 E2E files and reported 0 high, 3 medium, and 2 low findings. Every finding closed before commit.

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | Medium | Live E2E tests in `strategy-backtest-river-live.spec.ts` lacked mutant failure evidence. | Ran targeted product mutants against both live tests and observed both failures. Restored production code, recorded evidence in the file header, and checked that both tests pass. |
| 2 | Medium | River stub header comment in `strategy-backtest-e2e.spec.ts` did not name a stub fault that made a passing test fail. | Injected HTTP 503 into default `rule_set` mode, observed Test 7 fail (`Expected: 200, Received: 503`), restored the stub, and recorded the fault in the file header. |
| 3 | Medium | Header comment in `strategy-backtest-river-live.spec.ts` listed unverified fault behavior and overstated `.env` loading. | Updated the header to state exact `.env` loading (`RIVER_API_KEY` unset or blank) and replaced unverified claims with observed mutant evidence. |
| 4 | Low | `strategy-backtest-e2e.spec.ts` did not skip when `RIVER_LIVE_TEST=true`. | Added `test.skip(process.env.RIVER_LIVE_TEST === 'true', ...)` at the top of `strategy-backtest-e2e.spec.ts`. |
| 5 | Low | Header comments in both E2E specs cited UC rules (`SE-40`, `SE-41`, `SE-38`) not asserted in those files. | Narrowed rule citations to asserted rules only (`SE-04` to `SE-06`, `SE-13`, `SE-14`, `SE-37` to `SE-39`, `SE-42`, `SE-99`, `SE-100` in the stub spec, and `SE-04`, `SE-13`, `SE-37`, `SE-39` in the live spec). |

## What the checks do not prove

- Two pre-existing mock-mode tests in `apps/web/e2e/strategy-backtest/flows.spec.ts` (lines 243 and 295) still fail under MSW because `apps/web/mocks/handlers/strategy-backtest.ts` lacks Phase 5 handlers for `GET /api/strategies/:id` and `GET /api/backtests/:id/trades`. That handler file is outside Task 40 `Files`, and the real full-stack E2E suite covers both flows in `strategy-backtest-e2e.spec.ts`.
- Live River AI responses depend on external model availability and latency at `https://api.river.ai/v1`. Deterministic fault-injection coverage stays isolated in `strategy-backtest-e2e.spec.ts`.
- Unrelated Auth E2E specs did not run in Task 40. Phase 6 plugin extensibility proof and throughput benchmarks remain out of scope for Phase 5b.
