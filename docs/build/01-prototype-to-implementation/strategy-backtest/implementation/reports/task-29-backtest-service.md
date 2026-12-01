# Task 29 Report: Backtest orchestration service

Adds the API service that snapshots a manual Backtest run, enforces the rate and candle limits, hands the run to the job queue, and resolves the cancellation race through the progress bus.

## Scope

- `apps/api/src/services/backtest.service.ts` (new).
- `apps/api/test/strategy-backtest/backtest-service.test.ts` (new).
- This report, the task file, and the two tracking tables.

No route, controller, error handler, or Web client calls this service yet. Task 30 consumes it.

## Changes

- `DEFAULT_CANCEL_TIMEOUT_MS` is `30_000` (BT-86) and `MAX_BACKTEST_CANDLES` is `500_000` (BT-77). Both are exported as the task file requires.
- `createRun` enforces the `backtest` rate limit, then estimates the trading candle count with the same formula as `apps/worker/src/services/candle-loader.ts`, and rejects a range over `500_000` candles with `400 CANDLE_LIMIT_EXCEEDED` before any repository or queue call.
- The strategy snapshot comes from the Library item (`library`, current version, rules, and executable definition), from `unsavedRules`/`unsavedDefinition` (`unsaved`), or from the request name (`builtin`). The snapshot keeps the pair, timeframe, dates, capital, fee, slippage, and `ENGINE_VERSION`.
- `createRunningRun` conflicts map to `BacktestAlreadyRunningError` (`409 BACKTEST_ALREADY_RUNNING`), which extends `AppError` and carries `activeRun` as a `BacktestRun`. When the repository reports a conflict but finds no active run, the service retries the insert once. If the second attempt still reports no active run, one read looks for the run that now holds the lock. An unresolvable conflict becomes `500 INTERNAL_ERROR`, never a 409 without `activeRun`.
- A failed `jobQueue.enqueue` calls `markEnqueueFailed` and then throws `500 INTERNAL_ERROR`. The stored failure code is `INTERNAL_ERROR` because the HTTP contract has no queue-specific code. The `backtest.failed` log carries `pair`, `timeframe`, `strategyKind`, and `engineVersion` beside `runId`, `userId`, `status`, and `failureCode`.
- A successful enqueue logs `backtest.enqueued` with `runId`, `userId`, `jobId`, `pair`, `timeframe`, `strategyKind`, and `engineVersion`, then returns the running `BacktestRun`.
- `listRuns`, `getActiveRun`, `getRunDetail`, and `listTrades` validate their output with the shared schemas. `getRunDetail` attaches `engineVersion`, `currentEngineVersion`, and `candleRange` when the four candle columns exist.
- `cancelRun` returns a terminal row as it is (`BT-85`). Otherwise it publishes `cancel_requested` on `BacktestProgressBus`, subscribes, and re-reads the row on each event until a terminal status arrives or `cancelTimeoutMs` expires. A timeout clears `cancel_requested_at` and throws `504 CANCEL_TIMEOUT` with the approved BT-86 message "Could not cancel the backtest. Try again.".
- The trade mapper formats `openedAt` and `heldDuration` like the prototype trades table (`docs/design/prototype/screens/Backtest.dc.html` lines 472 and 484). A null risk level falls back to the entry price because the shared trade contract requires a positive number.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts` exited 1 with `Cannot find module '../../src/services/backtest.service' imported from .../backtest-service.test.ts`.

That run proves only that the import was absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to the product file, ran the scoped test file, and restored the file. Each mutation made at least one test fail.

| Mutation | Failing test |
| --- | --- |
| Make the candle guard compare against `Number.MAX_SAFE_INTEGER`. | `rejects a 1m range over the candle limit before creating the run or enqueueing` |
| Skip `markEnqueueFailed` when the enqueue throws. | `records the enqueue failure and frees the active-run lock when the enqueue throws` |
| Return the first read row regardless of status. | `returns the completed run when it finishes before cancellation takes effect` and `clears the cancel request and throws CANCEL_TIMEOUT when the worker keeps running` |
| Skip `clearCancelRequest` on the cancel timeout. | `clears the cancel request and throws CANCEL_TIMEOUT when the worker keeps running` |
| Rethrow the repository conflict without mapping it. | `returns the active run with the 409 conflict contract` |
| Allow only one insert attempt when the conflict has no active run. | `retries the insert when the conflict reports no active run` |
| Skip the active-run read after two conflicts without a run. | `reads the active run instead of returning a 409 without it` |
| Use the request name for a Library snapshot. | `snapshots the Library item instead of the request name` |
| Mark a built-in run as unsaved. | `keeps a built-in run when the request has no unsaved rules or definition` |

I also broke the two doubles that carry state:

| Fault in the double | Failing test |
| --- | --- |
| The progress bus fake drops the terminal event. | `returns the completed run when it finishes before cancellation takes effect` |
| The job queue fake rejects the second enqueue. | `records the enqueue failure and frees the active-run lock when the enqueue throws` |

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts` | Exit 0. 9 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint` on the two changed TypeScript files | Exit 0. |
| `pnpm exec prettier --check` on the six changed files | Exit 0. |
| `graphify update .` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review findings

The first independent `review-change` round reported eleven findings. Eight are closed. Three stay open with a reason; each needs a file outside this task's `Files`.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `getRunDetail` always returned `result: null`, so a completed run shows no summary or chart. | Open. The run columns already hold the summary metrics, and `avgNetPerTradeUsd`, `avgCostPerTradeUsd`, `vsBuyAndHoldPts`, and `costShareOfGrossPercent` can be derived from them; `trades` can be read through `listTradesPage`. The blocker is `priceSeries`: `backtest_run_series` stores no price candles, and the summary schema requires at least two candles with MA values that no table holds. Adding a price-series column changes `apps/api/src/database/schema/backtest.ts`, the migration, the Worker writer, and the repository, all outside this task's `Files`. The `priceSeries` field already exists in `packages/shared`. |
| 2 | `listTrades` invented a stop loss and take profit when the column is null. | Open. `backtestTradeSchema` requires two positive numbers, while `backtest_trades.stop_loss` and `take_profit` are nullable because the engine allows a run without a risk setting. The fallback now uses the entry price for both levels and the comment states it. Making the levels nullable changes `packages/shared`, outside this task's `Files`. |
| 3 | A conflict without `activeRun` returned a 409 that the Web cannot parse. | Closed. The service retries the insert once, then reads the active run from the repository. A conflict that still cannot name a run returns `500 INTERNAL_ERROR` (tests `retries the insert when the conflict reports no active run` and `reads the active run instead of returning a 409 without it`). |
| 4 | `QUEUE_UNAVAILABLE` had no requirement source. | Closed. The stored failure code is `INTERNAL_ERROR`, the 500 code from the HTTP contract. |
| 5 | The test header did not name the mutants or the state that the fakes omit. | Closed. The header now names the mutants, the two broken doubles, and the unique index, terminal update, and `LISTEN/NOTIFY` behaviour that the fakes omit. |
| 6 | The 504 message did not match the approved BT-86 toast. | Closed. The message is "Could not cancel the backtest. Try again.". |
| 7 | `createRun` accepts `idempotencyKey` and ignores it. | Open. No column or repository method in this task's `Files` stores the key. Task 30 must wire the header, or a later task must add the storage. |
| 8 | Test 3 used the production 30-second timeout, while the header said the tests inject a short timeout. | Closed. Test 3 injects `cancelTimeoutMs: 1_000`; test 4 injects `25`. |
| 9 | The header pointed to a report file that did not exist. | Closed. This report is that file. |
| 10 | The enqueue test name claimed the run becomes `failed`, but the assertion did not check that state. | Closed. The name now says what the assertions check: the failure is recorded and the active-run lock is freed. |
| 11 | The `backtest.failed` log omitted the fields that the observability table requires for a failed run. | Closed. The log now carries `pair`, `timeframe`, `strategyKind`, and `engineVersion`. |

A second independent `review-change` round reported the following findings.

| # | Finding | Resolution |
| --- | --- | --- |
| 12 | The open finding 1 reason named the per-trade averages and `packages/shared` as blockers. | Closed. The reason now names `priceSeries` as the only blocker and the schema, migration, Worker writer, and repository files that must change. |
| 13 | The Library and built-in snapshot branches and the four read methods had no test, while the report described them. | Partly closed. Two snapshot tests are added. `listRuns`, `getActiveRun`, `getRunDetail`, `listTrades`, and the trade mapper stay untested in this task; the limits section now says so. |
| 14 | The retry tests asserted the loop bound and the read count, values with no requirement source. | Closed. Both tests now assert only the response. |
| 15 | The doubles had no fault evidence. | Closed. A progress bus that drops the terminal event and a job queue that rejects the second enqueue each fail a test; the header records both. |
| 16 | `backtest.cancel_requested` has no `jobId`, which the observability table requires at API log points. | Open. The API does not store the `pg-boss` job id, so neither the cancel log nor the enqueue-failure log can carry it. Adding the column and repository method is outside `Files`. |
| 17 | "like the approved table" did not name its source. | Closed. It now links the prototype lines 472 and 484. |
| 18 | Step 4 was checked before the commit. | Kept. Task 28 set the same checkbox before its commit, and the commit follows this report in the same delivery. |
| 19 | The Prettier evidence covered two of the six changed files. | Closed. Prettier ran on all six. |
| 20 | The first test name claimed more repository calls than the assertion counts. | Closed. The name now names the two calls that the test counts. |
| 21 | The run mapper duplicates `strategy.service.ts`. | Open. Extracting it needs a shared module outside `Files`. The limits section records the duplication. |

## What the checks do not prove

- No route, controller, error handler, or Web client calls these methods. Task 30 must prove the HTTP status, the `activeRun` body, the `X-Retry-After` header, and session isolation.
- The repository, queue, and bus are fakes. They do not prove the partial unique index, the transactional terminal update, the real `LISTEN/NOTIFY` delivery, or the database round trips.
- The tests inject a 1,000 ms and a 25 ms cancel timeout. They do not prove the production 30-second timeout, a slow machine, or a delayed event from the real bus.
- The Library and built-in snapshot branches have one test each. `listRuns`, `getActiveRun`, `getRunDetail`, `listTrades`, and the trade mapper have no scoped test. Task 34 covers the flow end to end.
- `getRunDetail` returns no result summary. Task 34 cannot inspect metrics on a completed run until the storage carries the price candles.
- A built-in run stores no executable definition, because no shared or engine constant defines the built-in MA Crossover parameters. The Worker cannot execute a built-in run until that definition exists. An unsaved strategy also needs the Web to send `unsavedDefinition`; `unsavedRules` alone is not executable.
- A run without a risk setting shows the entry price as its stop loss and take profit in the trade page. The stored columns keep the absence.
- `Idempotency-Key` has no durable effect.
- `backtest.cancel_requested` and the enqueue-failure `backtest.failed` log carry no `jobId` because the API does not store the `pg-boss` job id. The observability table requires it at API log points.
- The run mapper duplicates `signedPercent`, `resultLabelOf`, and `toBacktestRun` from `strategy.service.ts`. A format change needs both files until a shared module owns the mapping.
- The conflict retry assumes the second insert can succeed after the first conflict reported no active run. The tests do not cover two simultaneous conflicts, a database error on the retry, more than one account racing, or the 500 branch when the active-run read is also empty.
