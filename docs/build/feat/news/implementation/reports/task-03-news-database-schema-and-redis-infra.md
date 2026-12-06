# Task 3 Report: News Database Schema, Migration, and Redis Infra

Read this report to see the changed files, verification commands, failure-first evidence, and unverified scope for Task 3.

## Changed Files

- Created: `apps/api/src/database/schema/news.ts`
- Changed: `apps/api/src/database/schema/index.ts`
- Created: `apps/api/drizzle/0009_hard_blockbuster.sql`
- Created: `apps/api/drizzle/meta/0009_snapshot.json`
- Changed: `apps/api/drizzle/meta/_journal.json`
- Changed: `docker-compose.yml`
- Changed: `.env.example`
- Changed: `package.json`
- Created: `apps/api/test/news-schema.test.ts`
- Changed: `docs/build/feat/news/implementation/plan/task-03-news-database-schema-and-redis-infra.md`
- Changed: `docs/build/feat/news/implementation/README.md`
- Changed: `docs/build/feat/news/implementation/reports/README.md`
- Created: `docs/build/feat/news/implementation/reports/task-03-news-database-schema-and-redis-infra.md`

## Verification Commands

| Command | Result | Scope and notes |
| --- | --- | --- |
| `docker compose up -d --wait postgres redis` | Exit code `0` | Ran outside the sandbox because the sandbox blocks Docker named pipe access. Both `postgres` and `redis` reached `Healthy`. |
| `docker compose exec -T redis redis-cli ping` | Exit code `0` | Ran outside the sandbox. Returned `PONG`. |
| `pnpm db:generate` | Exit code `0` | Generated `apps/api/drizzle/0009_hard_blockbuster.sql` with only `news_sources`, `news_articles`, `news_sentiments`, and `news_crawl_settings` tables, indexes, and constraints. |
| `pnpm db:migrate` | Exit code `0` | Ran outside the sandbox to reach PostgreSQL on localhost. Applied migration `0009_hard_blockbuster.sql`. |
| `pnpm --filter @crypto-force/api test test/news-schema.test.ts` | Exit code `0` | Ran outside the sandbox to reach `<POSTGRES_DB>_test`. All `6` test cases in `test/news-schema.test.ts` passed after final formatting edits. |
| `pnpm --filter @crypto-force/api typecheck` | Exit code `0` | `@crypto-force/api` passed `tsc --noEmit` with zero errors after final edits. |
| `pnpm exec eslint apps/api/src/database/schema/news.ts apps/api/src/database/schema/index.ts apps/api/test/news-schema.test.ts` | Exit code `0` | Passed with zero warnings or errors after final edits. |
| `pnpm exec prettier --check apps/api/src/database/schema/news.ts apps/api/src/database/schema/index.ts apps/api/test/news-schema.test.ts docker-compose.yml package.json` | Exit code `0` | All listed deliverable files match Prettier style after formatting `news.ts`. |
| `pnpm check:exports` | Exit code `1` | Zero unused exports in `apps/api/src/database/schema/news.ts` or `index.ts`. Only `19` pre-existing unused exports and `15` pre-existing unused exported types remain across unrelated files. |
| `graphify update .` | Exit code `0` | Rebuilt `graphify-out/` code graph (`10305` nodes, `18282` edges, `503` communities). |

## Test and Review Evidence

- Failure-first test evidence: Before creating `apps/api/src/database/schema/news.ts`, `pnpm --filter @crypto-force/api test test/news-schema.test.ts` exited with code `1` and failed on `Error: Cannot find module '../src/database/schema/news'`.
- Constraint coverage: `apps/api/test/news-schema.test.ts` verified default column values, `23505` unique errors on `canonicalUrl`, `contentHash`, and `(newsId, model, promptVersion)`, prompt-version coexistence, `23514` check errors on out-of-range `score`, `confidence`, and `refreshIntervalMinutes`, and cascade deletion from `news_sources` to `news_articles` and `news_sentiments`.
- Independent `review-change` subagent (`429836ce`): Reported `0` high, `0` medium, and `2` low findings. We updated the header comment in `apps/api/test/news-schema.test.ts` to document the real-PostgreSQL rationale and specification sources. We also checked `.env` variables directly and corrected the `.env` statement in this report (`LL-006`).

## Stops, Retries, and Unverified Scope

- Stops or retries: Sandboxed runs of `docker compose`, `pnpm db:migrate`, and `pnpm --filter @crypto-force/api test` failed on Docker pipe access or `ETIMEDOUT` against localhost, so we retried those commands outside the sandbox. An initial `prettier --check` flagged `apps/api/src/database/schema/news.ts`, so we ran `prettier --write` and re-ran every code and test check.
- Unverified scope: We did not run the full `@crypto-force/api` suite, `apps/worker` jobs, BullMQ runtime wiring against Redis (`REDIS_PORT`, `REDIS_URL`, `NEWS_SENTIMENT_PROMPT_VERSION`, `NEWS_CRAWL_CONCURRENCY`, and `NEWS_SENTIMENT_CONCURRENCY` exist in `.env` and `.env.example`), or `apps/api` REST endpoints in Task 3.
