# Task 5: BullMQ News Queue and Worker Pipeline

Read this file to check the News pipeline changes, test evidence, and remaining verification scope.

## Changes

- Added the Redis connection parser and BullMQ adapter in `apps/worker/src/news/`.
- Added `worker-news.repository.ts` and separate Collect and Analyze handlers.
- Registered four providers and two BullMQ workers in `apps/worker/src/index.ts`.
- Added cancellation and resource cleanup during shutdown. News jobs drain before the database pool closes.
- Added configurable prompt metadata in `river-sentiment-analyzer.ts`.
- Added migration `0010_bitter_mercury.sql`, its snapshot, and the matching Drizzle schema field.
- Added `news-pipeline.test.ts` and one analyzer regression test.
- Updated the architecture, implementation index, task checklist, and changelog.

## Scope corrections and retries

The user authorized scope corrections after the first dependency failure.

- The first `pnpm add bullmq` returned exit code 1 with `ERR_PNPM_IGNORED_BUILDS`.
- `pnpm-workspace.yaml` now rejects the optional build script for `msgpackr-extract` explicitly.
- The installed `msgpackr` README identifies the native addon as optional acceleration.
- `pnpm install` returned exit code 0 after that change.
- BullMQ 6 required a separate Redis client. The first Redis test failed on the missing client.
- `pnpm --filter @crypto-force/worker add bullmq@5` installed BullMQ 5.81.6 with exit code 0.
- The TDD skill path in the task was absent. The executor read the installed global TDD skill.
- A test process inherited `--input-type=module` into worker threads. The test launcher now uses a CommonJS eval entry.
- Typecheck found payload widening and nullable output streams. The executor fixed both errors.

The handoff test exposed a stored article that lost its Analyze job after an enqueue failure.
The added `analysis_enqueued_at` column records successful handoff.
Each Collect job recovers up to 100 pending articles before fetching the source.
The agent selected this batch limit under the user's authorization to bound work per job.
Remaining articles wait for another Collect job.
Job IDs use a hash of the article, model, and prompt tuple.
This avoids delimiter collisions and reuses a job during repeated enqueue attempts.

## Failure evidence

- Before implementation, the pipeline test returned exit code 1 because pipeline modules were absent.
- Before recovery, the handoff test expected two enqueue calls and observed one. Exit code: 1.
- Before hashing, the queue test expected two distinct version IDs and observed one. Exit code: 1.
- Twelve source mutants each returned exit code 1 in the selected tests.
- The mutants changed source enablement, deduplication, health transitions, health reset, cache reuse, analysis, missing articles, recovery, retries, connections, and prompt metadata.
- A compiled error-handler mutant called `process.exit(77)` on Redis failure. The process test returned exit code 1.
- Each mutation restored the original file in a `finally` block.

## Verification

| Command or scope | Exit code | Result |
| --- | --- | --- |
| Worker `vitest run test/news-pipeline.test.ts` | 0 | 13 tests passed |
| Worker `vitest run test/river-sentiment-analyzer.test.ts` | 0 | 10 tests passed |
| API `vitest run test/news-schema.test.ts` | 0 | 6 tests passed against migrations |
| Worker `vitest run test/news-providers.test.ts` | 0 | 23 tests passed |
| `pnpm db:generate` | 0 | Generated the handoff migration |
| Worker build | 0 | Built the process used by the outage test |
| Worker typecheck | 0 | Passed |
| API typecheck | 0 | Passed |
| Scoped ESLint fix | 0 | Passed |
| Scoped Prettier write | 0 | Passed |
| Scoped ESLint check | 0 | Passed |
| Scoped Prettier check | 0 | Passed |
| `graphify update .` | 0 | Updated the code graph |
| `pnpm check:docs` | 1 | 28 problems in unchanged Knowledge files, matching the Task 4 report |
| Changed-document `checkFile` calls | 0 | No problems in the four changed News documents |
| STE checks | 0 | Report, production messages, and added Vietnamese architecture text passed |
| Git diff checks | 0 | No whitespace errors |

The independent review found an old-artifact risk in the process test and a premature claim about checklist updates.
The process test now builds Engine and Worker before startup.
The task checklist and implementation index now record the completed steps.
The fatal-error test also failed after a source mutation and a fresh build.
Scoped lint, formatting, and Worker typecheck passed after the fixes.
The pipeline passed 13 tests with fresh builds.
The second independent review found no remaining finding.

## Limits

- Pending handoff recovery needs another Collect job for the source.
- Concurrent Analyze jobs can call the LLM before either result reaches the cache. PostgreSQL still stores one row per cache key.
- The outage test proves process startup and shutdown. Full Chart, Market Data, and Backtest fault isolation remains a Phase 4 gate.
- No live feed or River AI requests ran. Providers and the analyzer used controlled responses.
- The local application database was not migrated. Integration databases used the generated migration.
- `pnpm check` and the complete application test suites did not run.
