# Task 32: API Action Routes Report

Read this file for Search actions, Library transactions, downloads, and verification evidence.

Status: **Done**. Implementation, the group gate, and independent review pass.

## Files changed

- Create: `apps/api/src/repositories/search-action.repository.ts`, `apps/api/src/services/search-action.service.ts`, `apps/api/src/services/search-candle-stream.service.ts`, `apps/api/src/services/search-connection-registry.ts`
- Change: `apps/api/src/repositories/strategy.repository.ts` (transaction-aware Library create)
- Change: `apps/api/src/api/controllers/search.controller.ts`, `apps/api/src/api/routes/search.route.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts` (action composition)
- Change: `packages/engine/src/search/candidate-labels.ts`, `packages/engine/src/index.ts`, `packages/shared/src/schemas/search-wire.schema.ts`
- Change: `apps/api/test/search/support/search-harness.ts`
- Test: `apps/api/test/search/search-actions.test.ts`, `packages/engine/test/candidate-labels.test.ts`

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

The initial action run exited 1 during preflight setup. It proves no action assertion.
The required faults below provide direct evidence for Save, notifications, and download bytes.
The rule test first failed because searchCandidateRules was absent.
The later incorrect-rule fault fails both engine tests and restores to two passing tests.
The review regression first expected inclusive Bollinger text and received crossing text.
The corrected labels pass both tests. No signal algorithm changed.
The notification pagination regression first received an empty second page.
The corrected query retains database microseconds and passes all six action tests.

Library creation accepts the caller transaction. It retains the existing name and capacity checks.
Save locks the user, session, and candidate. It checks expiry again before transaction return.
Re-test returns a draft input and never inserts a manual Backtest run.
Rules cover MA, RSI, Bollinger, support/resistance, and composite votes and risk.
The action service receives the cursor codec to check signed page scope.
The repository still receives cursor encoding and Library-input mapping through parameters.
Download emits the format prefix and stored chunks with backpressure and a shared registry.
The expiry mutation removes both the HTTP read guard and action transaction predicate.
Deleting only one of those checks leaves the other guard active.

| Mutation | Mutant exit | Failing assertion | Restored exit |
| --- | --- | --- | --- |
| `32-expiry` | 1 | AssertionError: expected 201 to be 404 // Object.is equality | 0 |
| `32-notification-owner` | 1 | AssertionError: expected 200 to be 404 // Object.is equality | 0 |
| `32-byte` | 1 | AssertionError: expected Uint8Array[ 99, 102, 45, 115, …(17) ] to deeply equal Uint8Array[ 99, 102, 45, 115, …(17) ] | 0 |
| `extra-candidate` | 1 | AssertionError: expected 200 to be 409 // Object.is equality | 0 |
| `extra-zero` | 1 | AssertionError: expected 400 to be 200 // Object.is equality | 0 |
| `extra-rules` | 1 | AssertionError: expected [ 'Changed rule.', …(5) ] to deeply equal [ …(5) ] AssertionError: expected [ 'Changed rule.', …(5) ] to deeply equal [ …(5) ] | 0 |

Each mutation ran alone. The relevant file passed after restoration before the next mutation.

Mutation source hashes:

- `apps/api/src/repositories/search-action.repository.ts`: `47dc36d9599246c6f687778000757034010b10d36104411681dc80c7e4918592`.
- `apps/api/src/repositories/search-action.repository.ts`: `bcec4f032072f9db0b762a273db5cfdefb56b93745b894542f9652258a3bb0f3`.
- `apps/api/src/repositories/search-read.repository.ts`: `20d5198de7f27a60506c3dd30813411e7db6e5fc150d41267cc9100eaad3031b`.
- `apps/api/src/services/search-candle-stream.service.ts`: `f52edd3330436b5eca663cb16359da09f4efe8b2b96459366f2377c4db5cb921`.
- `packages/engine/src/search/candidate-labels.ts`: `8898553f9410e3eb622d410c01070c6c500c9638286930f1384d1c2f67fde46c`.
- `packages/shared/src/schemas/search-wire.schema.ts`: `c0e11c6de1c7390793dbb82e59ba604697f79289d6a4551bb36a3ded02801a04`.

## References

1. <a id="ref-1"></a>[Task 32: API Action Routes](../plan/task-32-api-action-routes.md)
