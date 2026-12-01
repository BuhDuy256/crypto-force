# Task 34: Full-stack Playwright E2E and Phase 5 exit verification

Read this file to run full-stack Playwright E2E tests (Web + API + Worker + PostgreSQL without MSW) and close Phase 5.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/conventions/testware.md`.
- `apps/web/e2e/environment.ts`.
- `apps/web/e2e/server.ts`.
- `apps/web/playwright.config.ts`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `apps/web/e2e/server.ts` (start `apps/worker` alongside `apps/api` and `apps/web` with `VITE_API_MOCKING=false` and a deterministic local historical candle stub URL so E2E never calls live Binance).
- Create: `apps/web/e2e/strategy-backtest-e2e.spec.ts`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md` (mark Phase 5 `Done` after all checks pass).

**Interfaces:**

- `apps/web/e2e/strategy-backtest-e2e.spec.ts` tests observable user behavior end to end without importing `apps/web/app/`, `apps/api/`, or `apps/worker/` source (`eslint.config.js` system-test boundary):
  1. Strategy Engine & Library lifecycle: preview prompt, save strategy (`1.0.0`), edit (`1.0.1`), rename (keeps `1.0.1`), duplicate, set as signal source, delete, and Undo restore inside 15 s.
  2. Composite Builder lifecycle: create Weighted composite, check normalized weights in Library, and hand off to Backtest.
  3. Real Backtest execution and multi-tab WebSocket progress: start a backtest in Tab 1 and observe live progress and completion toast in Tab 2 via `/api/backtests/ws`. Reload mid-run to check progress persistence (`BT-89`), then inspect paginated Trades and metrics.
  4. Active-run conflict and cancel flow: attempt a second manual backtest while one runs, observe conflict dialog (`BACKTEST_ALREADY_RUNNING`), cancel the active run cleanly.
  5. Immutable snapshot isolation: edit and delete the source strategy in Library after run completion. Reopen the run detail and check original rules and the Library drift notice (`BT-11`, `BT-28`).
  6. Sign-out guards: check that Sign out clears Strategy and Composite browser drafts (`SE-48`, `SE-54`) and warns when a backtest is running (`BT-24`).

**STOP when:**

- `pnpm dev` is occupying ports `5173`, `5174`, `3000`, or `3001`. Stop `pnpm dev` before running Playwright.
- Any E2E test calls live Binance or uses `VITE_API_MOCKING=true`.
- Any Phase 5 integration test or production build fails.
- The same step fails twice.

**Forbidden:**

- Import app source inside `apps/web/e2e/*.spec.ts`.
- Use fixed-time waits (`waitForTimeout`) in Playwright specs.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing E2E spec**

Create `apps/web/e2e/strategy-backtest-e2e.spec.ts` covering the 6 end-to-end flows above.

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts`.
Expected: FAIL before `apps/web/e2e/server.ts` starts `apps/worker` with deterministic historical candle fixtures.

- [x] **Step 2: Wire Worker and deterministic candle stub in `apps/web/e2e/server.ts`**

Update `apps/web/e2e/server.ts` so the `main` E2E stack runs API, Worker, Web (`VITE_API_MOCKING=false`), and a local stub server for deterministic klines. Stop all child processes cleanly after Playwright exits.

- [x] **Step 3: Run full Phase 5 verification suite**

Run: `pnpm --filter @crypto-force/shared test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/worker test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts`.
Expected: PASS with exit 0.

Run: `pnpm build`.
Expected: exit 0 across all workspaces.

Run: `pnpm exec eslint apps/web/e2e/server.ts apps/web/e2e/strategy-backtest-e2e.spec.ts`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md` and update the Phase 5 row in `README.md` to `Done`.
