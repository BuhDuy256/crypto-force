# Task 7: News REST Routes and API Composition Root

Read this file to learn the steps of Task 7, which adds `/api/news/*` routes and wires News into the API composition root.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/conventions/project-structure.md` (section `API: layer-based`)
- `apps/api/src/api/routes/backtest.route.ts`
- `apps/api/src/api/controllers/backtest.controller.ts`
- `apps/api/src/api/routes/index.ts`
- `apps/api/src/app.ts` (constant `RESOURCE_PATH_PATTERNS` and function `createApp`)
- `apps/api/src/index.ts`

**Files:**

- Create: `apps/api/src/api/controllers/news.controller.ts`
- Create: `apps/api/src/api/routes/news.route.ts`
- Change: `apps/api/src/api/routes/index.ts` (add optional `newsService` dependency and mount `/news`)
- Change: `apps/api/src/app.ts` (add optional `newsService` dependency and `/api/news/*` entries in `RESOURCE_PATH_PATTERNS`)
- Change: `apps/api/src/index.ts` (create `newsRepository`, `newsQueue`, and `newsService`, seed default sources, and stop `newsQueue` on shutdown)
- Test: `apps/api/test/news.routes.test.ts`

**Interfaces:**

- Uses from `@crypto-force/shared`: `newsFeedQuerySchema`, `newsFeedResponseSchema`, `newsSentimentSummary24hSchema`, `newsArticleSchema`, `newsSourcesResponseSchema`, `newsSourceItemSchema`, `toggleNewsSourceInputSchema`, `newsCrawlConfigSchema`, `updateNewsCrawlConfigInputSchema`, `startCrawlResponseSchema`
- Uses from `apps/api/src/services/news.service.ts`: `NewsService`, `createNewsService`
- Uses from `apps/api/src/repositories/news.repository.ts`: `createNewsRepository`
- Uses from `apps/api/src/providers/news/bullmq-news-queue.ts`: `createBullMqNewsQueue`
- Produces HTTP endpoints under `/api/news` (all require an authenticated session and return `Cache-Control: no-store`):
  - `GET /api/news/feed` -> `200` `NewsFeedResponse`
  - `GET /api/news/sentiment-summary` -> `200` `NewsSentimentSummary24h`
  - `GET /api/news/articles/:id` -> `200` `NewsArticle` (`400` on invalid UUID, `404` when absent)
  - `GET /api/news/sources` -> `200` `NewsSourcesResponse`
  - `PATCH /api/news/sources/:id` -> `200` `NewsSourceItem` (`400` on invalid UUID or body, `404` when absent)
  - `GET /api/news/crawl-config` -> `200` `NewsCrawlConfig`
  - `PUT /api/news/crawl-config` -> `200` `NewsCrawlConfig` (`400` on invalid body)
  - `POST /api/news/crawl/start` -> `200` `StartCrawlResponse` (`503` `NEWS_QUEUE_UNAVAILABLE` on queue failure)
  - `POST /api/news/crawl/stop` -> `200` `NewsCrawlConfig` (`503` `NEWS_QUEUE_UNAVAILABLE` on queue failure)

**STOP when:**

- Any `/api/news/*` route skips `requireSession(auth)` or omits `Cache-Control: no-store`.
- `apps/api/src/api/controllers/news.controller.ts` or `news.route.ts` imports from `repositories/`, `database/`, or `providers/`.
- Existing API tests break because `createApp` requires `newsService`.

**Forbidden:**

- Make `newsService` required in `AppDependencies` or `ApiRouterDependencies`.
- Log raw article UUIDs or source UUIDs in `RESOURCE_PATH_PATTERNS`.

- [x] **Step 1: Write failing HTTP integration tests for `/api/news/*`**

Create `apps/api/test/news.routes.test.ts` mounting `createApp` with real PostgreSQL, real `createNewsRepository`, real `createNewsService`, and an injectable stub `NewsQueue`. Include these concrete test cases:

- Auth guard: unauthenticated requests to `GET /api/news/feed`, `GET /api/news/sentiment-summary`, `GET /api/news/sources`, `GET /api/news/crawl-config`, and `POST /api/news/crawl/start` return `401` with `error.code === 'UNAUTHENTICATED'`.
- Feed and detail: authenticated `GET /api/news/feed?asset=BTC&sentiment=all&limit=10` returns `200` matching `newsFeedResponseSchema` and header `Cache-Control: no-store`. `GET /api/news/articles/:id` returns `200` matching `newsArticleSchema`, `400` for non-UUID ID, and `404` for unknown UUID.
- Sentiment summary: authenticated `GET /api/news/sentiment-summary` returns `200` matching `newsSentimentSummary24hSchema`.
- Sources toggle: authenticated `GET /api/news/sources` returns `200` matching `newsSourcesResponseSchema`. `PATCH /api/news/sources/:id` with `{ enabled: false }` returns `200` matching `newsSourceItemSchema`, and subsequent `GET /api/news/feed` hides that source's articles.
- Crawl config and lifecycle: `GET /api/news/crawl-config` returns defaults. `PUT /api/news/crawl-config` with `{ sourceType: 'rss', assets: ['BTC', 'ETH'], refreshIntervalMinutes: 2 }` returns `200` matching `newsCrawlConfigSchema`. Invalid payload (`refreshIntervalMinutes: 10`) returns `400 INVALID_BODY`. `POST /api/news/crawl/start` returns `200` matching `startCrawlResponseSchema`, and `POST /api/news/crawl/stop` returns `200` with `isCrawling: false`.
- Fault isolation (`NW-07`, `NW-08`, `NW-17`): when stub `NewsQueue` fails, `POST /api/news/crawl/start` returns `503` with `error.code === 'NEWS_QUEUE_UNAVAILABLE'` and safe message, while `GET /api/health` and `GET /api/news/feed` still return `200`.

- [x] **Step 2: Run the test and check that it fails**

Run: `pnpm --filter @crypto-force/api exec vitest run test/news.routes.test.ts`
Expected: FAIL. Routes return `404 NOT_FOUND` or fail on missing controller/route modules.

- [x] **Step 3: Implement `news.controller.ts`, `news.route.ts`, and wire `routes/index.ts`, `app.ts`, and `index.ts`**

1. `apps/api/src/api/controllers/news.controller.ts`: parse query, body, and UUID params with Zod schemas from `@crypto-force/shared`. Throw `AppError(400, 'INVALID_QUERY', ...)` or `AppError(400, 'INVALID_BODY', ...)` on invalid input.
2. `apps/api/src/api/routes/news.route.ts`: set `Cache-Control: no-store`, mount `requireSession(auth)`, `sessionUser`, and `express.json()` in that order, then register the nine endpoints.
3. `apps/api/src/api/routes/index.ts`: accept optional `newsService?: NewsService` and mount `apiRouter.use('/news', createNewsRouter({ auth, newsService, sessionUser }))` when defined.
4. `apps/api/src/app.ts`: accept optional `newsService?: NewsService`, pass it to `createApiRouter`, and add `/api/news/feed`, `/api/news/sentiment-summary`, `/api/news/articles/:id`, `/api/news/sources`, `/api/news/sources/:id`, `/api/news/crawl-config`, `/api/news/crawl/start`, and `/api/news/crawl/stop` to `RESOURCE_PATH_PATTERNS`.
5. `apps/api/src/index.ts`: create `newsRepository`, run `await newsRepository.ensureDefaultSources()`, create `newsQueue = createBullMqNewsQueue({ redisUrl: env.REDIS_URL, logger })`, create `newsService`, pass `newsService` to `createApp`, and close `newsQueue.stop()` inside `shutdown` with `.catch(...)`.

- [x] **Step 4: Run tests, typecheck, lint, exports, and format checks**

Result: Scoped checks passed. Exports and documentation checks reported existing findings in unchanged files.
See the [execution report](../reports/task-07-news-rest-routes-and-composition-root.md) for command results and limits.

Run: `pnpm --filter @crypto-force/api exec vitest run test/news.routes.test.ts`
Expected: PASS. All test cases pass with exit code 0.

Run: `pnpm --filter @crypto-force/api typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/api/src/api/controllers/news.controller.ts apps/api/src/api/routes/news.route.ts apps/api/src/api/routes/index.ts apps/api/src/app.ts apps/api/src/index.ts apps/api/test/news.routes.test.ts`
Expected: PASS. Exit code 0 with zero warnings or errors.

Run: `pnpm exec prettier --check apps/api/src/api/controllers/news.controller.ts apps/api/src/api/routes/news.route.ts apps/api/src/api/routes/index.ts apps/api/src/app.ts apps/api/src/index.ts apps/api/test/news.routes.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm check:exports`
Expected: PASS. Zero new unused exports or unused dependencies introduced by Phase 2 files.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [x] **Step 5: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
