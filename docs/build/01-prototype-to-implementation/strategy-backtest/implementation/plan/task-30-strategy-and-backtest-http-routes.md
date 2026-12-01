# Task 30: Strategy, Composite, and Backtest HTTP routes

Read this file to declare and wire the Strategy, Composite, and Backtest Express controllers and routes, and check all HTTP integration contracts.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (sections `Endpoint Strategy Library và Composite Builder` and `Endpoint Backtest`).
- `apps/api/src/api/routes/index.ts`.
- `apps/api/src/api/routes/market-data.route.ts`.
- `apps/api/src/api/controllers/market-data.controller.ts`.
- `apps/api/src/api/middlewares/session.middleware.ts`.
- `apps/api/src/api/middlewares/error-handler.middleware.ts`.
- `apps/api/src/app.ts` and `apps/api/src/index.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/api/controllers/strategy.controller.ts`.
- Create: `apps/api/src/api/routes/strategy.route.ts`.
- Create: `apps/api/src/api/controllers/backtest.controller.ts`.
- Create: `apps/api/src/api/routes/backtest.route.ts`.
- Change: `apps/api/src/api/middlewares/error-handler.middleware.ts` (support `409` `activeRun` payload and `429` `X-Retry-After` header on `AppError`).
- Change: `apps/api/src/api/routes/index.ts` (mount `/strategies`, `/composites`, `/backtests`).
- Change: `apps/api/src/app.ts` (inject `strategyService` and `backtestService`, and add static route templates to `httpLogPath`).
- Change: `apps/api/src/index.ts` (instantiate repositories, queue, bus, and services, and close queue and bus on shutdown).
- Create: `apps/api/test/strategy-backtest/http-contracts.test.ts`.

**Interfaces:**

- `strategy.route.ts` mounts under `/api/strategies` and `/api/composites`, all behind `requireSession`:
  - `POST /api/strategies/preview`, `GET /api/strategies`, `GET /api/strategies/:id`, `POST /api/strategies`, `PATCH /api/strategies/:id`, `PATCH /api/strategies/:id/rename`, `POST /api/strategies/:id/duplicate`, `DELETE /api/strategies/:id`, `POST /api/strategies/:id/restore`, `POST /api/strategies/:id/signal-source`, `POST /api/composites`, `PATCH /api/composites/:id`.
- `backtest.route.ts` mounts under `/api/backtests`, all behind `requireSession` with `Cache-Control: no-store`:
  - `GET /api/backtests`, `GET /api/backtests/active`, `GET /api/backtests/:id`, `GET /api/backtests/:id/trades`, `POST /api/backtests`, `POST /api/backtests/:id/cancel`.
- Check all bodies, queries, and UUID path params with Zod. Return `400 INVALID_BODY` or `400 INVALID_QUERY` on invalid input.
- Never log raw request bodies, URLs, or tokens in `httpLogPath`. Normalize `:id` segments to `/api/strategies/:id`, `/api/composites/:id`, and `/api/backtests/:id`.

**STOP when:**

- Existing Auth or Market Data tests in `apps/api` regress due to `createApp` signature changes. Report STOP if unrelated test files need edits.
- The same step fails twice.

**Forbidden:**

- Access `database` or `repositories` from controllers or routes.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing HTTP integration tests**

Create `apps/api/test/strategy-backtest/http-contracts.test.ts` testing:
1. Unauthenticated requests to Strategy and Backtest routes return `401 UNAUTHENTICATED` even when body is invalid.
2. Library versioning (`POST`, `PATCH`, `PATCH /rename`), optimistic lock conflict (`409 STRATEGY_CONFLICT`), and ownership isolation (`404 STRATEGY_NOT_FOUND` for User B).
3. Delete returns `undoExpiresAt`. Restore works inside 15 s and returns `410 RESTORE_WINDOW_EXPIRED` after 15 s.
4. URL import with `http://127.0.0.1` and redirect to `http://169.254.169.254` both return `400 URL_NOT_PUBLIC`.
5. Two concurrent `POST /api/backtests` calls return one `201` and one `409 BACKTEST_ALREADY_RUNNING` with `activeRun`.
6. Calling `POST /api/backtests` 11 times in one minute returns `429 RATE_LIMITED` with `X-Retry-After`.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts`.
Expected: FAIL with exit 1 on missing routes or `404 NOT_FOUND`.

- [x] **Step 2: Implement controllers, routes, and app wiring**

Create the controllers and routes, update `error-handler.middleware.ts`, `api/routes/index.ts`, `app.ts`, and `index.ts`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api test -- test/smoke.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/api/controllers/strategy.controller.ts apps/api/src/api/routes/strategy.route.ts apps/api/src/api/controllers/backtest.controller.ts apps/api/src/api/routes/backtest.route.ts apps/api/src/api/middlewares/error-handler.middleware.ts apps/api/src/api/routes/index.ts apps/api/src/app.ts apps/api/src/index.ts apps/api/test/strategy-backtest/http-contracts.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
