# Task 2: Shared News Contracts, Ports, and Env Schema

Read this file to learn the steps of Task 2, which adds News Zod contracts, port interfaces, and Redis and News env settings in `packages/shared`.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/build/feat/news/implementation/README.md` (the section `Decisions`)
- `packages/shared/src/schemas/env.schema.ts`
- `packages/shared/src/types/search-ports.ts`
- `packages/shared/src/index.ts`
- `docs/conventions/code.md`
- `.agents/skills/tdd/SKILL.md`
- `.agents/skills/codebase-design/SKILL.md`

**Files:**

- Create: `packages/shared/src/schemas/news.schema.ts`
- Create: `packages/shared/src/types/news-ports.ts`
- Change: `packages/shared/src/schemas/env.schema.ts` (add Redis and News env fields to `apiEnvSchema` and `workerEnvSchema`)
- Change: `packages/shared/src/index.ts` (re-export all symbols from `./schemas/news.schema` and `./types/news-ports`)
- Test: `packages/shared/test/news.schema.test.ts`

**Interfaces:**

- Uses: `backendEnvSchema`, `apiEnvSchema`, and `workerEnvSchema` in `packages/shared/src/schemas/env.schema.ts`
- Produces:
  - Schemas in `packages/shared/src/schemas/news.schema.ts`: `newsAssetSchema`, `newsSourceTypeSchema`, `newsSentimentLabelSchema`, `newsEventTypeSchema`, `newsRefreshIntervalMinutesSchema`, `newsSourceHealthSchema`, `rawNewsItemSchema`, `newsSentimentResultSchema`, `newsArticleSchema`, `newsFeedQuerySchema`, `newsFeedResponseSchema`, `newsSentimentSummary24hSchema`, `newsSourceItemSchema`, `newsSourcesResponseSchema`, `toggleNewsSourceInputSchema`, `newsCrawlConfigSchema`, `updateNewsCrawlConfigInputSchema`, `startCrawlResponseSchema`, `newsCollectJobPayloadSchema`, `newsAnalyzeJobPayloadSchema`
  - Types in `packages/shared/src/schemas/news.schema.ts`: `NewsAsset`, `NewsSourceType`, `NewsSentimentLabel`, `NewsEventType`, `NewsRefreshIntervalMinutes`, `NewsSourceHealth`, `RawNewsItem`, `NewsSentimentResult`, `NewsArticle`, `NewsFeedQuery`, `NewsFeedResponse`, `NewsSentimentSummary24h`, `NewsSourceItem`, `NewsSourcesResponse`, `ToggleNewsSourceInput`, `NewsCrawlConfig`, `UpdateNewsCrawlConfigInput`, `StartCrawlResponse`, `NewsCollectJobPayload`, `NewsAnalyzeJobPayload`
  - Constants and ports in `packages/shared/src/types/news-ports.ts`: `NEWS_COLLECT_QUEUE_NAME` (`'news.collect'`), `NEWS_ANALYZE_QUEUE_NAME` (`'news.analyze'`), `NewsProvider`, `SentimentAnalyzer`, `NewsQueue`

**STOP when:**

- `graphify affected` shows an unexpected consumer broken by `apiEnvSchema` or `workerEnvSchema` defaults.
- `pnpm check:exports` reports an unused or broken public export in `packages/shared`.

**Forbidden:**

- Add runtime dependencies such as `bullmq` or `ioredis` to `packages/shared`.
- Change existing auth, market-data, strategy, backtest, or search exports in `packages/shared/src/index.ts`.

- [ ] **Step 1: Check affected workspaces for env schema changes**

Run: `graphify affected "apiEnvSchema"`
Expected: PASS. Exit code 0. Record the affected workspaces for the report.

Run: `graphify affected "workerEnvSchema"`
Expected: PASS. Exit code 0. Record the affected workspaces for the report.

- [ ] **Step 2: Write the failing schema tests in `packages/shared/test/news.schema.test.ts`**

Test cases:

- `rawNewsItemSchema` accepts a valid item with `sourceKey: 'coindesk-rss'`, `canonicalUrl: 'https://www.coindesk.com/a'`, `asset: 'BTC'`, `publishedAt: '2026-12-06T10:00:00.000Z'`, and non-empty `title`, `summary`, `content`, and `rawPayloadHash`.
- `rawNewsItemSchema` rejects a non-HTTP URL (`javascript:alert(1)`) and an unknown asset (`DOGE`).
- `newsSentimentResultSchema` accepts boundary values `score: -1`, `score: 1`, `confidence: 0`, and `confidence: 1` with `sentiment: 'positive'`, `eventType: 'etf_fund_flow'`, `model`, and `promptVersion`.
- `newsSentimentResultSchema` rejects `score: 1.01`, `score: -1.01`, `confidence: -0.01`, `confidence: 1.01`, and empty `promptVersion`.
- `newsFeedQuerySchema` applies defaults (`limit: 20`, `sentiment: 'all'`) and rejects `limit: 0` or `limit: 101`.
- `newsCrawlConfigSchema` accepts `refreshIntervalMinutes` values `1`, `2`, `3`, `4`, and `5`, and rejects `0` or `6`.
- `newsCollectJobPayloadSchema` accepts `triggeredBy: 'schedule'` and `triggeredBy: 'manual'`, and rejects an empty `sourceKey`.
- `newsAnalyzeJobPayloadSchema` requires UUID `newsId`, non-empty `model`, non-empty `promptVersion`, and ISO datetime `requestedAt`.
- `workerEnvSchema` defaults `REDIS_URL` to `'redis://localhost:6379'`, `NEWS_SENTIMENT_PROMPT_VERSION` to `'v1'`, `NEWS_CRAWL_CONCURRENCY` to `2`, `NEWS_SENTIMENT_CONCURRENCY` to `2`, `RIVER_BASE_URL` to `'https://api.river.ai/v1'`, and `RIVER_MODEL` to `'deepseek-ai/DeepSeek-V4.1-Flash-1017'`.
- `workerEnvSchema` accepts `rediss://cache.example.com:6380` and rejects `http://localhost:6379`.
- `apiEnvSchema` defaults `REDIS_URL` to `'redis://localhost:6379'` and rejects `ftp://localhost:6379`.

