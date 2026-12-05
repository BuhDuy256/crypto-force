# Task 31: API Service and Core Routes Report

Read this file for Search HTTP core implementation, checks, and limitations.

Status: **Done**. Implementation, the group gate, and independent review pass.

## Files changed

- Create: `apps/api/src/services/search.service.ts`, `apps/api/src/services/search-rate-limit.service.ts`, `apps/api/src/errors/search-error.ts`
- Create: `apps/api/src/api/controllers/search.controller.ts`, `apps/api/src/api/routes/search.route.ts`, `apps/api/src/api/middlewares/search-boundary.middleware.ts`
- Change: `apps/api/src/app.ts`, `apps/api/src/api/routes/index.ts`, `apps/api/src/index.ts` (Search composition and shutdown)
- Create: `apps/api/test/search/support/search-harness.ts`
- Change: `apps/api/src/repositories/search-write.repository.ts` (`findOperation`)
- Test: `apps/api/test/search/search-http-core.test.ts`

The task follows its accepted requirements [[1]](#ref-1).
The task file, plan index, report index, this report, and CHANGELOG also change.

## Scope and source revisions

Base: `7d205a73c6f5b297208b76e113de57d56ef59a5e`.
One executor implemented Tasks 31 through 33 under the owner's group schedule.
The owner committed partial code and formatting as `c9d21ff` and `588a7ce` during execution.
The completion commit follows those owner commits. It does not amend them.
Prerequisite reports 29 and 30 contain no unresolved blocking finding.
Task 34 and Web integration remain Pending.

Final group SHA-256: `26b185d0757ab7f2d771b61c2a0fec952df4b5515d251ae5743498b8385b27f8`.
The digest hashes sorted TypeScript paths, NUL, file bytes, and NUL.
Its path set is the union of the three task Files blocks, plus the approved additions below.
Exclude Markdown and `.env.example` from that digest.
The additions are the read repository, cursor module, and shared env test.
Mutation records retain their own earlier source hashes.
Logs and JSON records reside in `node_modules/.cache/discovery-group-4/`.
Git ignores that cache. This report preserves the result summaries.

## Group gate

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` after Docker startup | 0 | One PostgreSQL container serves the sequential file runs. |
| `pnpm --filter @crypto-force/engine build` on final inputs | 0 | Artifact digest `1df3108f4c91821b91bb2ebb95fe7b94694fc6a910d170ac6f0c1c9149bbd5d0`. |
| `pnpm --filter @crypto-force/api test -- test/search/search-http-core.test.ts` | 0 | 7 tests. |
| `pnpm --filter @crypto-force/api test -- test/search/search-actions.test.ts` | 0 | 6 tests. |
| `pnpm --filter @crypto-force/api test -- test/search/search-ws.test.ts` | 0 | 6 tests. |
| `pnpm --filter @crypto-force/api test -- test/search/search-bus.test.ts` | 0 | 1 test. |
| `pnpm --filter @crypto-force/engine test -- test/candidate-labels.test.ts` | 0 | 2 tests after the rule mutation restoration. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts` | 0 | 20 tests. Reused after no later Library implementation edit. |
| `pnpm --filter @crypto-force/api test -- test/search/search-read-repository.test.ts` | 0 | 10 tests for the affected read mapping. |
| `pnpm --filter @crypto-force/shared test -- test/env.schema.test.ts test/search-wire.schema.test.ts` | 0 | 16 contract tests. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API checked separately. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | Shared checked separately. |
| `pnpm --filter @crypto-force/engine typecheck` | 0 | Engine checked separately. |
| `pnpm --filter @crypto-force/api build` | 0 | Runtime bundle built. |
| `node node_modules/.cache/discovery-group-4/startup.mjs` | 0 | Real API process: health 200, Search 401, no-store, shutdown exit 0. |
| `pnpm check:exports` | 1 | 16 existing values and 15 existing types. No new name. |

Search has 7 + 6 + 6 + 1 = 20 API tests and 2 engine tests.
The 20 Library, 10 read, and 16 shared tests are separate regression checks.
Repeated runs do not increase those totals.
Every database test file runs separately. No two database test files run concurrently.
The four Search files ran after restoration and formatting corrections.
After review corrections, the affected action, gateway, and engine label files passed again.
The API and engine typechecks, API build, and startup check also passed again.
Unchanged core, bus, shared, Library, and read results remain valid.
The exports command ran once. Its name comparison uses the Group 3 saved log.
`CreateStrategyRowInput` now has a production consumer and leaves the old 16-type baseline.
No unused Search export enters that baseline.
Graphify and the final text checks appear in the closure section after their results.

## Review and closure

One fresh reviewer inspected the complete group diff against base 7d205a7.
The reviewer had no inherited implementation conversation.
The first review found one low rule-text issue and one medium test timing issue.
Bollinger breakout labels now include equality and do not imply a crossing condition.
The WebSocket test driver now owns frame parsing and excludes heartbeat through an ApplicationFrame type.
The same reviewer closed both findings and reported no new finding.
No file changed during either review pass.
Scoped ESLint and Prettier exit 0 on the group files.
`graphify update .` exits 0 after the final code edits. It updates the local AST graph only.
`pnpm check:docs` exits 1 with the same 28 findings as the saved Group 3 baseline.
The diagnostic comparison has no added or removed finding.
STE exits 0 with zero violations on these three reports.
The selected production messages and commit message have no hard STE violation.
Four state phrases have advisory passive-voice findings.
The final index edits receive the documentation and formatting checks recorded below.
Formatting expands the complete examples in Tasks 31 and 32 beyond 15,000 bytes.
The scoped 16,000-byte exception preserves those examples and the new spacing rules.
Later groups retain their original bound and protocol.

Final documentation closure: check:docs exits 1 with the accepted 28 knowledge findings.
The final text checks use scoped Prettier and STE commands.

## Common retries and limits

The first database command exited 1 because Docker was offline.
The executor started Docker Desktop hidden and repeated the command successfully.
The engine artifact built before the first HTTP test needed it.
A scoped edit hook rejected an early harness draft on ESLint errors.
The executor corrected those errors without disabling a rule.
A formatting pass ran during implementation. The owner later committed that pass.
The executor retained those commits and kept the later checks scoped.

Early HTTP attempts found an absent operation method and a strict preflight input error.
The corrections add the method and omit preflightDigest from fresh preflight input.
The first download assertion compared Buffer with Uint8Array.
The harness now exposes Uint8Array bytes. The byte oracle remains exact.
A WebSocket client overrode the attempted version header.
The invalid-upgrade test now sends an invalid subprotocol header.
The first upgrade-release fault failed during send. A readyState assertion now detects that fault directly.
The first API typechecks found unknown JSON and an optional row in test code.
Shared parsers and an exact row-array assertion resolve those errors.
Scoped lint required method wrappers, explicit async state, and direct result assertions.
The initial engine typecheck found a widened fixture kind. An explicit fixture type resolves it.
The first startup helper used a wrong relative import. The corrected helper passes.
No product requirement or assertion changed to accept a failure.

HTTP and gateway tests use real Express, Better Auth, PostgreSQL, and the built engine artifact.
Gateway tests use real WebSocket transport and an in-memory event bus.
The bus test uses real PostgreSQL LISTEN and NOTIFY, without Auth or the engine artifact.
The startup check uses a separate API process and the migrated test database.
On Windows, IPC invokes that process's SIGTERM handler. It does not prove OS signal delivery.
No browser, Playwright, production load, or Worker loop runs in this group gate.
The bus reconnect path and blocked-download revocation lack a dedicated fault test in this group.
Those paths require source review. The tests do not prove their timing under load.
The registry protects one API process. Multiple API instances need a shared adapter.
The executor controlled only the processes that this group started.

## Task evidence and decisions

The initial six-test HTTP run exited 1 before Search routes existed.
Authentication expected 401 and received 404. Rate-limit setup expected 200 and received 404.
Setup parse errors in that run do not prove later action assertions.
The operation, owner, and Origin faults below provide direct assertion evidence.
The Retry expiry regression first expected 200 and received 404.
After the middleware correction, all seven core tests pass.

The owner approved the zero-trade contract exception after the initial STOP.
Detail and audit use nonnegative metrics. Leaderboard summaries still require positive trades.
The read mapper retains zero-trade metrics without adding that candidate to Top-K.
Retry defers source visibility to the service so operation replay runs first.
The repository still checks source ownership and expiry for a fresh Retry.
The cursor route alias is internal because no production caller imports its name.
The cursor factory and scope contract retain their behavior.

| Mutation | Mutant exit | Failing assertion | Restored exit |
| --- | --- | --- | --- |
| `31-operation` | 1 | AssertionError: expected 500 to be 200 // Object.is equality | 0 |
| `31-owner` | 1 | AssertionError: expected 200 to be 404 // Object.is equality | 0 |
| `31-origin` | 1 | AssertionError: expected 200 to be 400 // Object.is equality | 0 |

Each mutation ran alone. The relevant file passed after restoration before the next mutation.

Mutation source hashes:

- `apps/api/src/api/middlewares/search-boundary.middleware.ts`: `2db8b3c73abd7af2c129eca7df58bf36eac2f17174dbf24a9092723fb20d9e59`.
- `apps/api/src/repositories/search-read.repository.ts`: `20d5198de7f27a60506c3dd30813411e7db6e5fc150d41267cc9100eaad3031b`.
- `apps/api/src/services/search.service.ts`: `24ffea93351bdbd2841dae15393bd0cb00b1117b7edcba16f85c6156df901aa3`.

## References

1. <a id="ref-1"></a>[Task 31: API Service and Core Routes](../plan/task-31-api-service-and-core-routes.md)
