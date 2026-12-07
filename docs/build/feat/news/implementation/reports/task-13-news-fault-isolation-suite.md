# Task 13: News Fault Isolation Suite and Measured Evidence

Read this report for the fault-isolation tests, measured numbers, and verification limits of Task 13.

## Purpose

Prove that a Redis outage, a News provider fault, and a River AI fault never stop Chart, Market Data, or Backtest.

## Changes

- New API test: `apps/api/test/news-fault-isolation.test.ts`. It mounts the real News service on the real BullMQ queue pointed at a closed local TCP port. It sends News crawl start and stop, stored News reads, Market Data REST, one authenticated Market Data WebSocket frame, and Backtest create and list calls.
- New Worker test: `apps/worker/test/news-fault-isolation.test.ts`. It uses the isolated database `_worker_news_fault_test`, a local RSS HTTP stub, a local River HTTP stub, and a local candle HTTP stub.
- New evidence file: `docs/testing/evidence/news/fault-isolation-v1.json`. It holds only the numbers observed in this run.
- Task status: `plan/task-13-news-fault-isolation-suite.md` steps are checked and the task is `Done` in `README.md`.

This task left no change in any production file. Each failure-first mutant below touched a production file for one run and was then restored. After the last mutant, `git status` on the six mutated files showed only the change that a parallel session made in `apps/api/src/services/news.service.ts`.

## Verification

All commands ran from the repository root.

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/api exec vitest run test/news-fault-isolation.test.ts` | 0 | 1 file, 3 tests passed |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-fault-isolation.test.ts` | 0 | 1 file, 3 tests passed |
| `pnpm exec eslint apps/api/test/news-fault-isolation.test.ts apps/worker/test/news-fault-isolation.test.ts` | 0 | No problem |
| `pnpm --filter @crypto-force/api typecheck` | 0 | Passed |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Passed |
| `pnpm exec prettier --check apps/api/test/news-fault-isolation.test.ts apps/worker/test/news-fault-isolation.test.ts docs/testing/evidence/news/fault-isolation-v1.json docs/build/feat/news/implementation/plan/task-13-news-fault-isolation-suite.md docs/build/feat/news/implementation/reports/task-13-news-fault-isolation-suite.md docs/build/feat/news/implementation/README.md` | 0 | All files use the Prettier style |
| `pnpm check:docs` | 1 | 28 problems, all in `docs/knowledge/261125-market-data-deep-dive/self-resolve/` and present before this task |
| `graphify update .` | 0 | Graph rebuilt with 10796 nodes |

The measured numbers and the two Vitest commands with their pass counts are in [fault-isolation-v1.json](../../../../../testing/evidence/news/fault-isolation-v1.json).

Outcomes:

- News crawl `start` and `stop` answer `503` with `NEWS_QUEUE_UNAVAILABLE`, and the body has no host, port, or stack trace.
- Stored News reads answer `200` and return the seeded article and the seeded analyzed count.
- Market Data REST, Market Data WebSocket, and Backtest answer without a 5xx.
- The provider and River fault modes write no sentiment row.
- The real Worker process completes the Backtest run with `status = 'completed'` and `progress_percent = 100` while Redis is unreachable.

## Failure-first evidence

Each new test failed once on a mutant, and each mutant was restored before the next one.

| Test | Mutant | Observed failure |
| --- | --- | --- |
| API crawl mapping | The `startCrawl` catch rethrew the queue error | `expected 500 to be 503` |
| API stored reads | `getSentimentSummary24h` threw an unexpected error | Statuses were `[200, 500, 200]` |
| API isolation, Market Data | `getMarketSummary` threw an unexpected error | Ten summary answers were `500` instead of `200` |
| API isolation, WebSocket | `deliverFrame` returned before `ws.send` | The `subscribed` frame never arrived |
| API isolation, Backtest | The `POST /api/backtests` handler threw | Create answers were `500` instead of `201` |
| Worker source health | The `recordSourceFailure` call was removed from the collect handler | Health stayed `{ consecutive_failures: 0, health_status: 'ok' }` instead of `{ 1, 'degraded' }` |
| Worker fake sentiments | The analyzer catch returned `{ status: 'analyzed' }` | `expected promise to reject` received `{ status: 'analyzed' }` |
| Worker Backtest under Redis outage | `void worker.run().catch(...)` became `await worker.run()` in the News startup block | Worker shutdown did not finish, and `child.exitCode` stayed `null` for 60 seconds |

The API mutants were applied and reverted with file edits. No mutant used `git checkout`, because a parallel session held uncommitted work in the tree. The final full run of both files passed after the restorations.

## Retries and notes

- Both test files passed on their first full run, before the mutants.
- ESLint rejected two tests on the first check: a status range check in the API test and an unused variable with a missing blank line in the Worker test. The fixes removed a weaker assertion or dead code; no assertion became weaker.
- A parallel session changed files in the working tree during this task, including `apps/worker/src/index.ts`, `apps/worker/src/repositories/worker-news.repository.ts`, and `packages/shared`. This task did not change those files.
- The first API typecheck failed on `apps/api/src/services/strategy.service.ts` because a shared type from that parallel session was ahead of its consumer. The same command passed later without a Task 13 change.

## Verification limits

- No live Binance, River AI, or RSS call was part of this verification.
- PostgreSQL came from the `docker-compose` container. No test connects to the Redis container; the Redis fault mode uses a local closed port.
- The suite runs one test file at a time, as the plan Global Constraints require. Both Worker test files build `apps/worker/dist`, and `tsup` cleans that folder, so parallel Worker test files can remove files that another file is loading.
- `pnpm check:docs` does not pass, and its 28 problems are outside the Task 13 files. This task does not change them.
- The numbers apply to this host and this run. The test files reproduce them.
