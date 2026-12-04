# Task 17: Search Coordination Tables Execution Report

Read this file to review the coordination tables, migrations, test results, and limits of Task 17.

The seven tables store worker processes, dispatch intents, terminal notifications, operations, capacity, account schedules, and permits [[1]](#ref-1).
The constraints and deletion rules follow the database design [[2]](#ref-2).

## Files changed

- Added `apps/api/src/database/schema/search-coordination.ts` with seven Drizzle table exports.
- Updated `apps/api/src/database/schema/index.ts` to export the coordination tables.
- Generated `apps/api/drizzle/0005_search_coordination.sql` and `0006_search_capacity_seed.sql`, with their metadata.
- Added `apps/api/test/search/search-coordination-schema.test.ts` with eight tests.
- Updated the task checklist, implementation index, and reports index.
- Updated the implementation claims in `docs/architecture/21-database.md`.
- Updated `CHANGELOG.md` with the coordination tables.
- Added this report.

The seed inserts one capacity row with a limit of eight.
Account schedules default to a limit of two.
Permit links become NULL after session or candidate deletion.
The worker-process foreign key prevents deletion of a process that still owns a permit.
Generated SQL changes only the seven coordination tables.
Migrations before `0005` remain unchanged.

## Execution events

The product owner authorized scope expansion and resolution of open questions.
The executor corrected stale architecture claims after adding the migrations.
The repository transaction behavior remains marked as design.

The executor resolved these local tool errors:

- The first mutation runner forwarded an extra separator through `pnpm.cmd` to Vitest.
  The executor stopped its process tree and restored the seed.
  The corrected runner used `pnpm --filter @crypto-force/api exec vitest run test/search/search-coordination-schema.test.ts`.
- Python could not print Unicode symbols from the mutation output through its default console encoding.
  The complete UTF-8 log remained available, and the executor read that log with PowerShell.
- PowerShell changed Unicode literals in the architecture edit scripts.
  The first script stopped before writing. The retry wrote question marks in place of Vietnamese characters.
  Independent review found the damaged text. The orchestrator restored Unicode with `apply_patch`.

STOP events: no generated SQL changed an unrelated table.
No unresolved scope contradiction remains.
The test uses `pg.Pool` directly at the SQL boundary, as the ledger test does.
This avoids the known implementation-oracle trace through the application database factory.

## Verification

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL was running. |
| Coordination test before implementation | 1 | Setup reported `relation "search_worker_processes" does not exist`. The setup error prevented all eight tests from running. |
| `pnpm --filter @crypto-force/api exec drizzle-kit generate --name search_coordination` | 0 | Generated `0005_search_coordination.sql` with seven tables. |
| `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_capacity_seed` | 0 | Generated the seed migration and metadata. |
| `pnpm --filter @crypto-force/api test -- test/search/search-coordination-schema.test.ts` after restoration | 0 | Eight tests passed. |
| `pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts` | 0 | Eighteen ledger tests passed. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | TypeScript reported no errors. |
| Scoped ESLint on the schema, schema index, and coordination test | 0 | ESLint reported no errors. |
| Scoped Prettier check on changed TypeScript, metadata, and documentation | 0 | All matched files use Prettier code style. |
| `pnpm check:docs` | 1 | The accepted baseline remains: twenty-eight problems in unchanged knowledge documents. |
| `graphify update .` | 0 | Updated the code graph with 8,636 nodes. |
| English STE lint on this report | 0 | No hard violations. |
| Vietnamese STE lint on the changed architecture text | 0 | No findings. |
| `git diff --check` | 0 | No whitespace errors. |
| `pnpm check:exports` | 1 | The accepted baseline remains: sixteen unused exports and sixteen unused exported types. No new Search issue appeared. |

## Mutation evidence

Each mutation changed migration behavior and rebuilt the test database.
The executor restored the original migration bytes after each run.

| Mutation | Test exit code | Result |
| --- | --- | --- |
| Removed the capacity seed | 1 | The singleton assertion expected one capacity row and received an empty array. Seven other tests passed. |
| Restored the capacity seed | 0 | Eight tests passed. |
| Removed checks, selected unique constraints, the worker-process foreign key, and indexes. Changed the account default to three. | 1 | All eight tests failed on assertions. Every test ran. |
| Restored the coordination migration | 0 | Eight tests passed. |

The grouped mutation caused these assertion failures:

- Dispatch accepted a duplicate delivery key instead of returning `23505`.
- Notification accepted a nonterminal status instead of returning `23514`.
- Operation accepted a live row without a session instead of returning `23514`.
- Capacity accepted a false singleton key instead of returning `23514`.
- Account schedule returned three instead of two.
- Permit accepted an unknown worker process instead of returning `23503`.
- Permit accepted release without time and proof instead of returning `23514`.
- The index list did not contain the six required indexes.

Logs remain local in `node_modules/.cache/task17-seed-mutant.log` and `node_modules/.cache/task17-constraints-mutant.log`.

## Limits

The tables do not prove permit fairness or crash-safe release.
Later tasks test these behaviors.
The tests check row constraints, defaults, deletion behavior, and index names.
They do not prove multi-row transaction safety, allocator ordering, dispatch delivery, or recovery.
The index test does not measure query plans or latency.
The schema review checked index columns, sort directions, and predicates.
The work adds no browser behavior.

## Independent review

The reviewer found damaged Vietnamese text and one stale claim that coordination tables remained design.
The orchestrator restored the text and corrected the implementation claim.
Repository transactions remain marked as design.
The reviewer checked the corrections and found no remaining issue.

## References

1. <a id="ref-1"></a>[Task 17: Search Coordination Tables](../plan/task-17-search-coordination-tables.md)
2. <a id="ref-2"></a>[Data Model & Persistence](../../../../../architecture/21-database.md)
