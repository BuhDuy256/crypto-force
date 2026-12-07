# Task 24 Report: SSRF-safe URL fetcher and historical candle loader

Adds the SSRF-safe page fetcher for Strategy preview and the batched historical candle loader for Backtest worker runs.

## Scope

The change matches the task `Files`, plus two approved scope additions:

- `apps/api/src/providers/strategy/safe-url-fetcher.ts` (new).
- `apps/api/test/strategy-backtest/safe-url-fetcher.test.ts` (new).
- `apps/worker/src/services/candle-loader.ts` (new).
- `apps/worker/src/services/candle-loader.test.ts` (new).
- `apps/worker/package.json` (`test` script and `vitest` devDependency).
- `apps/worker/vitest.config.ts` (new; approved after review, so `pnpm check:rules` passes).
- `package.json` (adds `@crypto-force/worker` to the root `pnpm test` filter; approved after review, so CI runs the new tests).
- `pnpm-lock.yaml` (dependency install).
- `CHANGELOG.md`, this report, the task file, and the two tracking tables.

No route, service, or job handler uses these modules yet. Tasks 28, 30, and 32 consume them.

## Changes

- `createSafeUrlFetcher` accepts only `http:` and `https:`, resolves DNS before it connects, and rejects every non-public resolved address. It follows at most five redirects, and it resolves and checks the address again at each hop. It accepts only `text/*` and `application/xhtml+xml`, rejects a declared or streamed body above 2 MB, and applies one timeout to the whole read.
- The default transport is a Node `http`/`https` request. It connects to the resolved IP, sends the original `Host` header, and sets the TLS `servername`. The `fetch` option is the injected seam that the tests use; the task STOP rule allows an injected `fetch`.
- `isPublicIpAddress` blocks the IPv4 ranges in the task, multicast and reserved IPv4, IPv6 loopback, unspecified, unique-local, link-local, multicast, and IPv4-mapped IPv6 private addresses.
- `loadHistoricalCandles` parses `fromDate` and `toDate` as UTC dates, includes the whole To date, and rejects a range above `maxCandles` before it calls the source. It requests 1,000-candle pages, starts `warmupCount` candles before From, removes duplicate `openTime` values, keeps open-time order, and reports the first candle at index `warmupCount` as `tradingStartTimeMs`.
- `createBinanceKlineBatchSource` calls the Binance klines endpoint with the requested window, validates the rows with Zod, checks the HTTP status, applies the timeout and caller signal, and maps rows to `EngineCandle` with `isClosed: true`.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/safe-url-fetcher.test.ts` exited 1 with `Cannot find module '../../src/providers/strategy/safe-url-fetcher'`.
- `pnpm --filter @crypto-force/worker test -- src/services/candle-loader.test.ts` exited 1 with `Cannot find module './candle-loader'`.

Both runs prove only that the imports were absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to the product file, ran the scoped test file, and restored the file. Each mutation made at least one test fail.

| Mutation | Failing test |
| --- | --- |
| Remove the resolved-IP check. | Loopback, DNS-private, and link-local redirect tests. |
| Return an empty `text`. | Redirect happy path test. |
| Accept a scheme other than HTTP(S). | Non-HTTP scheme test. |
| Remove the `content-length` pre-check. | Declared 2 MB body test. |
| Remove the content-type check. | Non-text response test. |
| Remove the streamed 2 MB check. | Text body above 2 MB test. |
| Stop cancelling a redirect response. | Redirect cancel test. |
| Advance pages with `cursor + BATCH_LIMIT * stepMs`. | Data-gap paging test. |
| Return `fromMs` as `tradingStartTimeMs`. | Short warmup test. |
| Remove the `response.ok` guard. | Failed HTTP response test. |
| Replace Zod validation with a cast. | Valid rows test and invalid rows test. |
| Remove the timeout abort. | Source timeout test. |
| Remove the reversed date check. | Reversed date test. |

The reviewer also ran a deduplication mutant that kept every page entry; the duplicate-boundary and warmup length tests failed. I restored the source after each run and reran both test files green.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/safe-url-fetcher.test.ts` | Exit 0. 35 tests passed. |
| `pnpm --filter @crypto-force/worker test -- src/services/candle-loader.test.ts` | Exit 0. 10 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/worker typecheck` | Exit 0. |
| `pnpm exec eslint <5 changed TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed files>` | Exit 0. |
| `pnpm check:rules` | Exit 0. 102 tests passed. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm check:exports` | Exit 1 on the pre-existing unused `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts:129`. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reported high, medium, and low findings. All findings are closed, or they are recorded below with the reason to keep the current behavior.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `apps/worker` ran Vitest without `expect.requireAssertions`, so `pnpm check:rules` failed. | Added `apps/worker/vitest.config.ts`. The scope addition was approved. |
| 2 | No test resolved a public hostname to a private address, so the DNS-rebinding check could be removed silently. | Added the DNS-private test. The resolved-IP mutant fails three tests. |
| 3 | No test checked the returned `text` or `finalUrl`. | Added the redirect happy path test. The empty-text mutant fails it. |
| 4 | No test checked the HTTP(S)-only rule. | Added the non-HTTP scheme test. |
| 5 | The batch source status, schema, and timeout branches had no test. | Added three tests. Each branch mutant fails. |
| 6 | Page advance was not tested against a gap. | Added the data-gap paging test. The fixed-cursor mutant fails it. |
| 7 | BT-96 trading start was not tested. | Added the short warmup test. The `fromMs` mutant fails it. |
| 8 | The root `pnpm test` did not include `apps/worker`, so CI skipped the new tests. | Added the worker filter. The scope addition was approved. |
| 9 | The test headers did not give the run command or the mutation evidence. | Added both lines to each test header. |
| 10 | The tests had no evidence that they failed on a product defect. | Added the mutation table above. |
| 11 | The default Node transport is not tested end-to-end. | Kept. A local test server uses a private address, which the fetcher must block; the task forbids a live outbound call. The tests assert the resolved `address`, `hostname`, and `family` passed to the seam. |
| 12 | The fake response had no `cancel` function, so socket cleanup was untested. | The fake response now has a `cancel` spy, and the redirect test asserts the call. |
| 13 | The fetcher timeout test uses 20 ms of real time. | Kept. The fake `fetch` never settles, so the timeout always wins; the test does not race a real response. |
| 14 | A caller abort is reported as `PREVIEW_TIMEOUT`. | Kept. The task exposes only three error codes. The report records this limitation. |
| 15 | A From date after the To date returned an empty result. | Added a reversed date rejection and a test. |
| 16 | The public IP table had no values next to the private range edges. | Added `172.32.0.1`, `192.169.0.1`, `100.127.255.255`, and `100.128.0.1`. |
| 17 | 6to4 and NAT64 addresses that embed an IPv4 private address count as public. | Kept. The task does not require these ranges, and blocking all 6to4 or NAT64 addresses would reject public hosts. |
| 18 | The order assertion sorted the output with its own sort. | Replaced it with a step-order check over consecutive `openTime` values. |
| 19 | The `content-length` pre-check had no test. | Added the declared 2 MB body test. |
| 20 | Three response types and the `fetch` option exist for the test seam. | Kept. The task STOP rule allows an injected `fetch`, and the types describe that option. |
| 21 | The header comment claimed more than the tests checked. | The new scheme and DNS tests now match the comment. |

`pnpm check:exports` still exits 1 on the unused `formatRunTitle`, which is outside this task and was present before the change.

## What the checks do not prove

- No test opens a real HTTP connection. They prove the address decision, the redirect policy, the size and content checks, and the timeout labels. They do not prove the default Node transport, TLS certificate validation, or socket cleanup against a real server.
- No test calls Binance. They prove the request URL, row mapping, status check, schema check, and timeout with an injected `fetch`.
- The timeout tests use real timers. They are stable because the fake response never answers, but they do not measure a slow machine.
- A caller abort is reported as `PREVIEW_TIMEOUT`. The task does not define a cancellation code.
- 6to4 and NAT64 forms that embed an IPv4 private address are not blocked.
- No route, service, or worker job calls these modules yet, so the checks do not prove the Task 28 and Task 32 wiring.
- `pnpm check:exports` still fails on the pre-existing `formatRunTitle` finding, so its result does not prove the full export check for this task.
