# Task 7: News REST Routes and API Composition Root

Read this file to learn the Task 7 changes, test evidence, and verification limits.

## Changes

- Added `apps/api/src/api/controllers/news.controller.ts` for HTTP input validation and service calls.
- Added `apps/api/src/api/routes/news.route.ts` with nine authenticated endpoints and `Cache-Control: no-store`.
- Updated `apps/api/src/api/routes/index.ts` and `apps/api/src/app.ts` with optional News service wiring.
- Added News path templates to HTTP logs. Article IDs, source IDs, and query values do not enter those paths.
- Updated `apps/api/src/index.ts` to seed default sources, create the News queue and service, and close the queue during shutdown.
- Added `apps/api/test/news.routes.test.ts` with real Express, Better Auth, PostgreSQL, repository, and service.

The router checks the session before the JSON parser reads the body.
The controller imports no repository, database, or provider.
The queue connects on demand. API construction does not require a Redis connection.
Task 6 files remained under the control of the concurrent Task 6 session.

## Checks

Tests ran one file at a time.
The test commands derived a separate database URL by adding `_news_routes` to the configured database name.
The existing setup then created its `_test` database. This kept Task 7 test resets separate from Task 6.
No database URL or credential appears in this report.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL running. Redis was also healthy in `docker compose ps`. |
| `pnpm --filter @crypto-force/api exec vitest run test/news.routes.test.ts` before implementation | 1 | All 17 tests failed because News routes returned 404. |
| The same test command after implementation | 0 | All 17 tests passed. |
| The crawl lifecycle test with forced queue rejection | 1 | The expected 200 became 503. The runner restored the test file. |
| The full News route test command after restoration | 0 | All 17 tests passed. |
| News route tests before the settings reset fix | 1 | The queue failure test read interval 2 and the previous crawl timestamp. |
| News route tests after the settings reset fix | 0 | All 17 tests passed. |
| Scoped ESLint with `--fix` | 0 | Six Task 7 code files passed. |
| Scoped Prettier with `--write` | 0 | Six Task 7 code files formatted. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API types passed. |
| `pnpm --filter @crypto-force/api build` | 0 | API build passed. |
| `pnpm --filter @crypto-force/api exec vitest run test/strategy-backtest/http-contracts.test.ts` | 0 | All 18 existing HTTP tests passed without a News service. |
| `pnpm --filter @crypto-force/api exec vitest run test/market-data/http.test.ts` | 0 | All 28 existing HTTP tests passed without a News service. |
| Final scoped ESLint | 0 | Six Task 7 code files passed. |
| Final scoped Prettier check | 0 | Six code files, three task documents, and the changelog passed. |
| `git diff --check` and `git diff --cached --check` | 0 | No whitespace errors. |
| English STE lint | 0 | The report and new production messages passed. |
| Vietnamese STE lint | 0 | The new changelog entry passed. |
| `graphify update .` | 0 | Updated the local code graph. |
| `pnpm check:exports` | 1 | 20 unused exports and 16 unused types in unchanged files. No Task 7 symbol appeared. |
| `pnpm check:docs` | 1 | 28 existing problems in unchanged Market Data knowledge files. |

The HTTP tests check all nine auth guards, feed filtering, article detail, source toggles, validation, account isolation, and crawl lifecycle.
Queue failures return safe 503 responses while health and stored news remain readable.
Every News response checked by the tests carries `Cache-Control: no-store`, including error responses.

## Retries and limits

The first test attempt stopped before test execution because the separate base database did not exist.
The first database setup command failed because Windows removed quotes from an inline Node command.
A Node script through standard input created the base database. The next test run reached all 17 expected failures.
The report initially failed text lint because it mixed two verbs for the same action. Using one verb resolved the finding.
The project skill has no Vietnamese lint script. The Vietnamese check used the script in `C:/Users/Duy/.agents/skills/asd-ste100/`.

Independent review found no production defect and one test isolation gap.
The fixture shared stored crawl settings between tests. It now removes those settings before each test.
A default-settings assertion failed before this fix and passed after the fix.
The reviewer checked the fix and found no remaining issue.
The fix stays within the Task 7 fixture. No repository convention or Lesson Learned changed.

This task does not check the browser, live news providers, River AI, or a full production process startup and shutdown.
It does not close the Phase 2 exit gate. Phase 2 still needs its combined gate evidence.
