# Task 30 Report: Strategy, Composite, and Backtest HTTP routes

Declares and wires the Strategy, Composite, and Backtest Express controllers and routes, and checks their HTTP contracts against the endpoint tables in `docs/architecture/22-api-endpoints.md`.

## Scope

- `apps/api/src/api/controllers/strategy.controller.ts` (new).
- `apps/api/src/api/routes/strategy.route.ts` (new).
- `apps/api/src/api/controllers/backtest.controller.ts` (new).
- `apps/api/src/api/routes/backtest.route.ts` (new).
- `apps/api/src/api/middlewares/error-handler.middleware.ts` (changed).
- `apps/api/src/api/routes/index.ts` (changed).
- `apps/api/src/app.ts` (changed).
- `apps/api/src/index.ts` (changed).
- `apps/api/test/strategy-backtest/http-contracts.test.ts` (new).
- This report, the task file, and the two tracking tables.

No file outside that list changed.

## Changes

- `strategy.route.ts` exports `createStrategyRouters`, which builds the `/api/strategies` router (12 endpoints) and the `/api/composites` router (2 endpoints). Every route runs `requireSession`, then `attachSessionUser`, then `express.json()`.
- `backtest.route.ts` mounts `/api/backtests` behind `Cache-Control: no-store`, `requireSession`, `attachSessionUser`, and `express.json()`. The 6 endpoints follow the Backtest table.
- Controllers check every body, query, and UUID path id with Zod and answer `400 INVALID_BODY` or `400 INVALID_QUERY`. The optional `Idempotency-Key` header is checked and passed to both services. Controllers import no repository and no database module.
- A malformed JSON body is a `SyntaxError` with `type: 'entity.parse.failed'`. The error handler maps it to `400 INVALID_BODY`. Because the JSON parser now runs after `requireSession`, an unauthenticated request with a malformed body gets `401` before the body is read (SE-28 rule: session before validation, `22-api-endpoints.md`).
- The error handler adds `activeRun` to a `409` body when the error carries it (`BacktestAlreadyRunningError`, BT-18/BT-19) and sets `X-Retry-After` on a `429` that carries `retryAfterSec` (SEC-04). It reads both as own properties, so no service type leaks into the middleware.
- `POST /api/strategies/preview` passes an `AbortSignal` to the service. The signal aborts when the response closes, so a client that leaves stops the page read before its 60-second deadline (SE-40).
- `httpLogPath` maps every library and Backtest URL to its route template (`/api/strategies/:id`, `/api/strategies/:id/rename`, `/api/composites/:id`, `/api/backtests/:id/trades`, and so on). The raw id and query never reach the log.
- `index.ts` builds the two repositories, the rate-limit service, the SSRF-safe fetcher (DNS lookup, 60 s, 5 redirects, 2 MB), the `pg-boss` producer, the `LISTEN/NOTIFY` bus, and the two services. Shutdown closes the gateway, the stream hub, the HTTP server, the queue, the bus, and the pool in that order.
- `createApp` and `createApiRouter` take `strategyService` and `backtestService` as optional-together dependencies. The Auth and Market Data test apps mount the app without them, so no unrelated test file changed. Passing exactly one is a startup error. Production always passes both.

## Pre-implementation failure evidence

`pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts` exited 1 before the routes existed: 10 of 10 tests failed with `404 NOT_FOUND`.

The final file has 13 tests, so the run was repeated with the mount block disabled (`if (false as boolean)` in `api/routes/index.ts`, then restored): 12 of 13 failed with `404`, including `expected 404 to be 401`, `expected [404, 404] to deeply equal [201, 409]`, and `expected 'NOT_FOUND' to be 'STRATEGY_NOT_FOUND'`. The log test passed in that run because `httpLogPath` derives the template from the URL shape, not from a matched route. Its own mutant is in the table below.

## Mutation evidence

Each product mutant was applied, the scoped test file ran, and the file was restored. Every mutant made at least one named test fail.

| Mutant | Failing test |
| --- | --- |
| Remove the library mounts from `createApiRouter`. | 12 tests, including `returns 401 UNAUTHENTICATED ...` and `starts one run ...` |
| Drop the malformed-body branch from the error handler. | `checks the session before the body for a malformed JSON body` |
| Answer `200` instead of `201` from `POST /api/strategies`. | `starts at version 1.0.0 ...` |
| Map `STRATEGY_CONFLICT` to `400` instead of `409`. | `rejects a stale revision with 409 STRATEGY_CONFLICT` |
| Read a constant account id in `userIdOf`. | `hides another account Library item behind 404 STRATEGY_NOT_FOUND` |
| Map `RESTORE_WINDOW_EXPIRED` to `400` instead of `410`. | `deletes with an Undo deadline ...` |
| Use `INVALID_QUERY` for an invalid body. | `rejects an invalid body, query, and path id ...` |
| Answer `200` instead of `201` from `POST /api/backtests`. | `starts one run ...`, `answers a cancel ...`, `rejects the eleventh ...` |
| Drop `activeRun` from the `409` body. | `starts one run ...` |
| Drop `X-Retry-After` from the `429`. | `rejects the eleventh Backtest start ...` |
| Remove `Cache-Control: no-store` from the Backtest router. | `starts one run ...` |
| Drop the `close` listener that aborts the preview. | `aborts the page read when the client leaves the preview` |
| Return `/unmatched` from `httpLogPath` for resource paths. | `logs the route template ...` |

