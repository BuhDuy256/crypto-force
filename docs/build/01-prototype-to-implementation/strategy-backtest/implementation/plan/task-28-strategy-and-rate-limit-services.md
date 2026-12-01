# Task 28: Rate-limit service and Strategy Library service

Read this file to implement PostgreSQL-backed API rate limiting and the Strategy and Composite domain service.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (section `Endpoint Strategy Library và Composite Builder`).
- `docs/architecture/23-security.md` (section `Quyết định`, row `Rate limit thao tác ghi và tạo preview`).
- `apps/api/src/database/schema/auth.ts` (`rateLimit` table).
- `apps/api/src/repositories/strategy.repository.ts`.
- `apps/api/src/providers/strategy/safe-url-fetcher.ts`.
- `apps/api/src/errors/app-error.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/repositories/rate-limit.repository.ts`.
- Create: `apps/api/src/services/rate-limit.service.ts`.
- Create: `apps/api/src/services/strategy.service.ts`.
- Create: `apps/api/test/strategy-backtest/strategy-service.test.ts`.

**Interfaces:**

- `apps/api/src/repositories/rate-limit.repository.ts`:
  - Export `createRateLimitRepository(db: Database)` with `consume(key: string, windowMs: number, maxRequests: number, nowMs: number): Promise<{ allowed: boolean; retryAfterSec: number }>` operating on the `rate_limit` table inside an atomic SQL upsert.
- `apps/api/src/services/rate-limit.service.ts`:
  - Export `createRateLimitService({ repository, now })` with `assertWithinLimit(bucket: 'preview' | 'backtest', userId: string): Promise<void>`.
  - Key prefixes: `api:preview:<userId>` and `api:backtest:<userId>`, limit 10 requests per 60,000 ms. Throw `AppError` (HTTP `429`, code `'RATE_LIMITED'`, attaching `retryAfterSec`).
- `apps/api/src/services/strategy.service.ts`:
  - Export `createStrategyService({ strategyRepository, backtestRepository, safeUrlFetcher, rateLimitService, logger })` returning methods for all 12 Strategy and Composite operations:
    - `preview(userId, request, signal?)`: enforces `preview` rate limit. For `inputMode: 'url'` it calls `safeUrlFetcher.fetchText`. It extracts deterministic supported indicator rules (`MA`, `RSI`, `Bollinger Bands`, `Support / Resistance`) and `executableDefinition`, and rejects pages without extractable rules (`422 PREVIEW_NO_STRATEGY`).
    - `list(userId, filters?)`, `getDetail(userId, id)` (attaches recent runs for drawer `SL-05`), `create(userId, input, idempotencyKey?)`, `update(userId, id, input)`, `rename(userId, id, input)`, `duplicate(userId, id)`, `delete(userId, id)`, `restore(userId, id)`, `setSignalSource(userId, id)`, `createComposite(userId, input)`, `updateComposite(userId, id, input)`.
  - Normalize Weighted composite weights to sum to `1` (`BT-66`). Generate unique composite names (`MA + RSI`, `MA + RSI 2`). Map `StrategyRepositoryError` and `SafeUrlFetchError` to `AppError` with exact HTTP status codes from `22-api-endpoints.md`.

**STOP when:**

- A rate-limit key can collide with Better Auth keys in `rate_limit` (must always use `api:preview:` or `api:backtest:` prefix).
- The same step fails twice.

**Forbidden:**

- Access `db` directly inside `strategy.service.ts` or `rate-limit.service.ts` (use repositories per `eslint.config.js`).
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing service tests**

Create `apps/api/test/strategy-backtest/strategy-service.test.ts` testing:
1. Rate limit allows 10 preview calls for `user-1` and throws `429 RATE_LIMITED` with positive `retryAfterSec` on call 11 while `user-2` stays allowed.
2. URL preview passes through `SafeUrlFetcher` and maps `URL_NOT_PUBLIC` to HTTP `400` and `PREVIEW_TIMEOUT` to HTTP `504`.
3. Composite create normalizes Weighted weights `[1, 1]` to `[0.5, 0.5]` and rejects strategy IDs on `updateComposite` with `404 STRATEGY_NOT_FOUND`.
4. Repository errors (`STRATEGY_CONFLICT`, `LIBRARY_LIMIT_REACHED`, `RESTORE_WINDOW_EXPIRED`, `STRATEGY_NOT_FOUND`) map to exact HTTP statuses (`409`, `409`, `410`, `404`).

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts`.
Expected: FAIL with exit 1 on missing service modules.

- [x] **Step 2: Implement rate-limit repository, rate-limit service, and strategy service**

Create `apps/api/src/repositories/rate-limit.repository.ts`, `apps/api/src/services/rate-limit.service.ts`, and `apps/api/src/services/strategy.service.ts`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/repositories/rate-limit.repository.ts apps/api/src/services/rate-limit.service.ts apps/api/src/services/strategy.service.ts apps/api/test/strategy-backtest/strategy-service.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
