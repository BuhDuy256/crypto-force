# Task 5: BullMQ News Queue and Worker Pipeline

Read this file to learn the steps of Task 5, which implements `BullMqNewsQueue`, worker news persistence, decoupled `Collect` and `Analyze` job handlers, and worker startup wiring.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/architecture/16-news-sentiment.md` (sections `Pipeline tách giai đoạn và hợp đồng lưu trữ` and `Cô lập lỗi và chính sách retry`)
- `packages/shared/src/types/news-ports.ts`
- `apps/api/src/database/schema/news.ts`
- `apps/worker/src/index.ts`

**Files:**

- Change: `apps/worker/package.json` (add `bullmq` dependency)
- Create: `apps/worker/src/news/bullmq-connection.ts`
- Create: `apps/worker/src/news/bullmq-news-queue.ts`
- Create: `apps/worker/src/repositories/worker-news.repository.ts`
- Create: `apps/worker/src/jobs/news-collect.handler.ts`
- Create: `apps/worker/src/jobs/news-analyze.handler.ts`
- Change: `apps/worker/src/index.ts` (register News BullMQ workers and close them during `shutdown`)
- Test: `apps/worker/test/news-pipeline.test.ts`

**Interfaces:**

- Uses from `@crypto-force/shared`: `NEWS_COLLECT_QUEUE_NAME`, `NEWS_ANALYZE_QUEUE_NAME`, `DEFAULT_NEWS_SOURCES`, `NewsProvider`, `SentimentAnalyzer`, `NewsQueue`, `newsCollectJobPayloadSchema`, `newsAnalyzeJobPayloadSchema`, `RawNewsItem`, `NewsSentimentResult`
- Uses from `apps/worker/src/news/`: `createRssNewsProvider`, `createJsonApiNewsProvider`, `createRiverSentimentAnalyzer`
- Produces in `apps/worker/src/news/bullmq-connection.ts`:
  - `parseRedisConnectionOptions(redisUrl: string, mode: 'producer' | 'worker'): ConnectionOptions`
- Produces in `apps/worker/src/news/bullmq-news-queue.ts`:
  - `createWorkerBullMqNewsQueue(options: { redisUrl: string; logger: Logger }): NewsQueue`
- Produces in `apps/worker/src/repositories/worker-news.repository.ts`:
  - `createWorkerNewsRepository(pool: pg.Pool): WorkerNewsRepository` with methods `ensureDefaultSources`, `findSourceByKey`, `recordSourceSuccess`, `recordSourceFailure`, `insertArticleIfNew`, `findArticleById`, `findCachedSentiment`, `saveSentiment`
- Produces in `apps/worker/src/jobs/news-collect.handler.ts`:
  - `createNewsCollectHandler(deps: NewsCollectHandlerDeps): (rawPayload: unknown, signal?: AbortSignal) => Promise<{ insertedCount: number; duplicateCount: number; skippedDisabled: boolean }>`
- Produces in `apps/worker/src/jobs/news-analyze.handler.ts`:
  - `createNewsAnalyzeHandler(deps: NewsAnalyzeHandlerDeps): (rawPayload: unknown, signal?: AbortSignal) => Promise<{ status: 'analyzed' | 'cache_hit' | 'missing_article' }>`

**STOP when:**

- PostgreSQL or Redis container is not running before integration tests start.
- `news-collect.handler.ts` imports or calls `SentimentAnalyzer`.
- A Redis connection failure in `apps/worker/src/index.ts` exits the worker process or blocks `pg-boss` Backtest and Search startup.

**Forbidden:**

- Call `SentimentAnalyzer` inside `news-collect.handler.ts`.
- Import from `apps/api/src/**` inside `apps/worker`.
- Store fake or zeroed sentiment rows when `SentimentAnalyzer` throws an error.

- [x] **Step 1: Add `bullmq` to `apps/worker`**

Run: `pnpm --filter @crypto-force/worker add bullmq`
Expected: PASS. Exit code 0 and `bullmq` appears in `apps/worker/package.json`.

- [x] **Step 2: Write failing integration tests for the worker News pipeline**

Create `apps/worker/test/news-pipeline.test.ts` backed by PostgreSQL (`DATABASE_URL` test database) and local stub `NewsProvider`, stub `SentimentAnalyzer`, and stub `NewsQueue`. Include a dedicated Redis queue test using `REDIS_URL`. Include these concrete test cases:

- `Collect -> Store -> Enqueue`: stub provider returns two new `RawNewsItem` records. `news-collect.handler` inserts both rows into `news_articles`, enqueues two `news.analyze` jobs with `model` and `promptVersion`, updates `news_sources.health_status = 'ok'` and `consecutive_failures = 0`, and never calls `SentimentAnalyzer`.
- URL and content deduplication: second collect run returns one item with a duplicate `canonicalUrl` and one item with a new URL but duplicate `rawPayloadHash`. Handler inserts `0` rows, reports `duplicateCount: 2`, and enqueues `0` analyze jobs.
- Disabled source skip: when `news_sources.enabled = false`, handler skips `provider.fetchLatest()` and returns `skippedDisabled: true`.
- Source failure health transitions: 1st and 2nd provider errors set `health_status = 'degraded'` and increment `consecutive_failures`. A 3rd consecutive error sets `health_status = 'down'`. A subsequent success resets `consecutive_failures = 0` and `health_status = 'ok'`.
- `Analyze` cache miss and cache hit: first analyze job for `(newsId, model, 'v1')` calls stub `SentimentAnalyzer` once and writes one row in `news_sentiments`. Second analyze job for the same `(newsId, model, 'v1')` returns `status: 'cache_hit'` with `0` additional `SentimentAnalyzer` calls.
- Prompt version invalidation: analyze job for the same `newsId` and `model` with `promptVersion: 'v2'` calls `SentimentAnalyzer` once and inserts a second row in `news_sentiments`.
- Analyzer failure isolation: when `SentimentAnalyzer` throws `SENTIMENT_INVALID_RESPONSE`, handler rethrows for BullMQ retry, writes `0` rows to `news_sentiments`, and keeps the article row intact in `news_articles`.
- `BullMqNewsQueue` against local Redis: `enqueueCollect`, `enqueueAnalyze`, `scheduleRecurringCollect`, `removeRecurringCollect`, and `stop` succeed with non-empty job IDs and clean up test jobs.

- [x] **Step 3: Run the test and check that it fails**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-pipeline.test.ts`
Expected: FAIL. Vitest reports missing modules for the new pipeline files.

- [x] **Step 4: Implement BullMQ connection, queue adapter, worker repository, and handlers**

Implement the five files with these fixed rules:

1. `apps/worker/src/news/bullmq-connection.ts`: parse `redisUrl` with `new URL(redisUrl)`. For `'worker'` mode set `maxRetriesPerRequest: null`. For `'producer'` mode set `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout: 3000`. Enable `tls: {}` when protocol is `rediss:`.
2. `apps/worker/src/news/bullmq-news-queue.ts`: use `Queue` from `bullmq` on `NEWS_COLLECT_QUEUE_NAME` (`attempts: 3`, `backoff: { type: 'exponential', delay: 2000 }`) and `NEWS_ANALYZE_QUEUE_NAME` (`attempts: 3`, `backoff: { type: 'exponential', delay: 3000 }`). Use `upsertJobScheduler` and `removeJobScheduler` with scheduler ID `news-collect-${sourceKey}` for recurring schedules.
3. `apps/worker/src/repositories/worker-news.repository.ts`: use parameterized SQL via `pg.Pool`. `insertArticleIfNew` uses `INSERT INTO news_articles (...) VALUES (...) ON CONFLICT DO NOTHING RETURNING id`. `saveSentiment` uses `ON CONFLICT (news_id, model, prompt_version) DO NOTHING`. Health rule: `consecutive_failures >= 3` sets `'down'`, `1..2` sets `'degraded'`.
4. `apps/worker/src/jobs/news-collect.handler.ts`: parse payload with `newsCollectJobPayloadSchema`. Store each new article before calling `newsQueue.enqueueAnalyze(...)`.
5. `apps/worker/src/jobs/news-analyze.handler.ts`: parse payload with `newsAnalyzeJobPayloadSchema`. Check `findCachedSentiment(newsId, model, promptVersion)` before calling `sentimentAnalyzer.analyze(...)`.

- [x] **Step 5: Wire News workers in `apps/worker/src/index.ts`**

Register the four MVP `NewsProvider` adapters from `DEFAULT_NEWS_SOURCES` (`RssNewsProvider` for `rss`, `JsonApiNewsProvider` for `json_api`), `RiverSentimentAnalyzer`, `WorkerNewsRepository`, and two BullMQ `Worker` instances (`NEWS_COLLECT_QUEUE_NAME` with `concurrency: env.NEWS_CRAWL_CONCURRENCY` and `NEWS_ANALYZE_QUEUE_NAME` with `concurrency: env.NEWS_SENTIMENT_CONCURRENCY`). Attach `.on('error', ...)` listeners on both workers and `newsQueue` so Redis outages only log errors and never exit the process. Close both BullMQ workers and `newsQueue.stop()` inside `shutdown`.

- [x] **Step 6: Run tests, typecheck, lint, and format checks**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-pipeline.test.ts`
Expected: PASS. All test cases pass with exit code 0.

Run: `pnpm --filter @crypto-force/worker typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/worker/src/news/*.ts apps/worker/src/repositories/worker-news.repository.ts apps/worker/src/jobs/news-collect.handler.ts apps/worker/src/jobs/news-analyze.handler.ts apps/worker/src/index.ts apps/worker/test/news-pipeline.test.ts`
Expected: PASS. Exit code 0 with zero warnings or errors.

Run: `pnpm exec prettier --check apps/worker/src/news/*.ts apps/worker/src/repositories/worker-news.repository.ts apps/worker/src/jobs/news-collect.handler.ts apps/worker/src/jobs/news-analyze.handler.ts apps/worker/src/index.ts apps/worker/test/news-pipeline.test.ts`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [x] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