- [ ] **Step 3: Run the test and check that it fails**

Run: `pnpm --filter @crypto-force/shared test test/news.schema.test.ts`
Expected: FAIL. Exit code non-zero because `news.schema.ts` exports do not exist yet.

- [ ] **Step 4: Implement `packages/shared/src/schemas/news.schema.ts`**

Define all schemas and inferred TypeScript types listed in `Interfaces`:

- `newsAssetSchema`: `z.enum(['BTC', 'ETH', 'SOL'])`.
- `newsSourceTypeSchema`: `z.enum(['rss', 'json_api', 'website', 'html'])`.
- `newsSentimentLabelSchema`: `z.enum(['positive', 'neutral', 'negative'])`.
- `newsEventTypeSchema`: `z.enum(['etf_fund_flow', 'market_trend', 'protocol_upgrade', 'regulation', 'partnership', 'security_incident', 'macro', 'other'])`.
- `newsRefreshIntervalMinutesSchema`: `z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])`.
- `newsSourceHealthSchema`: `z.enum(['ok', 'degraded', 'down'])`.
- `rawNewsItemSchema`, `newsSentimentResultSchema`, `newsArticleSchema`, `newsFeedQuerySchema`, `newsFeedResponseSchema`, `newsSentimentSummary24hSchema`, `newsSourceItemSchema`, `newsSourcesResponseSchema`, `toggleNewsSourceInputSchema`, `newsCrawlConfigSchema`, `updateNewsCrawlConfigInputSchema`, `startCrawlResponseSchema`, `newsCollectJobPayloadSchema`, and `newsAnalyzeJobPayloadSchema` with strict `http`/`https` URL validation (`z.url({ protocol: /^https?$/ })`), ISO datetime strings (`z.iso.datetime()`), and bounded numeric ranges (`score` in `-1..1`, `confidence` in `0..1`, `limit` in `1..100`).

- [ ] **Step 5: Implement `packages/shared/src/types/news-ports.ts`**

Export the two queue name constants and three port interfaces:

- `NEWS_COLLECT_QUEUE_NAME = 'news.collect'` and `NEWS_ANALYZE_QUEUE_NAME = 'news.analyze'`.
- `NewsProvider`: `readonly sourceKey: string`, `readonly sourceType: NewsSourceType`, and `fetchLatest(input: { signal?: AbortSignal }): Promise<RawNewsItem[]>`.
- `SentimentAnalyzer`: `readonly model: string`, `readonly promptVersion: string`, and `analyze(input: { newsId: string; title: string; summary: string; content: string; asset: NewsAsset; signal?: AbortSignal }): Promise<NewsSentimentResult>`.
- `NewsQueue`: `start(): Promise<void>`, `enqueueCollect(payload: NewsCollectJobPayload): Promise<{ jobId: string }>`, `enqueueAnalyze(payload: NewsAnalyzeJobPayload): Promise<{ jobId: string }>`, `scheduleRecurringCollect(input: { sourceKey: string; intervalMinutes: NewsRefreshIntervalMinutes }): Promise<void>`, `removeRecurringCollect(sourceKey: string): Promise<void>`, and `stop(): Promise<void>`.

- [ ] **Step 6: Update `packages/shared/src/schemas/env.schema.ts` and `packages/shared/src/index.ts`**

In `packages/shared/src/schemas/env.schema.ts`:

- Add `REDIS_URL: z.url({ protocol: /^rediss?$/ }).default('redis://localhost:6379')` to both `apiEnvSchema` and `workerEnvSchema`.
- Add `RIVER_API_KEY: optionalString`, `RIVER_BASE_URL: z.url({ protocol: /^https?$/ }).default('https://api.river.ai/v1')`, `RIVER_MODEL: z.string().trim().min(1).default('deepseek-ai/DeepSeek-V4.1-Flash-1017')`, `NEWS_SENTIMENT_PROMPT_VERSION: z.string().trim().min(1).default('v1')`, `NEWS_CRAWL_CONCURRENCY: z.coerce.number().int().min(1).default(2)`, and `NEWS_SENTIMENT_CONCURRENCY: z.coerce.number().int().min(1).default(2)` to `workerEnvSchema`.

In `packages/shared/src/index.ts`, re-export all runtime values and types from `./schemas/news.schema` and `./types/news-ports`.

- [ ] **Step 7: Run tests, typecheck, lint, exports check, Prettier, and Graphify update**

Run: `pnpm --filter @crypto-force/shared test test/news.schema.test.ts`
Expected: PASS. Exit code 0 with all test cases passing.

Run: `pnpm --filter @crypto-force/shared typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/api typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/worker typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint packages/shared/src/schemas/news.schema.ts packages/shared/src/types/news-ports.ts packages/shared/src/schemas/env.schema.ts packages/shared/src/index.ts packages/shared/test/news.schema.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm check:exports`
Expected: PASS. Exit code 0.

Run: `pnpm exec prettier --check packages/shared/src/schemas/news.schema.ts packages/shared/src/types/news-ports.ts packages/shared/src/schemas/env.schema.ts packages/shared/src/index.ts packages/shared/test/news.schema.test.ts`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [ ] **Step 8: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol in `../README.md`. Create `../reports/task-02-shared-news-contracts-and-ports.md` and add its row to `../reports/README.md`.
