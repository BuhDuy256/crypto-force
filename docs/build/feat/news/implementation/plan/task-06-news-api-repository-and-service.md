# Task 6: News API Repository, BullMQ Producer, and Service

Read this file to learn the steps of Task 6, which builds the API `BullMqNewsQueue` producer, Drizzle `NewsRepository`, and `NewsService` with 24h sentiment aggregation and Redis fault isolation.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/UCs/news.md` (rules `NW-13`, `NW-17`, `NW-18` to `NW-21`, `NW-28` to `NW-31`, `NW-35` to `NW-37`, `NW-48`, `NW-61`)
- `docs/conventions/project-structure.md` (section `API: layer-based`)
- `packages/shared/src/schemas/news.schema.ts`
- `packages/shared/src/types/news-ports.ts`
- `apps/api/src/database/schema/news.ts`
- `apps/api/src/providers/backtest/pg-boss-queue.ts`

**Files:**

- Change: `apps/api/package.json` (add `bullmq` dependency)
- Create: `apps/api/src/providers/news/bullmq-news-queue.ts`
- Create: `apps/api/src/repositories/news.repository.ts`
- Create: `apps/api/src/services/news.service.ts`
- Test: `apps/api/test/news.service.test.ts`

**Interfaces:**

- Uses from `@crypto-force/shared`: `DEFAULT_NEWS_SOURCES`, `NEWS_COLLECT_QUEUE_NAME`, `NEWS_ANALYZE_QUEUE_NAME`, `NewsQueue`, `NewsArticle`, `NewsFeedQuery`, `NewsFeedResponse`, `NewsSentimentSummary24h`, `NewsSourceItem`, `NewsSourcesResponse`, `ToggleNewsSourceInput`, `NewsCrawlConfig`, `UpdateNewsCrawlConfigInput`, `StartCrawlResponse`, `newsCollectJobPayloadSchema`, `newsAnalyzeJobPayloadSchema`
- Produces in `apps/api/src/providers/news/bullmq-news-queue.ts`:
  - `createBullMqNewsQueue(options: { redisUrl: string; logger: Logger }): NewsQueue`
- Produces in `apps/api/src/repositories/news.repository.ts`:
  - `createNewsRepository(db: Database): NewsRepository` with methods `ensureDefaultSources`, `listFeed`, `getArticleById`, `getSentimentSummary24h`, `listSources`, `toggleSource`, `getOrCreateCrawlConfig`, `updateCrawlConfig`, `setCrawlState`
- Produces in `apps/api/src/services/news.service.ts`:
  - `createNewsService(deps: { repository: NewsRepository; newsQueue: NewsQueue; logger: Logger; now: () => Date }): NewsService`
  - `NewsService` methods: `getFeed`, `getArticleDetail`, `getSentimentSummary24h`, `listSources`, `toggleSource`, `getCrawlConfig`, `updateCrawlConfig`, `startCrawl`, `stopCrawl`

**STOP when:**

- `apps/api/src/services/news.service.ts` imports `bullmq`, `drizzle-orm`, `express`, or any file in `apps/api/src/providers/`.
- `SentimentSummary24h` returns `NaN` or counts unanalyzed articles as `0` confidence or neutral sentiment.

**Forbidden:**

- Import `providers/` inside `apps/api/src/services/news.service.ts` or `apps/api/src/repositories/news.repository.ts`.
- Expose `REDIS_URL`, stack traces, or raw driver errors in `AppError.message`.

- [ ] **Step 1: Add `bullmq` to `apps/api`**

Run: `pnpm --filter @crypto-force/api add bullmq`
Expected: PASS. Exit code 0 and `bullmq` appears in `apps/api/package.json`.

- [ ] **Step 2: Write failing integration tests for `NewsRepository` and `NewsService`**

Create `apps/api/test/news.service.test.ts` backed by PostgreSQL test database and an injectable stub `NewsQueue`. Include these concrete test cases:

- `ensureDefaultSources`: inserts all four `DEFAULT_NEWS_SOURCES` rows and stays idempotent on a second call.
- `getFeed` 24h window and disabled sources: seeds articles inside 24h (enabled source, disabled source, unanalyzed article) and one article older than 24h. Asserts only enabled-source articles within 24h appear in `items`, `counts` reflects enabled 24h items, `totalLast24h` includes disabled-source 24h items, and `hiddenByDisabledSources` equals the count of disabled-source 24h items.
- `getFeed` filtering and cursor pagination: filters by `asset: 'BTC'` and `sentiment: 'positive'`. Fetches page 1 with `limit: 2`, uses `nextCursor` for page 2, and asserts deterministic descending `(publishedAt, id)` order with no overlap. Invalid cursor throws `AppError(400, 'INVALID_QUERY', ...)`.
- `getArticleDetail`: returns `NewsArticle` for an existing ID and throws `AppError(404, 'NEWS_ARTICLE_NOT_FOUND', ...)` for an unknown UUID.
- `getSentimentSummary24h` excludes unanalyzed rows (`NW-48`): seeds two analyzed articles (`positive` 0.8 confidence, `negative` 0.6 confidence) and two unanalyzed articles in the last 24h. Also seeds two analyzed articles in the previous 24h (`[now - 48h, now - 24h)`). Asserts `articlesAnalysed === 2`, `averageConfidence === 0.7`, `positivePercent + neutralPercent + negativePercent === 100`, exact `deltaVsPrevious24h`, `topEventTypes.length <= 5`, and exact `sourceCoverage`.
- `getSentimentSummary24h` zero analyzed articles: asserts `articlesAnalysed === 0`, `averageConfidence === null`, `distribution` is `{ positivePercent: 0, neutralPercent: 0, negativePercent: 0 }`, and no `NaN` value exists.
- `toggleSource`: disables one source, asserts `enabledCount` decreases, and asserts `getFeed` hides its articles immediately (`NW-61`). Unknown source UUID throws `AppError(404, 'NEWS_SOURCE_NOT_FOUND', ...)`.
- `startCrawl` and `stopCrawl`: `startCrawl` enqueues collect jobs and recurring schedules for every enabled source, sets `isCrawling: true` and `lastCrawlAt`, and returns `enqueuedJobIds`. `stopCrawl` removes recurring schedules, sets `isCrawling: false`, and keeps all stored articles (`NW-13`).
- Redis failure isolation (`NW-17`, `NW-08`): stub `NewsQueue` rejects with `Error('connect ECONNREFUSED redis://secret:6379')`. `startCrawl` throws `AppError(503, 'NEWS_QUEUE_UNAVAILABLE', 'News crawl service is temporarily unavailable.')`, keeps `isCrawling: false`, and never includes `redis://` or `ECONNREFUSED` in `error.message`.

