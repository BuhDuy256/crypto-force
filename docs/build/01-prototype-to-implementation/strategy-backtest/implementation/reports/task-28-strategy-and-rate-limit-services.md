# Task 28 Report: Rate-limit service and Strategy Library service

Adds the PostgreSQL-backed API rate limit and the Strategy/Composite domain service that maps repository and URL-fetch failures to the HTTP contract.

## Scope

- `apps/api/src/repositories/rate-limit.repository.ts` (new).
- `apps/api/src/services/rate-limit.service.ts` (new).
- `apps/api/src/services/strategy.service.ts` (new).
- `apps/api/test/strategy-backtest/strategy-service.test.ts` (new).
- `CHANGELOG.md`, this report, the task file, and the two tracking tables.

No route, controller, error-handler header, or Web wiring calls these services yet. Task 30 consumes them.

## Changes

- `createRateLimitRepository` writes one atomic `INSERT ... ON CONFLICT (key) DO UPDATE` on `rate_limit`. The first request of a window sets `count = 1`; later requests increment it; a request at or after `last_request + window_ms` starts a new window. It returns `allowed` and the seconds until the window ends.
- `createRateLimitService` uses the fixed `10` requests per `60_000` ms limits, the `api:preview:<userId>` and `api:backtest:<userId>` keys, and throws `RateLimitError` (an `AppError` with `429`, `RATE_LIMITED`, and typed `retryAfterSec`).
- `createStrategyService` owns the twelve Strategy and Composite operations.
  - `preview` enforces the preview limit, reads a URL through a service-owned `StrategyPreviewFetcher` port, strips script/style/markup, and detects MA, RSI, Bollinger Bands, and Support / Resistance by keyword. It builds one definition for one indicator or a majority composite for several, uses standard parameters for missing details, labels the timeframe and pairs as assumed, and returns `422 PREVIEW_NO_STRATEGY` when no supported indicator appears.
  - `list` reads the active items, loads the user's runs once, keeps the first run per `strategy_id` (the repository orders `started_at DESC`), and attaches its result label as `lastRunSummary`.
  - `getDetail` attaches the five most recent runs of the item for the drawer.
  - `create`, `update`, `rename`, `duplicate`, `delete`, `restore`, and `setSignalSource` map `StrategyRepositoryError` codes to `404`, `409`, or `410` with the endpoint codes from `22-api-endpoints.md`.
  - `update` rejects a non-`strategy` item with `404 STRATEGY_NOT_FOUND`; `updateComposite` does the same for a non-composite item.
  - Composite creation normalizes Weighted weights to sum to `1`, derives tags and rules, and picks `MA + RSI`, `MA + RSI 2`, ... by first free name. A `STRATEGY_NAME_TAKEN` race retries the next suffix up to three attempts.
  - `SafeUrlFetchError` codes map to `400 URL_NOT_PUBLIC`, `422 PREVIEW_UNREADABLE_PAGE`, and `504 PREVIEW_TIMEOUT`.
- The service defines its own fetcher port because the `provider-layers` lint rule lets API services import only `providers/market-data/market-data-provider`; the SSRF adapter in `providers/strategy/` satisfies the port structurally.
- Preview extraction is a deterministic keyword template, as the plan's Strategy definition boundary allows. It does not parse arbitrary natural-language conditions.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts` exited 1 with `Cannot find module '../../src/repositories/rate-limit.repository'`.

That run proves only that the import was absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to a product file, ran the scoped test file, and restored the file. Each mutation made at least one test fail.

