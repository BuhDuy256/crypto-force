# Task 16: Search Ledger Tables Execution Report

Read this file to review the Search ledger tables, migration checks, mutation results, and limits for Task 16.

The six tables store engine artifacts, snapshots, candle chunks, sessions, candidates, and attempts [[1]](#ref-1).
The schema uses the ownership relations and row constraints from the database design [[2]](#ref-2).

## Files changed

- Added `apps/api/src/database/schema/search.ts` with six Drizzle table exports.
- Updated `apps/api/src/database/schema/index.ts` to export the Search schema.
- Generated `apps/api/drizzle/0003_search_ledger.sql` and its metadata.
- Generated `apps/api/drizzle/0004_search_ledger_constraints.sql` and its metadata.
- Added `apps/api/test/search/search-ledger-schema.test.ts` with eighteen tests.
- Updated the task checklist, implementation index, and reports index.
- Updated `docs/architecture/21-database.md` to match the implemented ledger migrations.
- Updated `CHANGELOG.md` with the Search persistence addition.
- Added this report.

The custom migration adds the owner-scoped Retry link and deferred accepted-attempt foreign key.
Deleting a source session clears only the Retry link.
The bigint columns retain exact values in Drizzle through bigint mode.
The domain columns use unbounded numeric values and retain decimal strings.
The generated migration contains no changes to existing tables.
Migrations before `0003` remain unchanged.

## Execution events

The executor resolved local command and encoding failures:

- The `python` command was absent. The executor used `uv run python -I`.
- The first test command ran before file creation and found no test file.
- Drizzle-kit could not serialize bigint literal defaults. SQL literal defaults resolved generation without changing bigint column types.
- PowerShell added a UTF-8 BOM to the custom migration. PostgreSQL rejected that BOM before `ALTER`. The executor removed it.
- ESLint traced expected owner IDs through the application database factory. The test now uses `pg.Pool` directly at the SQL boundary.
- A mutation command forwarded an extra separator to Vitest and produced no test result. The executor stopped its process tree and restored the migration.
- The resolved mutation command uses `pnpm exec vitest run` with an explicit file filter.
- Python could not print the first mutation log through its default console encoding. The complete UTF-8 log remained available.

STOP events: no generated SQL changed a table outside the Search schema.
No unresolved scope contradiction remains.
The product owner authorized scope extensions and resolution of open questions.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL was running. |
| Search ledger test before implementation | 1 | Suite setup reported the absent `search_engine_artifacts` relation. The setup error prevented all thirteen initial tests from running. |
| `pnpm --filter @crypto-force/api exec drizzle-kit generate --name search_ledger` after default correction | 0 | Generated `0003_search_ledger.sql` with six new Search tables. |
| `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_ledger_constraints` | 0 | Generated the custom migration and metadata. |
| `pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts` after restoration | 0 | Eighteen tests passed. |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/schema-constraints.test.ts` | 0 | Five existing tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | TypeScript reported no errors. |
| Scoped ESLint on the schema, schema index, and ledger test | 0 | ESLint reported no errors. |
| Scoped Prettier check | 0 | All changed TypeScript, metadata, and documentation files matched the formatter. |
| `graphify update .` | 0 | Updated the code graph. |
| English STE lint on this report | 0 | No hard violations. |
| `pnpm check:docs` after the test-header path correction | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No new Search issue appeared. |

The tests run against `<POSTGRES_DB>_test`, rebuilt from migrations by the API test setup.
They use PostgreSQL directly and do not use a fake database.
The fixtures use fixed timestamp literals.

## Mutation evidence

Each mutation changed migration behavior and rebuilt the test database.
The executor restored the migration bytes after each run.

| Mutation | Test exit code | Result |
| --- | --- | --- |
| Removed `search_sessions_active_user_uidx` | 1 | Two tests failed. The active-session assertion expected `23505` and received no error. The index-list assertion also failed. |
| Removed CHECK constraints, foreign keys, indexes, and selected unique constraints | 1 | All eighteen tests failed on assertions. Every test ran. |
| Restored the original migration bytes | 0 | All eighteen tests passed. |

The grouped mutation removed candidate sequence and identity uniqueness, plus attempt-token uniqueness.
It retained primary keys and the composite unique keys used by foreign keys.
The failures covered session status, prefix counters, clocks, snapshot readiness, finite metrics, owner isolation, deferred references, cascade deletion, and chunk bounds.
The mutation logs remain local under `node_modules/.cache/task16-index-mutant.log` and `node_modules/.cache/task16-constraints-mutant.log`.

## Limits

CHECK constraints do not prove the multi-row invariants that the repository enforces under the session lock.
These tests do not prove snapshot immutability, admission budgets, lease recovery, or concurrent acceptance.
The index-list test checks index names. It does not measure query plans or latency.
The migration review checked the declared index columns, sort directions, and predicates.
The work adds no HTTP routes or browser behavior.

## Independent review

The reviewer found stale implementation claims in the database architecture document.
The orchestrator fixed the claims and linked the Search schema and migrations.
Coordination tables and repository transactions remain marked as design.
This correction changes no architecture decision or driver.
The existing driver matrix remains applicable.
The orchestrator repeated the Search test file: eighteen tests passed.
The API typecheck also returned exit code 0.
The changed architecture text passed Vietnamese STE lint and Prettier.
The full architecture file retains seventeen prior STE findings outside the changed text.
The documentation check still reports only the accepted twenty-eight errors.
The reviewer checked the final correction and reported no remaining finding.

## References

1. <a id="ref-1"></a>[Task 16: Search Ledger Tables](../plan/task-16-search-ledger-tables.md)
2. <a id="ref-2"></a>[Data Model & Persistence](../../../../../architecture/21-database.md)
