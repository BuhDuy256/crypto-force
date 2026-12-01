# Task 34: Full-stack Playwright E2E and Phase 5 exit verification

Read this report to review the Task 34 changes, verification results, independent review outcomes, and remaining limits for Phase 5 exit.

## Scope and changed files

Task 34 wires the full-stack E2E launcher for API, Worker, Web, and a local deterministic historical candle stub.
The suite checks Strategy Engine, Composite Builder, Strategy Library, Backtest execution, WebSocket progress, snapshot drift, and Sign-out guards without MSW.

| Path | Change |
| --- | --- |
| `apps/web/e2e/server.ts` | Start API, Worker (`main`), Web with `VITE_API_MOCKING=false`, and a local kline stub at `127.0.0.1:3100` with clean process-tree shutdown. |
| `apps/web/e2e/strategy-backtest-e2e.spec.ts` | Add six full-stack Playwright E2E tests for Strategy Engine, Composite Builder, Backtest WS and pagination, active-run conflict and cancel, snapshot drift, and Sign-out guards. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-34-phase5-e2e-and-exit-verification.md` | Mark Steps 1 to 4 complete. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md` | Mark Phase 5 and Task 34 as `Done` and link this report. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md` | Add the Task 34 report row. |
| `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-34-phase5-e2e-and-exit-verification.md` | Record Task 34 execution evidence and Phase 5 exit verification. |

`apps/api/src/repositories/.gitkeep` showed as deleted in the working tree before Task 34 started.
Task 34 leaves that file untouched and unstaged.

## Verification commands and results

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/shared test` | 0 | 10 test files, 217 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | 0 | 9 test files, 117 tests passed. |
| `pnpm --filter @crypto-force/worker test` | 0 | 3 test files, 26 tests passed. |
| `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts` | 0 | 6 Playwright tests passed in 3.5 minutes. |
| `pnpm build` | 0 | `apps/web`, `apps/api`, and `apps/worker` built with no errors. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | `react-router typegen` and `tsc --noEmit` passed. |
| `pnpm exec eslint apps/web/e2e/server.ts apps/web/e2e/strategy-backtest-e2e.spec.ts` | 0 | No ESLint errors. |
| `pnpm exec prettier --check apps/web/e2e/server.ts apps/web/e2e/strategy-backtest-e2e.spec.ts` | 0 | Formatting matched Prettier. |
| `graphify update .` | 0 | Code graph updated with no errors. |
| `Get-NetTCPConnection -LocalPort 5173,5174,3000,3001,3100` | 1 | Zero `Listen` sockets remained after Playwright exited. |

## Failure and mutant evidence

| Case | Observed failure |
| --- | --- |
| Step 1 before `e2e/server.ts` update | All 6 tests failed with `connect ECONNREFUSED 127.0.0.1:3100`. |
| Candle stub HTTP 503 fault | Test 2 failed waiting for `Completed`. Restoring HTTP 200 restored the pass. |
| Test 1 mutant: skip `restoreMutation.mutate` on Undo | Test 1 failed because `E2E_Alpha_Renamed (copy)` did not reappear. |
| Test 2 mutant: return raw weights in `normalizedWeights` | Test 2 failed (`MAweight 1.00` instead of `weight 0.63`). |
| Test 3 mutant: drop `progress` frames in `backtest.ws.ts` | Test 3 failed waiting for `backtest_progress` on Tab 2. |
| Test 4 mutant: skip `setConflict` on HTTP 409 | Test 4 failed waiting for the conflict dialog. |
| Test 5 mutant: hide `deletedFromLibrary` notice | Test 5 failed waiting for the Library deletion notice. |
| Test 6 mutant: skip removing `cf.draftStrategy:<ownerId>` | Test 6 failed because the strategy draft stayed in `localStorage`. |

All temporary mutants reverted to HEAD before the final passing runs.

## Independent review findings

An independent subagent reviewed `apps/web/e2e/server.ts` and `apps/web/e2e/strategy-backtest-e2e.spec.ts` under `review-change`.
It reported these findings:

1. High: Step 1 failure ran only in `beforeEach`, leaving Tests 1, 3, 4, 5, and 6 without mutant failure evidence. Fixed by running six targeted product mutants and recording all six failures.
2. High: Held kline requests share the 10-second `apps/worker` fetch timeout, and Test 1 uses the 8-second Undo toast window. Kept hold windows minimal and recorded both production timers as limits because those files are outside Task 34 `Files`.
3. Medium: Test 3 checked only the client range label for paginated Trades, checked only `<dt>` labels for metrics, and checked only `0%` progress on reload. Fixed to check `42%` persisted progress across reload, rendered metric `<dd>` values, HTTP 200 `/trades?page=2`, and table rows 1 to 10 then 11 to 20.
4. Medium: `startCandleStub` lacked an HTTP error injection endpoint. Fixed by adding `POST /__e2e/candles/fail`.
5. Medium: Test 6 released the candle stub without waiting for User A's background run to finish. Fixed by polling PostgreSQL until that run completes before Test 6 exits.
6. Low: Test 6 did not reload under the expired session before signing in User B. Fixed by reloading `/composite`, checking the sign-in gate, and checking that drafts stay intact.
7. Low: The `server.ts` header comment overstated Binance isolation for `apps/api`. Narrowed the comment to Backtest worker historical kline fetches.

## What the checks do not prove

- `apps/api` still configures live Binance market-data endpoints for `/api/market-data/*`. The six Strategy and Backtest tests never open Realtime market-data routes.
- Production code sets a 10-second per-batch kline timeout in `apps/worker/src/index.ts` and an 8-second Undo toast duration in `StrategyDetailDrawer.tsx`. A very slow test host can still hit those real-time bounds.
- `pnpm test:e2e` across unrelated Auth specs did not run in Task 34. Task 34 ran the Strategy and Backtest E2E spec, shared unit tests, API strategy-backtest integration tests, worker tests, and the full monorepo build.
- Phase 6 benchmarks, CPU throughput measurements, and the fifth plugin strategy proof remain out of scope for Phase 5.
