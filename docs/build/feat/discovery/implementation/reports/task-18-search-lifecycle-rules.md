# Task 18: Search Lifecycle Rules Execution Report

Read this file to review the pure Search lifecycle rules, test evidence, and verification limits.

The rules implement the public interfaces and decision order in the task specification [[1]](#ref-1).

## Files changed

- Added `packages/engine/src/search/lifecycle-rules.ts` with stop, admission, acceptance, round, drain, retry, and active-time rules.
- Updated `packages/engine/src/index.ts` with the required value and type exports.
- Added `packages/engine/test/search-lifecycle-rules.test.ts` with thirteen tests.
- Updated the task checklist, implementation index, and reports index.
- Added this report.

Generator modules remain unchanged.
The rules return new state objects after admission or acceptance.
An acceptance after a stop condition returns the original state without applying the result.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine test -- test/search-lifecycle-rules.test.ts` before implementation | 1 | All thirteen tests failed. The first error was `TypeError: collectStopReasons is not a function`. |
| The same test command after implementation and after mutation restoration | 0 | All thirteen tests passed. |
| `pnpm --filter @crypto-force/engine typecheck` | 0 | TypeScript reported no errors. |
| Scoped ESLint on the three changed TypeScript files | 0 | ESLint reported no errors after direct-call assertions replaced intermediate result assertions. |
| Scoped Prettier check on changed files | 0 | All matched files use Prettier code style. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No finding names an engine source file. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |
| `graphify update .` | 0 | Updated the code graph to 8,662 nodes. |
| English STE lint on this report | 0 | No hard violations. |

The tests use literal boundary inputs from the requirements rather than imported application constants.
No test uses mocks, I/O, or real-time waits.
The dates enter the active-time function as explicit inputs.

## Mutation evidence

Each mutation changed production code alone.
The executor restored the source after each run.
Each mutation run exited with code 1, with one failed test and seventy-five passed tests.
The subprocess forwarded the separator differently and ran the full engine suite of seventy-six tests.

| Mutation | Failed test | Failed assertion |
| --- | --- | --- |
| Use `>=` for round improvement | `treats an equal Score as no improvement and completes at the stagnant limit` | Expected stagnant rounds to equal 3, received 0. |
| Check the failure streak before stop reasons | `completes instead of failing when a stop condition and the failure streak arrive together` | Expected `completed`, received `failed`. |
| Count final failures in the candidates budget | `admits the next sequence of the open round and holds a budget place` | Expected admission `true`, received `false`. |

The initial absent-function run gave failure evidence for all thirteen tests.
The restored targeted run passed all thirteen tests.

## Execution events and limits

The initial Python command failed because the `python` alias was absent.
The executor retried with `uv run python -I`.
The first ESLint run rejected assertions on intermediate function results as implementation oracles.
The executor changed these assertions to inspect public calls directly, with the same literal expected values.
No lint rule changed.
The first formatting check after mutation restoration found a formatting difference in the rules file.
The executor applied Prettier and repeated the scoped formatting check successfully.
No unresolved STOP event remains.

Pure rules do not prove locking, fencing, or ordered acceptance in PostgreSQL.
These tests do not prove queue delivery, worker recovery, or end-to-end Search behavior.

## Independent review

A new reviewer checked the diff, new files, conventions, and test evidence with the `review-change` checklist.
The reviewer reported no findings.
The parent repeated the targeted test command after review preparation.
All thirteen tests passed with exit code 0.
The changelog passed Prettier and Vietnamese STE lint.
The parent corrected an absent Python alias and a missing local Vietnamese linter path before that lint passed.

## References

1. <a id="ref-1"></a>[Task 18: Search Lifecycle Rules](../plan/task-18-search-lifecycle-rules.md)
