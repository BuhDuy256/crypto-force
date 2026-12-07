# Task 14: Search Wire Contracts Execution Report

Read this file to review the Search wire contracts, verification results, and execution limits for Task 14.

The implementation adds strict Search HTTP, WebSocket, job, and bus schemas in `packages/shared`.
The public entry point exports every schema, inferred type, constant, parser, and port required by the task [[1]](#ref-1).

## Files changed

- Added `packages/shared/src/schemas/search-wire.schema.ts` and `packages/shared/src/types/search-ports.ts`.
- Added the public exports in `packages/shared/src/index.ts`.
- Added `packages/shared/test/search-wire.schema.test.ts` with twelve tests.
- Updated the Task 14 decisions, test example, and step checklist.
- Updated the implementation index and reports index.
- Added this report.

The existing `search.schema.ts` remains unchanged.
No file imports an `apps/*` workspace.

## Decisions and execution events

The executor stopped before implementation because the strict audit manifest lacked exact replay fields.
The API design listed replay limits without their JSON representation [[2, Leaderboard, candidate và hành động]](#ref-2).
Its Failure description also referenced a domain-code list absent from the existing shared Search schema.

The product owner then delegated the missing decisions and authorized continuation on 2026-12-04.
Task 14 now defines the manifest fields and a strict replay object.
The replay object records the reserved source Node major and the requirements for matching Node major, retained candles, and engine artifact.
These fields describe constraints, not current replay availability.
The manifest reads its snapshot revision from `manifest.session.eventRevision`.
Failure codes remain non-empty strings. HTTP errors retain the explicit code enum.
The artifact and Node-major constraints follow the Phase 5 design [[3, Closed decisions]](#ref-3).

The supplied constant-only assertion conflicted with Testware and failed ESLint [[4]](#ref-4).
The executor removed that assertion and its three imports. The bus behavior assertions remain.
The executor also removed a redundant assertion on the default-configuration helper.
Error assertions now call the parser directly because the oracle rule rejects aliases of parsed results.
The Task 14 example matches the resulting test file.
No lint rule changed.

Local tool correction: `python -I` was unavailable. The executor used `uv run python -I`.
Scoped lint retries corrected the supplied test expressions. The final scoped ESLint command passed.
STOP events: one unresolved-contract STOP, followed by the product owner's authorization to continue.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `graphify query "Search wire schemas and search ports shared schemas index exports"` | 0 | Located shared schemas and exports. |
| `graphify affected shared/src/index.ts` | 0 | Listed existing consumers before the entry-point changes. |
| `pnpm --filter @crypto-force/shared test -- test/search-wire.schema.test.ts` before implementation | 1 | All ten supplied tests failed on absent exports. |
| The same test command after implementation | 0 | Twelve tests passed. |
| The same test command without the activity refinement | 1 | The activity test failed. Eleven tests passed. |
| The same test command with relaxed replay Node-major and WS error-code checks | 1 | Both supplemental tests failed. Ten tests passed. |
| The same test command after restoring the source | 0 | Twelve tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | TypeScript reported no error. |
| Scoped ESLint on the four TypeScript files | 0 | ESLint reported no error. |
| Scoped Prettier check on the four TypeScript files | 0 | All files matched Prettier formatting. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No finding names `packages/shared/src/`. |
| English STE lint on Task 14 and the new validation messages | 0 | Zero violations. |
| `graphify update .` | 0 | Updated the code graph after the TypeScript changes. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. No finding names a changed file. |

The first red error was `TypeError: Cannot read properties of undefined (reading 'parse')`.
It occurred at `packages/shared/test/search-wire.schema.test.ts:89` on the absent `searchSessionSchema` export.
The activity mutant failed with `expected true to be false` in `permits an activity only while the session runs or pauses`.
The replay and WS mutants failed with the same assertion in their respective supplemental tests.
The executor restored every mutant before the final passing run.

An independent reviewer read the diff, new files, conventions, API contract, and recorded evidence.
The reviewer reported no findings across the review checklist and API contract comparison.
The reviewer did not edit files or rerun the verification commands.

## Limits

These tests check wire parsing through the shared public interface.
They do not prove server behavior, database consistency, owner checks, worker recovery, artifact loading, or browser behavior.
The executor did not start a database or application server.
No commit or push ran.

## References

1. <a id="ref-1"></a>[Task 14: Search Wire Contracts](../plan/task-14-search-wire-contracts.md)
2. <a id="ref-2"></a>[API Endpoints](../../../../../architecture/22-api-endpoints.md)
3. <a id="ref-3"></a>[Phase 5 Execution Design](../plan/phase-5-design.md)
4. <a id="ref-4"></a>[Testware](../../../../../conventions/testware.md)
