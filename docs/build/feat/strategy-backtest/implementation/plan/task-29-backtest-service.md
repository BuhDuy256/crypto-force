# Task 29: Backtest orchestration service

Read this file to implement the Backtest API service that wires `BacktestRepository`, `StrategyRepository`, `BacktestJobQueue`, `BacktestProgressBus`, and `RateLimitService`.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/20-state-machine.md` (section `Vòng đời Backtest Run`).
- `docs/architecture/22-api-endpoints.md` (sections `Endpoint Backtest` and `Trường log observability cho Backtest`).
- `apps/api/src/repositories/backtest.repository.ts`.
- `apps/api/src/repositories/strategy.repository.ts`.
- `apps/api/src/services/rate-limit.service.ts`.
- `packages/shared/src/types/backtest-ports.ts`.
- `packages/engine/src/index.ts` (`ENGINE_VERSION`).
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `apps/api/src/services/backtest.service.ts`.
- Create: `apps/api/test/strategy-backtest/backtest-service.test.ts`.

**Interfaces:**

- Export `DEFAULT_CANCEL_TIMEOUT_MS = 30_000` (`BT-86`) and `MAX_BACKTEST_CANDLES = 500_000` (`BT-77`).
- Export `createBacktestService({ backtestRepository, strategyRepository, jobQueue, progressBus, rateLimitService, logger, now, cancelTimeoutMs? })` returning `BacktestService`:
  - `createRun(userId: string, input: CreateBacktestInput, idempotencyKey?: string): Promise<BacktestRun>`:
    1. Enforce `backtest` rate limit (`429 RATE_LIMITED`).
    2. Check estimated candle count for `(timeframe, from, to)` against `500_000` (`400 CANDLE_LIMIT_EXCEEDED`).
    3. Resolve strategy snapshot and `strategyOrigin`: `'library'` (load from `strategyRepository.findByIdForUser`, throw `404 STRATEGY_NOT_FOUND` if missing), `'unsaved'` (when `strategyId === null` and `unsavedDefinition`/`unsavedRules` supplied), or `'builtin'`.
    4. Call `backtestRepository.createRunningRun`. Map conflict to `AppError` `409 BACKTEST_ALREADY_RUNNING` carrying `activeRun`.
    5. Enqueue `BacktestJobPayload` on `jobQueue`. If enqueue throws, call `backtestRepository.markEnqueueFailed` and rethrow `500 INTERNAL_ERROR`.
    6. Log structured `pino` event `backtest.enqueued` with `runId`, `userId`, `jobId`, `pair`, `timeframe`, `strategyKind`, `engineVersion`.
  - `listRuns(userId: string, filters?: { strategyId?: string; limit?: number }): Promise<BacktestRunListResponse>`.
  - `getActiveRun(userId: string): Promise<ActiveBacktestResponse>`.
  - `getRunDetail(userId: string, runId: string): Promise<BacktestRunDetail>` (attaches `currentEngineVersion: ENGINE_VERSION`. Throws `404 RUN_NOT_FOUND` if missing).
  - `listTrades(userId: string, runId: string, page: number, pageSize: number): Promise<BacktestTradesPage>` (throws `404 RUN_NOT_FOUND` if missing).
  - `cancelRun(userId: string, runId: string): Promise<BacktestRun>`:
    1. Call `backtestRepository.requestCancel(userId, runId)`. Throw `404 RUN_NOT_FOUND` if `null`.
    2. If row is already terminal (`completed`, `failed`, or `cancelled`), return it immediately (`BT-85`, `BT-112`).
    3. Publish `cancel_requested` on `progressBus` and log `backtest.cancel_requested`.
    4. Wait for terminal status via `progressBus` subscription plus repository check until `cancelTimeoutMs`. Return the actual terminal row (`cancelled`, `completed`, or `failed`) when it arrives.
    5. If timeout expires while still `running`, call `backtestRepository.clearCancelRequest` and throw `504 CANCEL_TIMEOUT` (`BT-86`).

**STOP when:**

- A test relies on a 30-second real wait instead of injecting a short `cancelTimeoutMs`.
- The same step fails twice.

**Forbidden:**

- Access `db` directly inside `backtest.service.ts`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing service tests**

Create `apps/api/test/strategy-backtest/backtest-service.test.ts` testing:
1. `createRun` rejects a `1m` range exceeding 500,000 candles with `400 CANDLE_LIMIT_EXCEEDED` before touching the repository or queue.
2. `createRun` marks the run failed if `jobQueue.enqueue` throws, freeing the active-run lock.
3. `cancelRun` returns `completed` when a run finishes before cancellation takes effect (`BT-85`, `BT-112`).
4. `cancelRun` clears `cancel_requested_at` and throws `504 CANCEL_TIMEOUT` when the worker does not stop within injected `cancelTimeoutMs` (`BT-86`).

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts`.
Expected: FAIL with exit 1 on missing service module.

- [x] **Step 2: Implement `BacktestService`**

Create `apps/api/src/services/backtest.service.ts`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/services/backtest.service.ts apps/api/test/strategy-backtest/backtest-service.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
