# Task 31 Report: Backtest WebSocket gateway

Records the gateway changes, checks, mutation evidence, and review results for Task 31.

## Changes

- Added `apps/api/src/api/ws/backtest.ws.ts`.
- Updated `apps/api/src/index.ts` to attach both gateways, revoke both, and close both.
- Added `apps/api/test/strategy-backtest/backtest-ws.test.ts`.
- Updated the task checklist and report tables.

The gateway checks Origin, TLS, and the Better Auth session before upgrade.
It uses a separate connection quota for Backtest.
It sends progress and terminal events only to the event owner.
It keeps cancellation requests inside the backend.
It rejects client data frames with `UNSUPPORTED_MESSAGE`.
It checks sessions in memory each second and in the database each three seconds.
It retries a failed subscription after one second, matching the PostgreSQL bus retry interval.
An upgrade waits for the subscription attempt and checks shutdown state again after authentication.

## Failure evidence

The first sandbox commands could not start pnpm.
Node 22.23.5 and pnpm 9.15.9 ran with expanded filesystem access.
I did not record a missing-module test failure.
The gateway and bootstrap edits appeared during test preparation.

A combined product mutant changed origin, TLS, quotas, routing, message codes, revocation, heartbeat, and shutdown.
All ten tests present at that point failed with exit 1.
Separate faults gave these results:

| Fault | Result |
| --- | --- |
| Send events to every user. | The owner-isolation assertion failed. Exit 1. |
| Make the fake bus drop progress and terminal events. | The owner-delivery assertion failed. Exit 1. |
| Remove memory session checks. | The first combined heartbeat/expiration test passed because the database check masked the fault. |
| Repeat that fault after separating the tests. | The memory-expiration test failed. Exit 1. |
| Reject the first bus subscription. | The recovery test failed before the fix. Exit 1. |
| Delay authentication until shutdown starts. | The shutdown test received 503 instead of 403 before the fix. Exit 1. |

I restored every mutation before the final checks.

## Verification

| Command | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api exec vitest run test/strategy-backtest/backtest-ws.test.ts` | Exit 0. 13 tests passed. |
| `pnpm --filter @crypto-force/api exec vitest run test/market-data/ws-gateway.test.ts` | Exit 0. 9 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint` on the three TypeScript files | Exit 0. |
| `pnpm exec prettier --check` on the three TypeScript files | Exit 0. |
| `graphify update .` | Exit 0. The graph excludes 564 files without a supported extractor. |
| STE linter on extracted English error and log strings | Exit 0. No findings. |
| `pnpm check:docs` | Exit 1. Only the 28 pre-existing findings in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |

## Review

The independent reviewer reported four findings.
The gateway now retries failed subscriptions and rejects pending upgrades during shutdown.
The exact-message tests now use fake interval timers.
The heartbeat test name now matches its assertions.
The reviewer checked the fixes and reported no remaining finding.

## Limits

The tests use an injected bus and a stream provider without Binance I/O.
They do not prove PostgreSQL NOTIFY delivery or reverse-proxy deployment behavior.
They use real Better Auth sessions and the integration-test database.
No web browser flow changed in this task.
The pre-existing deletion of `apps/api/src/repositories/.gitkeep` remains outside this task.
