# Task 23 Report: Queue and Progress Bus ports and adapters

Declares the `BacktestJobQueue` and `BacktestProgressBus` ports, adds `pg-boss` to `apps/api`, and implements the `pg-boss` and `LISTEN/NOTIFY` adapters with integration tests on real PostgreSQL.

## Scope

The change touches only the task's `Files`, plus its report and tracking updates:

- `packages/shared/src/types/backtest-ports.ts` (new).
- `packages/shared/src/index.ts` (exports the constants and port types).
- `apps/api/package.json` and `pnpm-lock.yaml` (`pg-boss@^12.38.2`, the same range as `apps/worker`).
- `apps/api/src/providers/backtest/pg-boss-queue.ts` (new).
- `apps/api/src/providers/backtest/pg-notify-bus.ts` (new).
- `apps/api/test/strategy-backtest/queue-and-bus.test.ts` (new).

No service, route, or worker wiring uses these adapters yet. Tasks 29, 31, and 32 consume them.

## Changes

- `backtest-ports.ts` declares `BACKTEST_QUEUE_NAME = 'backtest.manual'`, `BACKTEST_EVENTS_CHANNEL = 'backtest_events'`, `BacktestJobQueue`, and `BacktestProgressBus`.
- `createPgBossBacktestJobQueue` starts `pg-boss`, creates the `backtest.manual` queue with `retryLimit: 0`, validates each payload with `backtestJobPayloadSchema`, sends the job with `retryLimit: 0`, and reports a job as active while its state is `created`, `retry`, or `active`. The lookup matches the payload's `runId`, so a job for another run is not active.
- `createPgNotifyBacktestProgressBus` publishes validated events with `pg_notify` on `backtest_events` and rejects a JSON payload above 7,500 bytes before the call. A dedicated `pg.Client` keeps the `LISTEN` connection. A malformed JSON payload and a payload that fails `backtestBusEventSchema` are logged and dropped, so the subscription stays alive. A dropped connection schedules a new `LISTEN`. `close()` is idempotent, and `subscribe()` after `close()` rejects.
- `stop()` waits for an in-flight `start()` before it stops `pg-boss`.
- The six integration tests use the real `pg-boss` schema in `<POSTGRES_DB>_test`. A second `pg-boss` instance in the queue test is a real program on the same queue: it claims the job, so the adapter's active state is observable, and completes it, so the finished state is observable.

## Pre-implementation failure evidence

- Before the adapter modules existed, `pnpm --filter @crypto-force/api test -- test/strategy-backtest/queue-and-bus.test.ts` exited 1 with `Cannot find module '../../src/providers/backtest/pg-boss-queue'`. That run proves only that the imports were absent, so I also changed the adapters after the tests passed. Each mutation below made at least one test fail. I restored every mutation and ran the six tests green again.

| Temporary mutation | Failing assertion |
| --- | --- |
| `publish` sends `pg_notify` on `backtest_events_mutated`. | Test 1 received `[]` instead of the two events. |
| The malformed-JSON catch block rethrows. | Test 2 failed with an uncaught `SyntaxError` from the notification handler. |
| `ACTIVE_JOB_STATES` contains only `created`. | Test 3 failed at `expect(await queue.hasActiveJob(payload.runId)).toBe(true)` after the job was fetched. |
| `ACTIVE_JOB_STATES` also contains `completed`. | Test 3 failed at `expect(await queue.hasActiveJob(payload.runId)).toBe(false)` after the job was completed. |
| `hasActiveJob` looks up `data: {}` instead of `data: { runId }`. | Test 3 failed at `expect(await queue.hasActiveJob(randomUUID())).toBe(false)`. |
| `enqueue` returns `{ jobId: '' }`. | Test 3 failed at `expect(jobId).not.toBe('')`. |
| The bus delivers a value that fails `backtestBusEventSchema` to subscribers. | Test 2 received the invalid `{"type":"progress"}` event next to the valid event. |
| The size limit is raised to 9,000 bytes. | Test 4 failed because PostgreSQL raised `payload string too long` instead of the 7,500-byte error. |
| The `closed` check in `subscribe` is removed. | Test 6 failed because `subscribe()` resolved after `close()`. |
| The `closing` promise is not reused. | Test 6 failed with `Called end on pool more than once`. |

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/queue-and-bus.test.ts` | Exit 0. 6 tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint <5 changed TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed files>` | Exit 0. |
| `pnpm check:exports` | Exit 1. The only finding is the pre-existing `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts:129`. No finding points to a task 23 file. |
| `graphify update .` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. No finding points to a task 23 file. |

## Review findings

An independent `review-change` subagent reported two medium and nine low findings. All are fixed.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | The `ACTIVE_JOB_STATES` filter was never exercised: a job stayed `created` for the whole test. | Added a real `pg-boss` worker that fetches the job (state `active`) and completes it (state `completed`), with an assertion for each state. The two filter mutations in the table above fail the test. |
| 2 | The boundary schema checks had no test. | Added the invalid event payload in test 2 and the invalid job payload test. The two parse mutations fail the test. |
| 3 | The 7,500-byte rejection had no test. | Added test 4. The raised-limit mutation fails it. |
| 4 | The literal queue name `backtest.manual` was never asserted; the task requires this name. | The new `pg-boss` worker fetches from the literal `'backtest.manual'`, so a renamed queue fails test 3. |
| 5 | The job-id UUID regex pinned a `pg-boss` detail; the task requires only a non-empty `jobId`. | The helper now asserts `jobId` is not empty. |
| 6 | `vi.waitFor` used the 1,000 ms default for a PostgreSQL round trip. | Tests 1 and 2 use a 5,000 ms `waitFor` timeout and a 10,000 ms test timeout. |
| 7 | The queue test name did not tell what its assertions check. | Renamed to "reports a job in the backtest.manual queue as active until it completes". |
| 8 | The test header sent the reader to a report that did not exist yet, and did not name the source of the expected results. | The header names the task file and the strict contracts, and this report now exists. |
| 9 | `subscribe()` after `close()` resolved as if it were listening, so progress was lost without an error. | `subscribe()` now rejects with `Backtest progress bus is closed.` Test 6 checks the rejection. |
| 10 | `close()` rejected on a second call because it ended the pool twice. | `close()` reuses one `closing` promise. Test 6 checks that a second call resolves. |
| 11 | `stop()` did not wait for an in-flight `start()` and left `started` set when `boss.stop()` failed. | `stop()` clears `started` and awaits the pending start before it stops `pg-boss`. |

## What the checks do not prove

- The tests run against the throwaway `<POSTGRES_DB>_test` database only. They do not apply a migration to the developer database.
- The queue test uses one `pg-boss` worker on one machine. It does not prove behavior with several workers, a queue backlog, or a lost connection.
- The bus test does not drop the listener connection, so the reconnect path (`scheduleReconnect` and the new `LISTEN`) is not verified by a test. It is checked by reading the code.
- No test races `stop()` with `start()` or with `enqueue()`. The fix for the stop/start race is checked by reading the code.
- The tests do not measure throughput, latency, or NOTIFY payload size near 7,500 bytes.
- `pnpm check:exports` still exits 1 on the pre-existing `formatRunTitle` finding. This task does not change `apps/web`.
