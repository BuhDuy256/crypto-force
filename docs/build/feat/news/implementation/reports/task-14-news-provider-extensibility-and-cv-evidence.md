# Task 14: NewsProvider Extensibility Proof, Cache Metrics, and CV Evidence

Read this report for the zero-core-edit adapter proof, the measured cache numbers, and the verification limits of Task 14.

## Purpose

Prove that a new `NewsProvider` adapter runs through the unchanged Collect, Store, and Analyze pipeline, then record only measured dedup, cache, and prompt-version numbers in the CV goal.

## Changes

- New adapter: `apps/worker/src/news/reddit-json-news-provider.ts`. It parses a Reddit listing payload, canonicalizes each URL, drops posts without a supported asset, and returns `RawNewsItem` rows.
- New test: `apps/worker/test/news-provider-extensibility.test.ts`. It uses the isolated database `_worker_news_ext_test` plus local listing and River AI HTTP stubs.
- New test: `apps/worker/test/news-cv-metrics.test.ts`. It uses the isolated database `_worker_news_metrics_test`, a local RSS stub, and a local River AI stub that counts calls.
- New evidence: `docs/testing/evidence/news/extensibility-provider-v1.json` and `docs/testing/evidence/news/cache-hit-and-backtest-v1.json`.
- Changed: `docs/build/feat/news/cv-goal.md`. The five knowledge pillars are `Verified`, the metrics section no longer claims that no measurement exists, and a `Kết quả đo thực tế (Measured Evidence)` section links the three evidence files and states the measurement conditions.
- Task status: `plan/task-14-news-provider-extensibility-and-cv-evidence.md` steps are checked, the task row is `In review`, and the Phase 4 row in `README.md` is `In review`.

No production file outside the new adapter changed. The working tree held uncommitted changes from a parallel session during this task; this task did not edit them.

## Verification

All commands ran from the repository root.

| Command | Exit code | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-provider-extensibility.test.ts` with the adapter removed | 1 | Suite failed: `Cannot find module '../src/news/reddit-json-news-provider'` |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-provider-extensibility.test.ts` | 0 | 1 file, 2 tests passed |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-cv-metrics.test.ts` | 0 | 1 file, 1 test passed |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-sentiment-backtest.test.ts` | 0 | 1 file, 7 tests passed |
| `pnpm exec eslint apps/worker/src/news/reddit-json-news-provider.ts apps/worker/test/news-provider-extensibility.test.ts apps/worker/test/news-cv-metrics.test.ts` | 0 | No problem |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Passed |
| `pnpm check:exports` | 1 | 20 unused exports and 16 unused types, all present before this task; the new adapter file is not in the report |
| `pnpm exec prettier --check` on the three new source or test files, the two evidence files, and `cv-goal.md` | 0 | All files use the Prettier style |
| `pnpm check:docs` | 1 | 28 problems, all in `docs/knowledge/261125-market-data-deep-dive/self-resolve/` and present before this task |
| `graphify update .` | 0 | Graph rebuilt with 10831 nodes |

## Measured results

The two evidence files hold these numbers, and the tests reproduce them:

| Metric | Value |
| --- | --- |
| Articles per pass | 10 |
| Pass 1 River AI calls | 10 |
| Pass 2 duplicates skipped | 10 of 10 (`100%`) |
| Pass 3 cache hits | 10 of 10 (`100%`) |
| Pass 3 additional River AI calls | 0 |
| Pass 4 River AI calls at prompt version `v2` | 10 |
| Stored `news_sentiments` rows after four passes | 20 (10 for `v1`, 10 for `v2`) |
| Production files created for the new adapter | 1 |
| Core layer edits (`shared`, worker repository, collect handler, analyze handler, sentiment analyzer, API, Web) | 0 each |

The backtest evidence in `cache-hit-and-backtest-v1.json` points to two passing tests in `news-sentiment-backtest.test.ts`: the composite `rsi` plus `news_sentiment` run is deterministic through the thread pool, and future news never alters earlier trades.

## Failure-first evidence

| Test | Fault | Observed failure |
| --- | --- | --- |
| Extensibility suite, before the adapter existed | The adapter module was renamed away | `Cannot find module '../src/news/reddit-json-news-provider'` from the test import |
| Extensibility test 2 | The listing stub answered HTTP 500 before the successful collect | `collect` rejected with `The news source returned an HTTP error.` |
| Metrics test, RSS pass | The RSS stub answered HTTP 500 before pass 1 | `collect` rejected with `The news source returned an HTTP error.`, and `news_articles` stayed empty |
| Metrics test, cache pass | The River AI stub answered HTTP 429 for an uncached `v3` job after pass 4 | `analyze` rejected with `The sentiment provider is unavailable.`, and `news_sentiments` stayed at 20 rows |

## Retries and notes

- ESLint rejected the first version of the adapter and the metrics test: four missing blank lines across two rounds and one type-only import written as an inline specifier. The fixes added formatting only.
- Prettier reformatted the adapter and the metrics test; both files passed ESLint, typecheck, and both tests afterwards.
- The first draft of the metrics test checked a River AI fault through a job for a missing article, so the assertion never reached the analyzer. The draft was replaced by the RSS HTTP 500 check and a final River AI HTTP 429 check for an uncached `v3` job. No assertion became weaker.
- `pnpm check:exports` fails on 20 unused exports and 16 unused types that exist outside this task. `createRedditJsonNewsProvider` is not listed: the adapter is deliberately not registered in the worker composition root, so knip sees the file as an unreferenced file, and `--include exports,types` does not report unused files.
- `pnpm check:docs` fails on 28 problems under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`, all present before this task. The changed files in `docs/build/feat/news/` and the two evidence files add no problem.

## Verification limits

- No live RSS, Reddit, or River AI request was part of this verification. Every feed and model response came from a local HTTP stub, so provider latency and API cost are not measured.
- The adapter is not wired into the running worker. Task 14 proves the adapter boundary and the pipeline compatibility; a production source for `createRedditJsonNewsProvider` is outside this task.
- The numbers apply to this host and this run. The two test files reproduce them, and the evidence files record the commands.
- The Phase 4 `review-change` gate is not run here. The roadmap row is `In review` for the orchestrator.
