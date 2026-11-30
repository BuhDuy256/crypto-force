# Task 23: Queue and Progress Bus ports and adapters

Read this file to declare the `BacktestJobQueue` and `BacktestProgressBus` ports and implement their PostgreSQL adapters (`pg-boss` and `LISTEN/NOTIFY`).

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (section `Cổng hàng đợi và bus tiến độ`).
- `docs/architecture/30-decisions.md` (`ADR-018`).
- `packages/shared/src/schemas/backtest-realtime.schema.ts`.
- `apps/api/package.json` and `apps/worker/package.json`.
- `apps/worker/src/index.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Create: `packages/shared/src/types/backtest-ports.ts`.
- Change: `packages/shared/src/index.ts`.
- Change: `apps/api/package.json` and `pnpm-lock.yaml` (add `pg-boss`).
- Create: `apps/api/src/providers/backtest/pg-boss-queue.ts`.
- Create: `apps/api/src/providers/backtest/pg-notify-bus.ts`.
- Create: `apps/api/test/strategy-backtest/queue-and-bus.test.ts`.

**Interfaces:**

- `packages/shared/src/types/backtest-ports.ts`:
  - `BACKTEST_QUEUE_NAME = 'backtest.manual'`.
  - `BACKTEST_EVENTS_CHANNEL = 'backtest_events'`.
  - `BacktestJobQueue`:
    - `start(): Promise<void>`
    - `enqueue(payload: BacktestJobPayload): Promise<{ jobId: string }>`
    - `hasActiveJob(runId: string): Promise<boolean>`
    - `stop(): Promise<void>`
  - `BacktestProgressBus`:
    - `publish(event: BacktestBusEvent): Promise<void>`
    - `subscribe(onEvent: (event: BacktestBusEvent) => void): Promise<() => Promise<void>>`
    - `close(): Promise<void>`
- `apps/api/src/providers/backtest/pg-boss-queue.ts`: export `createPgBossBacktestJobQueue({ connectionString, logger }): BacktestJobQueue`. Check payloads with `backtestJobPayloadSchema`. Configure manual backtest jobs with `retryLimit: 0`.
- `apps/api/src/providers/backtest/pg-notify-bus.ts`: export `createPgNotifyBacktestProgressBus({ connectionString, logger }): BacktestProgressBus`. Check events with `backtestBusEventSchema`. Use dedicated `pg.Client` for `LISTEN backtest_events`, reject payloads above 7,500 bytes before `NOTIFY`, and re-subscribe on connection drop.

**STOP when:**

- `pnpm --filter @crypto-force/api add pg-boss` installs a major version different from `apps/worker/package.json` (`12.x`).
- A command differs from its Expected result.
- The same step fails twice.

**Forbidden:**

- Import `apps/api` source from `apps/worker` or `packages/shared`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Add `pg-boss` to `apps/api`**

Run: `pnpm --filter @crypto-force/api add pg-boss@^12.38.2`.
Expected: exit 0. Both `apps/api/package.json` and `apps/worker/package.json` use `pg-boss` `^12.38.2`.

- [ ] **Step 2: Write failing integration tests**

Create `apps/api/test/strategy-backtest/queue-and-bus.test.ts` testing:
1. `PgNotifyBacktestProgressBus` publishes a `progress` event and a `cancel_requested` event and delivers parsed payloads to subscribers.
2. `PgNotifyBacktestProgressBus` ignores malformed JSON payloads on the channel without crashing.
3. `PgBossBacktestJobQueue` starts, creates queue `backtest.manual`, enqueues a valid `BacktestJobPayload`, returns a non-empty `jobId`, and stops cleanly.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/queue-and-bus.test.ts`.
Expected: FAIL with exit 1 on missing adapter modules.

- [ ] **Step 3: Implement ports and adapters**

Create `packages/shared/src/types/backtest-ports.ts` and export from `packages/shared/src/index.ts`.
Create `apps/api/src/providers/backtest/pg-boss-queue.ts` and `apps/api/src/providers/backtest/pg-notify-bus.ts`.

- [ ] **Step 4: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/queue-and-bus.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/shared typecheck` and `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm check:exports`.
Expected: exit 0.

Run: `pnpm exec eslint packages/shared/src/types/backtest-ports.ts packages/shared/src/index.ts apps/api/src/providers/backtest/pg-boss-queue.ts apps/api/src/providers/backtest/pg-notify-bus.ts apps/api/test/strategy-backtest/queue-and-bus.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 5: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
