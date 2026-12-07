# Task 33: Web real API, Backtest WebSocket, and Sign-out integration

Read this file to connect `apps/web` to the real Strategy and Backtest HTTP endpoints, subscribe to `/api/backtests/ws`, and wire Sign-out draft cleanup and active-run warnings.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (sections `Endpoint Strategy Library và Composite Builder`, `Endpoint Backtest`, and `Kênh WebSocket tiến độ Backtest`).
- `docs/architecture/23-security.md` (section `Drivers`, row `Bảo vệ bản nháp trình duyệt`).
- `apps/web/app/api/strategies.ts`.
- `apps/web/app/api/backtest.ts`.
- `apps/web/app/hooks/useStrategies.ts`.
- `apps/web/app/hooks/useBacktests.ts`.
- `apps/web/app/hooks/useBacktestFinishNotice.ts`.
- `apps/web/app/hooks/useAuth.ts`.
- `apps/web/app/routes/backtest.tsx` and `apps/web/app/routes/library.tsx`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/react-best-practices/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/web/app/api/backtest-ws.ts`.
- Create: `apps/web/app/api/backtest-ws.test.ts`.
- Change: `apps/web/app/api/strategies.ts` (add `getStrategyDetail`, `setSignalSource`, `undoExpiresAt`, `expectedRevision`).
- Change: `apps/web/app/api/backtest.ts` (add `listBacktestTrades` for server pagination `GET /api/backtests/:id/trades`).
- Change: `apps/web/app/hooks/useStrategies.ts`.
- Change: `apps/web/app/hooks/useBacktests.ts` (subscribe to `/api/backtests/ws`, sync active run on reconnect `BT-89`, handle `4401` revalidation).
- Change: `apps/web/app/hooks/useBacktestFinishNotice.ts` (react to `backtest_completed`, `backtest_failed`, and `backtest_cancelled` WS events).
- Change: `apps/web/app/hooks/useAuth.ts` (clear user-scoped Strategy and Composite drafts on successful Sign out per `SE-48`, `SE-54` to `SE-56`, and expose active-run Sign-out warning guard `BT-24`).
- Change: `apps/web/app/pages/Backtest/BacktestPage.tsx`.
- Change: `apps/web/app/pages/Backtest/components/BacktestResultsSection.tsx`.
- Change: `apps/web/app/pages/Backtest/components/BacktestSetupForm.tsx`.
- Change: `apps/web/app/pages/Backtest/components/BacktestTradesTable.tsx`.
- Change: `apps/web/app/pages/StrategyLibrary/StrategyLibraryPage.tsx`.
- Change: `apps/web/app/pages/StrategyLibrary/components/StrategyDetailDrawer.tsx`.
- Change: `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx`.
- Change: `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`.
- Change: `apps/web/app/layouts/workspace/AppHeader.tsx`.
- Change: `apps/web/app/hooks/useBacktestCharts.ts`.
- Change: `apps/web/app/utils/strategy-draft.ts`.
- Change: `apps/web/vitest.config.ts`.
- Change: `apps/api/src/services/backtest.service.ts`.
- Change: `apps/api/test/strategy-backtest/backtest-service.test.ts`.
- Change: `apps/api/test/strategy-backtest/http-contracts.test.ts`.
- Change: `packages/shared/src/schemas/backtest.schema.ts`.
- Change: `packages/shared/src/schemas/backtest.schema.test.ts`.
- Change: `apps/worker/src/repositories/worker-backtest.repository.ts`.
- Change: `apps/worker/test/backtest-worker.test.ts`.
- Create: `apps/web/app/hooks/useAuth.signout-guards.test.tsx`.
- Create: `apps/web/app/hooks/useStrategies.revision.test.tsx`.
- Create: `apps/web/app/hooks/useBacktests.rerun.test.tsx`.

The user approved these expanded files.
The user also authorized further fixes found during this task.
The existing route wrappers need no code change.
The Backtest setup already includes `1d` through the shared timeframe schema.

**Interfaces:**

- `apps/web/app/api/backtest-ws.ts`:
  - Export `createBacktestWsClient({ url, onEvent, onReconnect, onSessionExpired, onConnectionLimit })` returning `{ connect(): void; close(): void }`.
  - Parses incoming frames with `backtestWsServerEventSchema`. Stops reconnect on close codes `1000`, `4401`, and `4429`. Triggers `onReconnect` after `1001` or `1006` reconnect so TanStack Query refreshes `GET /api/backtests/active` (`BT-89`).
- `apps/web/app/hooks/useAuth.ts`:
  - On `signOut` success, clear `queryClient` and remove all `localStorage` draft keys belonging to the signed-out user (`SE-48`, `SE-54` to `SE-56`). Keep drafts intact when `signOut` fails (`SS-02`).

**STOP when:**

- Existing Phase 1/1b unit tests break because MSW stubs in `apps/web/mocks/` need minor field additions. Report STOP before editing `apps/web/mocks/` if outside Files.
- Any `useEffect` call sits outside `apps/web/app/hooks/` (`eslint.config.js` forbids this).
- The same step fails twice.

**Forbidden:**

- Import MSW or mock fixtures inside `apps/web/app/`.
- Call Binance APIs directly from `apps/web`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing unit tests**

Create `apps/web/app/api/backtest-ws.test.ts` testing:
1. Valid `backtest_progress`, `backtest_completed`, and `backtest_failed` frames invoke `onEvent`.
2. Close code `4401` calls `onSessionExpired` and stops reconnect timers.
3. Close code `4429` calls `onConnectionLimit` and stops reconnect timers.
4. Close code `1006` reconnects and invokes `onReconnect` on reopen.

Create `apps/web/app/hooks/useAuth.signout-guards.test.tsx` testing:
1. Successful Sign out removes user-scoped Strategy and Composite drafts from `localStorage`.
2. Failed Sign out leaves drafts intact.

Run: `pnpm --filter @crypto-force/web test -- app/api/backtest-ws.test.ts app/hooks/useAuth.signout-guards.test.tsx`.
Expected: FAIL with exit 1 on missing modules or unimplemented draft cleanup.

- [x] **Step 2: Implement WebSocket client, API updates, hooks, and screen wiring**

Implement all listed files under `apps/web/app/`. Keep all `useEffect` calls inside `apps/web/app/hooks/`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/web test -- app/api/backtest-ws.test.ts app/hooks/useAuth.signout-guards.test.tsx`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/web typecheck` and `pnpm --filter @crypto-force/web build`.
Expected: exit 0.

Run: `pnpm exec eslint apps/web/app/api/backtest-ws.ts apps/web/app/api/backtest-ws.test.ts apps/web/app/api/strategies.ts apps/web/app/api/backtest.ts apps/web/app/hooks/useStrategies.ts apps/web/app/hooks/useBacktests.ts apps/web/app/hooks/useBacktestFinishNotice.ts apps/web/app/hooks/useAuth.ts apps/web/app/hooks/useAuth.signout-guards.test.tsx apps/web/app/routes/backtest.tsx apps/web/app/routes/library.tsx`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
