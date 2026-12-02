# Task 21: Shared Phase 5 contracts and schemas

Read this file to sync shared Zod contracts, WebSocket event schemas, job payloads, and environment schemas for Phase 5.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (sections `Endpoint Strategy Library và Composite Builder`, `Endpoint Backtest`, `Kênh WebSocket tiến độ Backtest`, and `Cổng hàng đợi và bus tiến độ`).
- `packages/shared/src/schemas/strategy.schema.ts`.
- `packages/shared/src/schemas/composite.schema.ts`.
- `packages/shared/src/schemas/backtest.schema.ts`.
- `packages/shared/src/schemas/env.schema.ts`.
- `packages/shared/src/index.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `packages/shared/src/schemas/strategy.schema.ts`.
- Change: `packages/shared/src/schemas/strategy.schema.test.ts`.
- Change: `packages/shared/src/schemas/composite.schema.ts`.
- Change: `packages/shared/src/schemas/composite.schema.test.ts`.
- Change: `packages/shared/src/schemas/backtest.schema.ts`.
- Change: `packages/shared/src/schemas/backtest.schema.test.ts`.
- Create: `packages/shared/src/schemas/backtest-realtime.schema.ts`.
- Create: `packages/shared/src/schemas/backtest-realtime.schema.test.ts`.
- Change: `packages/shared/src/schemas/env.schema.ts`.
- Change: `packages/shared/src/index.ts`.

**Interfaces:**

- `strategy.schema.ts`: enforce tag cap of 5 tags and max 24 characters per tag (`SE-94`). Add `revision` (positive integer), `isSignalSource` (boolean), and optional `executableDefinition` (`executableStrategyDefinitionSchema.nullable()`) to `strategyLibraryItemSchema`. Add optional `expectedRevision` to `updateStrategyInputSchema` and `renameStrategyInputSchema`. Export `deleteStrategyResponseSchema` (`deletedId`, `undoExpiresAt`) and `strategyDetailResponseSchema` (extends item with `recentRuns`).
- `composite.schema.ts`: add optional `expectedRevision` (positive integer) to `compositeInputSchema`.
- `backtest.schema.ts`: add `'1d'` to `backtestTimeframeSchema`. Add optional `unsavedDefinition` (`executableStrategyDefinitionSchema`) to `createBacktestInputSchema`. Add `engineVersion`, `currentEngineVersion`, `candleRange` (`firstTimeSec`, `lastTimeSec`, `candleCount`, `missingCandleCount`), and `score`, `profitFactor`, `sharpeRatio` to `backtestRunDetailSchema` and `backtestResultSummarySchema`. Export `backtestTradesPageSchema` (`items`, `page`, `pageSize`, `total`).
- `backtest-realtime.schema.ts`: export strict schemas `backtestWsServerEventSchema` (`backtest_progress`, `backtest_completed`, `backtest_failed`, `backtest_cancelled`, `heartbeat`, `error`), `backtestJobPayloadSchema` (`runId`, `userId`, `origin: 'manual'`, `enqueuedAt`), and `backtestBusEventSchema` (`progress`, `completed`, `failed`, `cancelled`, `cancel_requested`).
- `env.schema.ts`: add `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` (positive int, default `4`) to `apiEnvSchema`. Add `BACKTEST_WORKER_CONCURRENCY` (positive int, default `2`) and `DATABASE_POOL_MAX` (positive int, default `10`) to `workerEnvSchema`.

**STOP when:**

- A command differs from its Expected result.
- A downstream workspace breaks because an existing Phase 1 mock fixture lacks a new required field. Keep new fields backward-compatible or report STOP before editing files outside Files.
- The same step fails twice.

**Forbidden:**

- Change files outside Files.
- Delete, skip, or weaken a test or check.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.
- Run `pnpm check` without user permission.

- [x] **Step 1: Check shared symbol impact**

Run: `graphify affected "strategyLibraryItemSchema"` and `graphify affected "backtestTimeframeSchema"`.
Expected: exit 0. Record affected consumers in the task report.

- [x] **Step 2: Write failing schema tests**

Add unit tests before editing schema source files:

```ts
import { expect, test } from 'vitest';
import {
  backtestBusEventSchema,
  backtestJobPayloadSchema,
  backtestWsServerEventSchema,
} from './backtest-realtime.schema';

test('validates backtest job payload and progress bus events', () => {
  expect(
    backtestJobPayloadSchema.safeParse({
      runId: 'run-1',
      userId: 'user-1',
      origin: 'manual',
      enqueuedAt: '2026-11-30T00:00:00.000Z',
    }).success,
  ).toBe(true);
  expect(
    backtestBusEventSchema.safeParse({
      type: 'cancel_requested',
      runId: 'run-1',
      userId: 'user-1',
      requestedAt: '2026-11-30T00:01:00.000Z',
    }).success,
  ).toBe(true);
  expect(
    backtestWsServerEventSchema.safeParse({
      type: 'backtest_progress',
      runId: 'run-1',
      progressPercent: 45,
      updatedAt: '2026-11-30T00:01:00.000Z',
    }).success,
  ).toBe(true);
});
```

Also add tests in `strategy.schema.test.ts` (tag limit 5 and max 24 chars, `expectedRevision`), `composite.schema.test.ts` (`expectedRevision`), and `backtest.schema.test.ts` (`'1d'` timeframe, `backtestTradesPageSchema`).

Run: `pnpm --filter @crypto-force/shared test -- src/schemas/backtest-realtime.schema.test.ts`.
Expected: FAIL with exit 1 on missing `./backtest-realtime.schema`.

- [x] **Step 3: Implement shared schemas and exports**

Update `strategy.schema.ts`, `composite.schema.ts`, `backtest.schema.ts`, `env.schema.ts`, create `backtest-realtime.schema.ts`, and export all new schemas and inferred types from `packages/shared/src/index.ts`.

- [x] **Step 4: Run scoped checks**

Run: `pnpm --filter @crypto-force/shared test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/shared typecheck`.
Expected: exit 0.

Run: `pnpm --filter @crypto-force/web typecheck` and `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm check:exports`.
Expected: exit 0.

Run: `pnpm exec eslint packages/shared/src/schemas/strategy.schema.ts packages/shared/src/schemas/composite.schema.ts packages/shared/src/schemas/backtest.schema.ts packages/shared/src/schemas/backtest-realtime.schema.ts packages/shared/src/schemas/env.schema.ts packages/shared/src/index.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 5: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
