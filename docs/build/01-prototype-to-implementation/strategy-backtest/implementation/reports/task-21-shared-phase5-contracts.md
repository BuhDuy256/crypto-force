# Task 21 Report: Shared Phase 5 contracts and schemas

Adds the shared Zod contracts for Phase 5 Strategy Library, Backtest, WebSocket, job, bus, and environment inputs.

## Scope

The change touches only the task's `Files` under `packages/shared`, plus its report and tracking files:

- `packages/shared/src/schemas/strategy.schema.ts` and its test.
- `packages/shared/src/schemas/composite.schema.ts` and its test.
- `packages/shared/src/schemas/backtest.schema.ts` and its test.
- `packages/shared/src/schemas/backtest-realtime.schema.ts` and its test (new).
- `packages/shared/src/schemas/env.schema.ts`.
- `packages/shared/src/index.ts`.

`graphify affected "strategyLibraryItemSchema"` and `graphify affected "backtestTimeframeSchema"` both exited 0. The affected consumers include `apps/web/app/api/strategies.ts`, `apps/web/app/api/backtest.ts`, the Phase 1 MSW fixtures under `apps/web/mocks/`, and the API and Worker environment loaders.

## Changes

- `strategy.schema.ts`: tags are capped at 5 entries with 24 characters each (`SE-94`). Library items add `revision`, `isSignalSource`, and `executableDefinition`. Create and update inputs accept the optional `executableDefinition`. Update and rename inputs accept `expectedRevision`. New exports: `deleteStrategyResponseSchema`, `strategyDetailResponseSchema`, and `strategyTagsSchema`.
- `composite.schema.ts`: `compositeInputSchema` accepts an optional positive `expectedRevision`.
- `backtest.schema.ts`: `backtestTimeframeSchema` includes `1d`. `createBacktestInputSchema` accepts an optional `unsavedDefinition`. The summary adds `score`, `profitFactor`, and `sharpeRatio`. The run detail adds `engineVersion`, `currentEngineVersion`, and `candleRange`. New exports: `backtestCandleRangeSchema` and `backtestTradesPageSchema`.
- `backtest-realtime.schema.ts`: strict `backtestWsServerEventSchema`, `backtestJobPayloadSchema`, and `backtestBusEventSchema`.
- `env.schema.ts`: `WS_BACKTEST_MAX_CONNECTIONS_PER_USER` (default 4), `BACKTEST_WORKER_CONCURRENCY` (default 2), and Worker `DATABASE_POOL_MAX` (default 10).
- `index.ts`: exports every new schema and inferred type.

New response fields on `strategyLibraryItemSchema`, `backtestResultSummarySchema`, and `backtestRunDetailSchema` are optional. This follows the plan STOP rule to keep new fields backward-compatible: the Phase 1 MSW fixtures in `apps/web/mocks/` cannot change in this task, and the optional fields keep those fixtures type-valid and schema-valid.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/shared test -- src/schemas/backtest-realtime.schema.test.ts` exited 1 with `Cannot find module './backtest-realtime.schema'` before the new schema file existed.
- With the three pre-change schema sources restored from commit `f9d1c1b` and the new tests kept, the scoped shared test run exited 1 with 6 failures:
  - 6 tags were accepted and a tag of 25 characters passed in `strategy.schema.test.ts`.
  - An item with `revision` and `isSignalSource` was rejected.
  - `expectedRevision` was rejected by `compositeInputSchema`.
  - The `1d` timeframe was rejected.
  - `backtestTradesPageSchema` was undefined.
  - A run detail with engine version, candle range, and metrics was rejected.
- The new create/update `executableDefinition` test failed before the input field existed: `expected false to be true`.
- Mutation evidence for the new negative realtime tests:
  - `userIdSchema` changed to optional: 2 tests failed (`rejects bus events with an invalid percentage or without a user or run`, `rejects a job payload without a user`).
  - `progressPercentSchema` changed to `z.number()`: 2 tests failed (the bus negative test and `rejects progress outside 0 to 100 and unknown websocket fields`).
  - The source was restored before the final check run.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/shared test` | Exit 0. 10 files, 217 tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/web typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/web test -- mocks/strategy-backtest.test.ts` | Exit 0. 11 tests passed, so the Phase 1 fixtures still parse with the optional new fields. |
| `pnpm exec eslint <10 changed shared files>` | Exit 0. |
| `pnpm exec prettier --check <10 changed shared files>` | Exit 0. |
| `pnpm check:exports` | Exit 1. One pre-existing unused export `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts`; `git grep formatRunTitle HEAD` shows it was already unused at `f9d1c1b` and this task does not touch that file. |
| `graphify update .` | Exit 0. |

`pnpm check:docs` was not run because no file under `docs/` changed except this report and the tracking tables.

## Review findings

An independent `review-change` subagent reported 5 findings. Two remain with the recorded reason below.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `BACKTEST_WORKER_CONCURRENCY` with default 2 differs from `WORKER_BACKTEST_CONCURRENCY` and the `min(4, max(1, cpus - 1))` default in ADR-018. | Kept. Task 21 Interfaces and Task 32 both name `BACKTEST_WORKER_CONCURRENCY` with default 2. Changing the name here would break the Task 32 contract. ADR-018 is outside this task's `Files`, so the documentation sync must happen in a separate docs change before Task 32. |
| 2 | `createStrategyInputSchema` and `updateStrategyInputSchema` lacked `executableDefinition`, although the `POST /api/strategies` body includes it. | Fixed. The optional nullable field is in `strategyInputShape`, with a create/update test and red evidence. |
| 3 | `score`, `profitFactor`, and `sharpeRatio` are optional on the result summary, but ADR-014 and the engine summary make them required. | Kept. Required fields would break the Phase 1 mock fixture `createMockRunResult`, which is outside `Files`, against the plan STOP rule. The fields stay optional until Task 33 updates the Web fixtures; the report records the looser contract. |
| 4 | The realtime test had no assertion that fails on a bus-event defect. | Fixed. Added negative tests for bus progress bounds, empty or missing `userId`, unknown keys, terminal events without `run`, and a job payload without `userId`; two source mutants made them fail. |
| 5 | The realtime test header claimed current consumers and omitted the test environment. | Fixed. The header names the Phase 5 consumers and states that the test is pure Zod with no fake, database, network, or timer. |

## What the checks do not prove

- The schemas exist, but no API route, worker job handler, or WebSocket gateway uses them yet. Field mapping, event delivery, and rejection behavior remain unverified until Tasks 23 to 33.
- The environment defaults are parsed by the schema but no runtime process reads the two new variables yet.
- `pnpm check:exports` still fails on the pre-existing `formatRunTitle` export. This task neither caused nor fixed that failure.
