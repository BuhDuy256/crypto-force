# Task 6: News API Repository, Producer, and Service

Read this file to learn the Task 6 changes, test evidence, and remaining scope.

## Changes

- Added `bullmq` to `apps/api/package.json` and updated `pnpm-lock.yaml`.
- Added `apps/api/src/providers/news/bullmq-news-queue.ts` for jobs, recurring schedules, bounded connection attempts, and connection recreation after failure.
- Added `apps/api/src/repositories/news.repository.ts` for default sources, feed pagination, article detail, sentiment aggregates, and user crawl settings.
- Added `apps/api/src/services/news.service.ts` for crawl control and safe queue errors.
- Added `apps/api/test/news.service.test.ts` with 13 PostgreSQL tests and a queue double that records jobs and schedules.
- Added `apps/api/test/news-queue.test.ts` with two Redis tests, including TCP failure and recovery.
- Updated the task checklist, plan index, and changelog.

Each article uses its latest sentiment result, ordered by analysis time and ID. Reanalysis does not increase article counts.
Feed queries use descending publication time and ID. Unanalyzed articles remain visible but do not enter sentiment averages or distributions.
Source coverage counts enabled sources with healthy status and a successful response within the current 24-hour window.

## Checks

Run commands from the repository root. Test files ran separately against local PostgreSQL and Redis.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/api add bullmq` | 0 | Installed `bullmq@5.81.6`. |
| `pnpm db:up` | 0 | PostgreSQL container running. |
| `pnpm redis:up` | 0 | Redis container running. |
| `pnpm --filter @crypto-force/api exec vitest run test/news.service.test.ts` | 0 | 13 tests passed. |
| `pnpm --filter @crypto-force/api exec vitest run test/news-queue.test.ts` | 0 | Two tests passed. No unhandled errors. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API types passed. |
| Scoped `pnpm exec eslint` | 0 | Five code files passed. |
| Scoped `pnpm exec prettier --check` | 0 | Five code files and API manifest passed. |
| `git diff --check` and `git diff --cached --check` | 0 | No whitespace errors. |
| `graphify update .` | 0 | Updated the local code graph. |
| `pnpm check:docs` | 1 | 28 existing link errors in unchanged Market Data knowledge files. No Task 6 document errors. |

The static checks followed `format-and-typecheck`: ESLint fixes, Prettier, API typecheck, final ESLint, and final formatting checks.
The report, production message strings, and new changelog entry passed text lint. The full changelog contains two existing semicolon findings.
Independent review found no production defect and one test gap. The reanalysis test now checks the latest confidence and prompt version.
An oldest-first mutation caused that test to fail with exit 1. Restoring the latest-first order resolved the failure.

## Failure evidence and retries

- The first service test run exited 1 because the repository module did not exist.
- The initial implementation exposed a Drizzle selection error. Explicit subquery fields resolved the SQL and type errors.
- Repository mutations omitted a default source, ignored disabled sources and cursors, counted duplicate analyses, returned absent details, and ignored crawl intervals.
- Those repository faults caused 11 tests to fail with exit 1.
- Replacing safe queue errors with plain errors caused the other two service tests to fail with exit 1.
- Wrong scheduler intervals and false readiness caused both producer tests to fail with exit 1.
- The recovery test exposed unhandled rejections when cleanup closed connections before both initialization promises settled.
- The producer now waits for both initialization outcomes before cleanup. The next request recreates failed connections.
- A TCP proxy test initially reused its own address as the upstream address. A fixed upstream address removed that test defect.
- The mutation runner initially failed because `python` was unavailable. A second attempt failed on Windows output decoding.
- Using `uv run python -I` with explicit UTF-8 decoding resolved the runner failures. Each mutation restored the original files.
- The user authorized necessary scope extensions and continued work while Task 5 completed its review.
- English text lint passed. The project skill has no Vietnamese linter, so the changelog check used the global skill's Vietnamese linter.

## Remaining scope

REST routes, authentication checks, and composition registration belong to Task 7. This task did not test browser behavior or cross-service fault isolation.
Full repository checks did not run. Tests do not establish multi-user ownership of source-key schedules or atomic rollback after partial enqueue failure.