- [ ] **Step 3: Run the test and check that it fails**

Run: `pnpm --filter @crypto-force/api exec vitest run test/news.service.test.ts`
Expected: FAIL. Vitest reports missing modules for the new news files.

- [ ] **Step 4: Implement `BullMqNewsQueue`, `NewsRepository`, and `NewsService`**

Implement the three files with these fixed rules:

1. `apps/api/src/providers/news/bullmq-news-queue.ts`: parse `redisUrl` with `new URL(redisUrl)` and set producer options `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout: 3000`. Attach `.on('error', ...)` listeners that log via `logger.error`. Use `upsertJobScheduler` and `removeJobScheduler` with ID `news-collect-${sourceKey}`.
2. `apps/api/src/repositories/news.repository.ts`: use Drizzle queries on `newsSources`, `newsArticles`, `newsSentiments`, `newsCrawlSettings`. Encode cursor as base64url JSON `{ publishedAt, id }`. When `articlesAnalysed > 0`, round distribution percentages to integers and add `100 - (pos + neu + neg)` to the largest bucket so the sum equals `100`.
3. `apps/api/src/services/news.service.ts`: import only `NewsQueue` from `@crypto-force/shared`. Catch queue errors in `startCrawl` and `stopCrawl`, log a sanitized warning with `event: 'news.queue_unavailable'`, and throw `new AppError(503, 'NEWS_QUEUE_UNAVAILABLE', 'News crawl service is temporarily unavailable.')`.

- [ ] **Step 5: Run tests, typecheck, lint, and format checks**

Run: `pnpm --filter @crypto-force/api exec vitest run test/news.service.test.ts`
Expected: PASS. All test cases pass with exit code 0.

Run: `pnpm --filter @crypto-force/api typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/api/src/providers/news/bullmq-news-queue.ts apps/api/src/repositories/news.repository.ts apps/api/src/services/news.service.ts apps/api/test/news.service.test.ts`
Expected: PASS. Exit code 0 with zero warnings or errors.

Run: `pnpm exec prettier --check apps/api/src/providers/news/bullmq-news-queue.ts apps/api/src/repositories/news.repository.ts apps/api/src/services/news.service.ts apps/api/test/news.service.test.ts`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
