# Task 14: NewsProvider Extensibility Proof, Cache Metrics, and CV Evidence

Read this file to learn the steps of Task 14, which proves zero-core-edit `NewsProvider` extensibility, measures cache hit rates, and updates `cv-goal.md` with reproducible evidence.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/conventions/testware.md`
- `docs/conventions/docs.md`
- `LESSONS.md` (the rule `LL-007`)
- `packages/shared/src/types/news-ports.ts` (the interface `NewsProvider`)
- `apps/worker/src/news/json-api-news-provider.ts` (the adapter pattern)
- `apps/worker/src/news/news-normalizer.ts` (the normalization helpers)
- `apps/worker/src/jobs/news-collect.handler.ts` (the function `createNewsCollectHandler`)
- `apps/worker/src/jobs/news-analyze.handler.ts` (the function `createNewsAnalyzeHandler`)
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json` (the extensibility evidence JSON schema)
- `docs/testing/evidence/news/fault-isolation-v1.json` (the fault-isolation evidence from Task 13)
- `docs/build/feat/news/cv-goal.md` (the CV metrics table)

**Files:**

- Create: `apps/worker/src/news/reddit-json-news-provider.ts`
- Create: `apps/worker/test/news-provider-extensibility.test.ts`
- Create: `apps/worker/test/news-cv-metrics.test.ts`
- Create: `docs/testing/evidence/news/extensibility-provider-v1.json`
- Create: `docs/testing/evidence/news/cache-hit-and-backtest-v1.json`
- Change: `docs/build/feat/news/cv-goal.md` (update status column and add Measured Evidence section)

**Interfaces:**

- Uses:
  - `NewsProvider`, `RawNewsItem`, `rawNewsItemSchema` from `@crypto-force/shared`
  - `canonicalizeNewsUrl`, `computeNewsContentHash`, `detectNewsAsset` from `apps/worker/src/news/news-normalizer.ts`
  - `createWorkerNewsRepository`, `createNewsCollectHandler`, `createNewsAnalyzeHandler`, `createRiverSentimentAnalyzer` in `apps/worker`
- Produces:
  - `createRedditJsonNewsProvider(options: { sourceKey: string; feedUrl: string; timeoutMs?: number }): NewsProvider` in `apps/worker/src/news/reddit-json-news-provider.ts`
  - `docs/testing/evidence/news/extensibility-provider-v1.json`
  - `docs/testing/evidence/news/cache-hit-and-backtest-v1.json`

**STOP when:**

- Implementing `createRedditJsonNewsProvider` requires editing `packages/shared`, `worker-news.repository.ts`, `news-collect.handler.ts`, `news-analyze.handler.ts`, `river-sentiment-analyzer.ts`, `apps/api`, or `apps/web`.
- `docs/testing/evidence/news/fault-isolation-v1.json` does not exist yet.
- Any metric written into `docs/build/feat/news/cv-goal.md` lacks a matching JSON evidence file.

**Forbidden:**

- Edit any core pipeline, storage, analyzer, API, or Web file to support `createRedditJsonNewsProvider`.
- Estimate, round up, or omit test-stub caveats when recording metrics in `docs/build/feat/news/cv-goal.md` (`LL-007`).

## Steps

- [ ] **Step 1: Write the failing `NewsProvider` extensibility test**

Create `apps/worker/test/news-provider-extensibility.test.ts` with top-of-file testware header comments, using an isolated PostgreSQL test database (`_worker_news_ext_test`) and local HTTP stubs.

Test cases:

1. `createRedditJsonNewsProvider parses Reddit listing JSON into valid RawNewsItem rows`: serve a local HTTP JSON response `{ data: { children: [{ data: { id, title, selftext, url, permalink, created_utc } }] } }` containing one `BTC` post, one `ETH` post, and one off-topic post. Expect `2` normalized `RawNewsItem` rows passing `rawNewsItemSchema`, canonical URLs without tracking query parameters, and `sourceType === 'json_api'`.
2. `new NewsProvider runs through unmodified Collect, Store, and Analyze pipeline`: insert the `reddit-crypto-json` row in `news_sources` and inject `createRedditJsonNewsProvider` into the unchanged `createNewsCollectHandler`. Run `createNewsAnalyzeHandler` against a local River AI stub. Expect `2` rows in `news_articles` and `2` rows in `news_sentiments` with `0` edits to core pipeline files.

- [ ] **Step 2: Run the extensibility test and check that it fails**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-provider-extensibility.test.ts`

Expected: FAIL because `apps/worker/src/news/reddit-json-news-provider.ts` does not exist yet.

- [ ] **Step 3: Implement `createRedditJsonNewsProvider`**

Create `apps/worker/src/news/reddit-json-news-provider.ts` exporting `createRedditJsonNewsProvider({ sourceKey, feedUrl, timeoutMs })`:

1. Fetch `options.feedUrl` with abort propagation and `timeoutMs ?? 10_000`. Reject non-2xx responses with `'The news source returned an HTTP error.'`.
2. Parse the JSON payload with Zod (`data.children[].data` having `id`, `title`, optional `selftext`, `url` or `permalink`, and numeric `created_utc`).
3. Use `detectNewsAsset(title, summary, content)` to drop unrelated posts, `canonicalizeNewsUrl` for `canonicalUrl`, `computeNewsContentHash(title, content)` for `rawPayloadHash`, and `new Date(created_utc * 1000).toISOString()` for `publishedAt`.
4. Parse each returned item with `rawNewsItemSchema.parse(...)`.

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-provider-extensibility.test.ts`

