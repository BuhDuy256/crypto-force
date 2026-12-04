# Task 20: Worker Ledger Repository Execution Report

Read this file to review the worker Search ledger transactions, the terminal SQL function, the candidate label function, the worker test fixture, and the verification limits.

The repository implements the interfaces and rules in the task file and the Wave 2 design [[1]](#ref-1) [[2]](#ref-2).

## Files changed

- Added `apps/api/drizzle/0007_search_finish_session.sql` and the Drizzle files `apps/api/drizzle/meta/0007_snapshot.json` and the new journal entry.
- Added `packages/engine/src/search/candidate-labels.ts` and exported `searchCandidateName` from `packages/engine/src/index.ts`.
- Added `packages/engine/test/search-candidate-labels.test.ts` with three tests.
- Added `apps/worker/src/repositories/worker-search.repository.ts`.
- Added `apps/worker/test/support/search-database.ts`.
- Added `apps/worker/test/search/worker-search-repository.test.ts` with eight tests.
- Updated the task checklist, the implementation index, and the reports index.
- Added this report.

## Decisions

The repository reads the stored `configuration_json` without client validation.
The frozen snapshot holds the configuration from Reserve Start.
The test fixture uses stop conditions `candidates` 1 and 2 to reach the limit with two candidates.
The contract schema requires `candidates` of at least 10, so a schema parse would reject valid stored data.
`searchEvaluationContextSchema` still validates the stored evaluation context.

The repository computes the active time with `searchActiveMs` and one database timestamp for each method.
`startAttempt` and `settleSession` use the engine timeout and paused-TTL constants as SQL intervals.
The terminal function uses `interval '30 days'` for retention because it runs inside SQL.

The test uses a typed session row and one missing-row guard.
The task example returned an untyped row and read fields from it.
Strict TypeScript rejects those reads, so the test declares `SessionRow` and checks that the row exists before the retention assertion.

The test database drops and recreates `<POSTGRES_DB>_worker_search_test` for each test file.
An advisory lock serializes the creation, as the Global Constraints require one database test file at a time.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_finish_session` | 0 | Created `0007_search_finish_session.sql` and `meta/0007_snapshot.json`. No existing migration changed. |
| Worker repository test with the new modules moved away | 1 | `Cannot find module '../../src/repositories/worker-search.repository'`. |
| Engine label test with the new module moved away | 1 | `Cannot find module './search/candidate-labels'`. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/worker-search-repository.test.ts` | 0 | All eight tests passed. |
| Worker repository test with `status = 'paused'` removed from the pause update | 1 | `pauses a draining session and expires the pause after seven days`: `search_sessions_clock_check` violation. |
| `pnpm --filter @crypto-force/engine test -- test/search-candidate-labels.test.ts` | 0 | All three tests passed. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | TypeScript reported no errors. |
| `pnpm --filter @crypto-force/engine typecheck` | 0 | TypeScript reported no errors. |
| Scoped ESLint on the six changed TypeScript files | 0 | ESLint reported no errors. |
| Scoped Prettier check on the six changed TypeScript files | 0 | All matched files use Prettier code style after one `--write` run. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No added line names the new repository or the codec. The codec no longer appears, so the Task 19 exception is closed. |
| `graphify update .` | 0 | The graph has 8,787 nodes. One warning says `packages/engine/src/index.ts` has no extracted symbols. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |

The red run moved the two new modules and `candidate-labels.ts` away from their paths.
The test runner failed at collection, before any assertion.
The executor moved the files back and repeated both passing runs.

The first repository test run failed because the repository parsed `configuration_json` with the client schema.
The fixture uses `candidates` 1 and 2, and the schema rejects values below 10.
The executor replaced the parse with a typed read of the stored object.
The second run passed all seven tests in the file at that point.

The first Prettier check reported two unformatted files.
The executor ran `prettier --write` and repeated the check.

## Mutation evidence

Each mutation changed one unit and kept the production test in place.
The executor restored the code after each mutation.
Each failing run below exited with code 1.

| Mutation | Failed tests | Assertion evidence |
| --- | --- | --- |
| Removed the `sequence = accepted_sequence + 1` filter from `applyAcceptedPrefix` | One failed, six passed | `accepts completions only in sequence order and ignores a duplicate`: expected 1 to be 0 on the first prefix apply. |
| Removed the session epoch check from `recordCompletion` | One failed, six passed | `fences a completion of an older coordinator epoch`: expected `'recorded'` to be `'fenced'`. |
| Removed the `UPDATE search_candidates` discard from `search_finish_session` | One failed, six passed | `fails on the failure streak and discards and fences the unapplied candidate`: expected 0 to be 1 discarded candidate. |
| Removed `status = 'paused'` from the pause update in `settleSession` | One failed, seven passed | `pauses a draining session and expires the pause after seven days`: `search_sessions_clock_check` violation. |

The final restored run passed all eight tests.
The label test has no mutation of its own. The absent-module run is its failure evidence.

## Execution events and limits

No STOP event occurred.
The repository and the function have no SQL statement that writes a terminal status outside `search_finish_session`.
The test database and all tests ran on PostgreSQL from `pnpm db:up`.

The checks do not prove these behaviors:

- `renewLease`, `loadCoordinatorView`, and `failSession` have no direct test in this task.
- `startAttempt` runs in the admission helper, but no assertion reads its returned view.
- `settleSession` has one test for the pause branch. The completed and running branches have no direct test.
- The tests run one file at a time and do not prove parallel coordinator safety.
- The retention test measures a relative difference. It does not measure wall-clock time.
- The tests do not prove dispatch sending, permit handling, API routes, recovery, or end-to-end Search.

## Independent review finding

The independent reviewer found one critical defect before completion.
`settleSession` cleared `active_since` and set `paused_at` without writing `status = 'paused'`.
The `search_sessions_clock_check` constraint rejected that row, so a draining session could never pause.
The executor added `status = 'paused'` and one focused test for the pause branch.
The new test failed with `new row for relation "search_sessions" violates check constraint "search_sessions_clock_check"` before the fix.
The final run passed all eight repository tests.
The reviewer reported no other finding.

## References

1. <a id="ref-1"></a>[Task 20: Worker Ledger Repository](../plan/task-20-worker-ledger-repository.md)
2. <a id="ref-2"></a>[Phase 5 Wave 2 Design](../plan/phase-5-wave-2-design.md)