## Fault evidence for the test doubles

Each double replaced state that the test cannot reach, and each fault made a named test fail.

| Fault in the double | Failing test |
| --- | --- |
| The job queue rejects `enqueue`. | `starts one run ...` |
| The Library clock is not advanced by 15 001 ms. | `deletes with an Undo deadline ...` |
| The DNS lookup answers a public address for `metadata.example`. | `rejects a loopback URL and a redirect ...` |
| The progress bus rejects `subscribe`. | `answers a cancel that the Worker never confirms ...` |

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts test/smoke.test.ts` | Exit 0. 2 files, 14 tests passed. |
| `pnpm --filter @crypto-force/api test` (whole workspace) | Exit 0. 26 files, 380 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint` on the nine changed TypeScript files | Exit 0. |
| `pnpm exec prettier --check` on the nine changed TypeScript files | Exit 0. |
| `graphify update .` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review findings

An independent `review-change` round reported sixteen findings.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | A malformed JSON body answered `500 INTERNAL_ERROR` before the session check, instead of `400 INVALID_BODY` after it. | Closed. `express.json()` moved into both routers after `requireSession`; the error handler maps `entity.parse.failed` to `400 INVALID_BODY`. New test `checks the session before the body for a malformed JSON body` (mutant row 2). |
| 2 | The 401 test claimed every route but sent 10 of 18. | Closed. The test now sends all 12 Strategy/Composite routes and all 6 Backtest routes with invalid bodies. |
| 3 | Five tests had no product-mutant evidence, and the pre-implementation run named 10 failures for an 11-test file. | Closed. The mutation table now names a mutant for each test class; the pre-implementation run was repeated with the routes unmounted (12 of 13 fail; the log test's subject does not depend on routing). |
| 4 | The test header pointed at a report that did not exist and did not name the double faults. | Closed. The header names all four faults; this report exists. |
| 5 | Asserted `message` texts exist only in the service source, not in a requirement. | Closed. Tests assert the error `code`; the header says messages are not part of the endpoint tables. |
| 6 | The test name said "documented 400 code" for a path id, but the endpoint tables list no `400` for `:id`. | Closed. The name now states `400 INVALID_BODY` and a comment names the task file as the source of the UUID check. |
| 7 | No test asserted `Cache-Control: no-store`. | Closed. Two tests assert the header; the mutant that drops it fails. |
| 8 | The rate-limit test depended on the real 60-second window. | Closed. The rate-limit service takes the fixture clock, so the 11 requests share one window by construction. |
| 9 | `afterEach` asserted before closing the loopback server, so a failure left the server open. | Closed. The server closes first. |
| 10 | A module-level `nextIpBase` was mutable state shared by tests. | Closed. Each test passes its own IP base (91 to 103). |
| 11 | The log test covered 4 of the 11 path templates. | Closed. It now sends one request per route and asserts all 18 templates in order. |
| 12 | The fetch double always redirected to an IP literal, so the per-hop DNS check was not exercised. | Closed. The redirect now points at `metadata.example`, which the DNS double resolves to `169.254.169.254`; the test fails if that host resolves public. |
| 13 | `createApiRouter` stays silent when both services are missing. | Kept. The Auth and Market Data tests mount the app without the library wiring, and the task forbids editing those test files. A half-wired app still fails at startup, and production always passes both services. |
| 14 | The composition in `index.ts` has no test. | Kept, and recorded under "What the checks do not prove". Task 32 wires the Worker, and Task 34 checks the flow end to end. |
| 15 | `StrategyService.preview` accepted an `AbortSignal` that no caller passed. | Closed. The controller passes a signal that aborts on `res` `close`; new test `aborts the page read ...` (mutant row 12). |
| 16 | `Idempotency-Key` is checked and passed, but both services ignore it. | Kept. Storing the key needs a column and a repository method in `StrategyService`/`BacktestService`, outside this task's Files. Task 29's report records the same gap. |

## What the checks do not prove

- `index.ts` builds the real `pg-boss` producer and the real `LISTEN/NOTIFY` bus, but no test starts that file. A wrong queue name, a wrong channel, or a wrong shutdown order still passes every test here. Task 32 and Task 34 cover that wiring.
- The concurrency test uses the real partial unique index but a fake queue, so it proves the `201`/`409` split and one enqueue, not a real `pg-boss` send or a real Worker starting the run.
- The cancel test uses the production 30-second wait only as a shortened 250 ms timeout. It does not prove the production timeout or a real terminal event.
- The rate-limit test does not prove the real one-minute window; it injects one fixed clock. The atomic upsert itself is covered by Task 28.
- Only one route template per path shape is checked. A new route that reuses an existing shape is not covered until a test sends it.
- The tests do not prove that a revoked session between the two session reads in `requireSession` and `attachSessionUser` returns 401 in the same request; they prove the duplicate read does not change the observable contract.
- `docs/architecture/22-api-endpoints.md` still describes these endpoints as a Phase 4 design without real routes. Updating that status is outside this task's Files and needs a later documentation task.
- The `Idempotency-Key` header has no durable effect, as Task 29 also reported.