Expected: PASS. Both tests pass.

- [ ] **Step 4: Write and run the reproducible CV metrics measurement test**

Create `apps/worker/test/news-cv-metrics.test.ts` using an isolated PostgreSQL test database (`_worker_news_metrics_test`) and local HTTP stubs for RSS and River AI.

Test case:

1. `measures URL dedup skip rate, sentiment cache hit rate, and prompt-version traceability`:
   - Pass 1: collect `10` distinct seeded `BTC`/`ETH`/`SOL` articles and analyze all `10` with `model = 'test-model'`, `promptVersion = 'v1'`. Expect `insertedCount = 10`, `duplicateCount = 0`, `riverCalls = 10`, `cacheHits = 0`.
   - Pass 2 (re-ingest same feed): collect the same `10` articles again (including tracking-parameter URL variants). Expect `insertedCount = 0`, `duplicateCount = 10` (`100%` dedup skip rate).
   - Pass 3 (re-analyze same `(newsId, model, promptVersion)`): dispatch `createNewsAnalyzeHandler` for all `10` stored article IDs with `promptVersion = 'v1'`. Expect `10` `cache_hit` results and `0` additional River AI HTTP calls (`10/10 = 100%` cache hit rate).
   - Pass 4 (bump `promptVersion` to `'v2'`): dispatch `createNewsAnalyzeHandler` for all `10` article IDs with `promptVersion = 'v2'`. Expect `10` new River AI calls, `20` total rows in `news_sentiments` (`10` for `v1` and `10` for `v2`), preserving full version history.

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-cv-metrics.test.ts`

Expected: PASS.

- [ ] **Step 5: Write reproducible JSON evidence files**

1. Create `docs/testing/evidence/news/extensibility-provider-v1.json` with:
   - `recordedUtc`, `adapterFile: "apps/worker/src/news/reddit-json-news-provider.ts"`, `changedProductionFiles: ["apps/worker/src/news/reddit-json-news-provider.ts"]`
   - `coreLayersEdited: { "shared": 0, "workerRepository": 0, "collectHandler": 0, "analyzeHandler": 0, "sentimentAnalyzer": 0, "api": 0, "web": 0 }`
   - `command` and exact passed test count
2. Create `docs/testing/evidence/news/cache-hit-and-backtest-v1.json` with:
   - `recordedUtc`, `datasetSize: 10`, `pass1RiverCalls: 10`, `pass2DuplicateCount: 10`, `pass2DedupSkipRatePercent: 100`, `pass3CacheHits: 10`, `pass3RiverCalls: 0`, `pass3CacheHitRatePercent: 100`, `pass4PromptVersionV2RiverCalls: 10`, `totalStoredSentimentRows: 20`
   - `backtestVerification`: reference to `apps/worker/test/news-sentiment-backtest.test.ts` determinism and zero look-ahead bias pass result
   - `environmentNote`: `"Measured against PostgreSQL and deterministic local HTTP stubs; live River AI API cost is not measured here."`

- [ ] **Step 6: Update `docs/build/feat/news/cv-goal.md` with measured evidence**

Edit `docs/build/feat/news/cv-goal.md` in Vietnamese per `docs/conventions/docs.md` and `LL-007`:

1. Update the `Trạng thái` column in `Đóng góp cho kiến thức kỹ thuật` from `Proposed` to `Verified`.
2. Update the intro sentence under `Các chỉ số dự kiến và giá trị cho CV` so no stale sentence claims that no measured result exists (`LL-007`).
3. Add a `Kết quả đo thực tế (Measured Evidence)` table linking directly to:
   - `docs/testing/evidence/news/cache-hit-and-backtest-v1.json`
   - `docs/testing/evidence/news/extensibility-provider-v1.json`
   - `docs/testing/evidence/news/fault-isolation-v1.json`
4. State the exact measurement conditions (local PostgreSQL + local HTTP stubs, not live external feeds or live River AI traffic).

- [ ] **Step 7: Run scoped verification and Phase 4 independent review**

Run:

1. `pnpm exec eslint apps/worker/src/news/reddit-json-news-provider.ts apps/worker/test/news-provider-extensibility.test.ts apps/worker/test/news-cv-metrics.test.ts`
2. `pnpm --filter @crypto-force/worker typecheck`
3. `pnpm check:exports` (check that `createRedditJsonNewsProvider` introduces zero new unused-export regressions)
4. `pnpm exec prettier --check apps/worker/src/news/reddit-json-news-provider.ts apps/worker/test/news-provider-extensibility.test.ts apps/worker/test/news-cv-metrics.test.ts docs/testing/evidence/news/extensibility-provider-v1.json docs/testing/evidence/news/cache-hit-and-backtest-v1.json docs/build/feat/news/cv-goal.md`
5. `pnpm check:docs` (check for 0 errors in `docs/build/feat/news/` and `docs/testing/evidence/news/`)
6. `graphify update .`

Expected: Zero new errors. Then mark the Phase 4 roadmap row in `docs/build/feat/news/implementation/README.md` as `In review` so the orchestrator can run the final `review-change` gate.

- [ ] **Step 8: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol. Write `docs/build/feat/news/implementation/reports/task-14-news-provider-extensibility-and-cv-evidence.md`.