| Mutation | Failing test |
| --- | --- |
| Change `MAX_REQUESTS` from `10` to `11`. | `allows ten preview calls, rejects the eleventh, and resets the window` |
| Remove the `api:` prefix from the preview key. | `allows ten preview calls, rejects the eleventh, and resets the window` |
| Make the window-reset branch increment forever. | `allows ten preview calls, rejects the eleventh, and resets the window` |
| Map `URL_NOT_PUBLIC` to `422`. | `reads a URL preview through the safe fetcher and maps its failures` |
| Map `PREVIEW_UNREADABLE_PAGE` to `500`. | `reads a URL preview through the safe fetcher and maps its failures` |
| Map `PREVIEW_NO_STRATEGY` to `400`. | `reads a URL preview through the safe fetcher and maps its failures` |
| Make `normalizedWeights` return the input weights. | `normalizes weighted composite weights, names it uniquely, and rejects a strategy id` |
| Remove the composite name retry. | `tries the next generated composite name after a concurrent name conflict` |
| Map `STRATEGY_CONFLICT` to `410`. | `maps repository errors to their exact HTTP statuses` |
| Remove the `strategy` kind guard from `update`. | `maps repository errors to their exact HTTP statuses` |
| Return `null` for every `lastRunSummary`. | `adds the latest run summary to each library item` |
| Look up `runs[0]` instead of the run of the current item. | `adds the latest run summary to each library item` |
| Use an ASCII minus in `signedPercent`. | `adds the latest run summary to each library item` |

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts` | Exit 0. 6 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint` on the four changed files | Exit 0. |
| `pnpm exec prettier --check` on the four changed files and `CHANGELOG.md` | Exit 0. |
| `graphify update .` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review findings

Two independent `review-change` rounds reported findings. All in-scope findings are closed; four findings stay open with a reason.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `list()` returned `lastRunSummary: null` for every item. | Loads the user's runs once and attaches the latest label per item. |
| 2 | No test covered the rate-limit window reset. | The test advances the injected clock by 60,000 ms and expects the next call to pass. |
| 3 | `create()` accepts `idempotencyKey` and ignores it, so a repeated submit creates two items. | Kept. No column or table in the task's Files stores the key. Task 30 must wire the header or a later task must add a repository method. |
| 4 | The test header did not name the mutants or the state the fakes do not model. | The header now lists the mutants and the unique index, capacity, and row lock that the fakes omit. |
| 5 | The error-mapping test had no mutant evidence. | `STRATEGY_CONFLICT` `409 -> 410` now fails it. |
| 6 | `update()` could write a strategy version onto a composite row. | It now reads the item and returns `404 STRATEGY_NOT_FOUND` for a non-strategy. |
| 7 | Two concurrent composite saves could both choose the same generated name and return `409 STRATEGY_NAME_TAKEN`. | Creation retries the next suffix up to three attempts. |
| 8 | `retryAfterSec` was attached with `Object.assign`, so routes needed a cast. | `RateLimitError extends AppError` declares the field. |
| 9 | The two `422` preview branches had no test. | Added `PREVIEW_UNREADABLE_PAGE` and `PREVIEW_NO_STRATEGY` assertions. |
| 10 | Preview has no "Not converted" list (`SE-39`). | Kept. `strategyPreviewResponseSchema` has no field for it; adding one changes `packages/shared`, outside this task's Files. |
| 11 | `signedPercent` used an ASCII minus while the approved UI uses `U+2212`. | Changed to `−` and the list test asserts the approved sign. |
| 12 | `list()` loads every run of the account, without a limit, only to pick one run per item. | Kept. A bounded "latest run per strategy" query needs a new `BacktestRepository` method, outside this task's Files. The task's Files rule forbids that change. |
| 13 | The list test had one item, so it did not prove per-item lookup or the no-run branch. | The test now has three items: two with different latest labels and one without runs. |
| 14 | The three-attempt composite limit has no requirement source, and the exhausted branch returns a code not in the composite endpoint contract. | The bound is commented as a concurrency guard. The branch is not tested. Normal saves and one name race are tested; further handling needs the endpoint contract or a repository change. |
| 15 | The header pointed to a report file that did not exist. | This report is that file. |

## What the checks do not prove

- No route, controller, error handler, or Web client calls these services yet. Task 30 must prove the HTTP header, session isolation, and body decoding.
- The URL test uses a fake fetcher, so it proves the service's error mapping, not the SSRF checks. Task 24 and its tests own the network boundary.
- Preview extraction is a deterministic keyword template. It does not prove general natural-language understanding, and it does not report unsupported indicators because the shared response schema has no field (`SE-39`).
- `Idempotency-Key` is accepted but has no durable effect.
- `list()` reads all runs of an account when the account has at least one active item. These tests do not cover a large run history, connection-pool pressure, or a remote database.
- The rate-limit tests use one local PostgreSQL instance and an injected clock. They do not prove behavior with clock skew or several API instances beyond the database's atomic row update.
- The composite name exhaustion branch, large-library naming, and more than one simultaneous name race are not tested.
- The 15-second restore window and the 200-item capacity belong to the repository tests; this task only maps their error codes.
