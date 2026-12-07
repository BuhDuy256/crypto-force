# Task 13: News Fault Isolation Suite and Measured Evidence

Read this file to learn Task 13. It tests that News provider, River AI, and Redis failures never disrupt Chart, Market Data WebSocket, or Backtest.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/conventions/testware.md`
- `apps/api/src/providers/news/bullmq-news-queue.ts` (the function `createBullMqNewsQueue`)
- `apps/api/src/services/news.service.ts` (the function `createNewsService`)
- `apps/api/test/news.routes.test.ts` (the Express and Better Auth test harness)
- `apps/api/test/market-data/ws-gateway.test.ts` (the Market Data WebSocket test setup)
- `apps/worker/src/index.ts` (the News worker startup block)
- `apps/worker/test/news-pipeline.test.ts` (the worker process startup test pattern)
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json` (the JSON evidence format)

**Files:**

- Create: `apps/api/test/news-fault-isolation.test.ts`
- Create: `apps/worker/test/news-fault-isolation.test.ts`
- Create: `docs/testing/evidence/news/fault-isolation-v1.json`

**Interfaces:**

- Uses:
  - `createApp` from `apps/api/src/app.ts`
  - `attachMarketDataWs` from `apps/api/src/api/ws/market-data.ws.ts`
  - `createBullMqNewsQueue` from `apps/api/src/providers/news/bullmq-news-queue.ts`
  - `createNewsService` from `apps/api/src/services/news.service.ts`
  - `createNewsRepository` from `apps/api/src/repositories/news.repository.ts`
  - `createNewsCollectHandler` from `apps/worker/src/jobs/news-collect.handler.ts`
  - `createNewsAnalyzeHandler` from `apps/worker/src/jobs/news-analyze.handler.ts`
  - `createWorkerNewsRepository` from `apps/worker/src/repositories/worker-news.repository.ts`
  - `createRssNewsProvider` from `apps/worker/src/news/rss-news-provider.ts`
  - `createRiverSentimentAnalyzer` from `apps/worker/src/news/river-sentiment-analyzer.ts`
- Produces:
  - Reproducible fault-isolation evidence file `docs/testing/evidence/news/fault-isolation-v1.json`

**STOP when:**

- Any Market Data REST, Market Data WebSocket, or Backtest call returns HTTP 5xx or fails while Redis is unreachable.
- Any News provider or River AI error crashes the API or Worker process, or writes fake sentiment rows.
- Fixing a discovered production defect requires changing files outside the `Files` block. Report the defect and stop.

**Forbidden:**

- Change production code in `apps/api/src/` or `apps/worker/src/` during this task.
- Estimate or fabricate any number in `docs/testing/evidence/news/fault-isolation-v1.json`.
- Call live external services (Binance, River AI, or public RSS feeds).

## Steps

- [x] **Step 1: Write the API and WebSocket fault-isolation integration test**

Create `apps/api/test/news-fault-isolation.test.ts` with top-of-file testware header comments.

Setup: bind and close a `node:net` server to reserve an unused local TCP port, so `redis://127.0.0.1:<closedPort>/14` stays unreachable. Mount `createApp` with real `createBullMqNewsQueue` pointed at that closed port, real `createNewsService`, stub `MarketDataProvider`, real `strategyService` and `backtestService` with a stub `BacktestJobQueue`, and `attachMarketDataWs`.

Test cases:

1. `Redis down maps News crawl endpoints to safe 503`: send `POST /api/news/crawl/start` and `POST /api/news/crawl/stop`. Expect HTTP `503` with error code `NEWS_QUEUE_UNAVAILABLE` and no raw host, port, or stack trace in the response body.
2. `Stored News read endpoints stay available during Redis outage`: seed one article and sentiment row, then call `GET /api/news/feed`, `GET /api/news/sentiment-summary`, and `GET /api/news/sources`. Expect HTTP `200` on every call.
3. `Market Data REST, Market Data WebSocket, and Backtest API return zero 5xx during Redis outage`: fire concurrent `POST /api/news/crawl/start` requests against the same server. Simultaneously send `10` requests to `GET /api/market-data/candles`, `10` requests to `GET /api/market-data/summary`, one authenticated Market Data WebSocket `subscribe` receiving a live tick frame, and `5` calls each to `POST /api/backtests` and `GET /api/backtests`. Expect `0` HTTP 5xx responses and `100%` success on Market Data and Backtest calls.

- [x] **Step 2: Run the API fault-isolation test**

Run: `pnpm --filter @crypto-force/api exec vitest run test/news-fault-isolation.test.ts`

Expected: PASS. All 3 tests pass. Record failure-first proof by checking that an unhandled Redis throw returns `500` instead of `503`, then keep the passing test.

- [x] **Step 3: Write the Worker fault-isolation integration test**

Create `apps/worker/test/news-fault-isolation.test.ts` with top-of-file testware header comments, using an isolated PostgreSQL test database (`_worker_news_fault_test`) and local HTTP stubs.

Test cases:

1. `NewsProvider HTTP 500 and timeout faults isolate to source health`: point `createRssNewsProvider` at a local HTTP server that returns HTTP `500` on attempt 1, stalls past `timeoutMs: 150` on attempt 2, and returns valid RSS XML on attempt 3. Run `createNewsCollectHandler` three times. Expect failures 1 and 2 to increment `consecutive_failures`, mark `health_status = 'degraded'`, and leave previously stored articles intact. Expect attempt 3 to reset `health_status = 'ok'` and store the new article.
2. `River AI HTTP 429, HTTP 500, and malformed JSON faults never save fake sentiments`: point `createRiverSentimentAnalyzer` at a local HTTP stub returning HTTP `429`, then HTTP `500`, then invalid JSON, then a valid sentiment JSON payload. Run `createNewsAnalyzeHandler` across each mode. Expect `0` rows in `news_sentiments` after the three failure modes, and `1` valid row with exact `model` and `promptVersion` after recovery.
3. `Backtest pg-boss job completes in real Worker process when Redis is unreachable`: build `@crypto-force/engine` and `@crypto-force/worker`, start `node apps/worker/dist/index.js` with `REDIS_URL=redis://127.0.0.1:<closedPort>/14` and a local candle stub. Enqueue one real `pg-boss` backtest job against the test database. Expect the worker process to stay alive, log the News Redis error without exiting, and complete the Backtest run to `status = 'completed'` with `progress_percent = 100`.

- [x] **Step 4: Run the Worker fault-isolation test**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-fault-isolation.test.ts`

Expected: PASS. All 3 tests pass.

- [x] **Step 5: Record measured fault-isolation evidence JSON**

Create `docs/testing/evidence/news/fault-isolation-v1.json` containing only the exact numbers observed in Steps 2 and 4:

- `recordedUtc`: ISO-8601 UTC timestamp of the run
- `environment`: `{ "os": "windows", "postgres": "docker-compose", "redisFaultMode": "closed-local-tcp-port", "externalStubs": ["local-rss-http-stub", "local-river-http-stub", "local-candle-http-stub"] }`
- `apiIsolation`: `{ "newsCrawlStartStatus": 503, "newsCrawlErrorCode": "NEWS_QUEUE_UNAVAILABLE", "newsReadRequests": 3, "newsRead5xx": 0, "marketDataRestRequests": 20, "marketDataRest5xx": 0, "marketDataWsFramesDelivered": 1, "backtestRequests": 10, "backtest5xx": 0 }`
- `workerIsolation`: `{ "providerFaultModesTested": ["http_500", "timeout"], "riverFaultModesTested": ["http_429", "http_500", "invalid_json"], "fakeSentimentsWritten": 0, "backtestCompletedUnderRedisOutage": true }`
- `commands`: the exact Vitest commands and pass counts

- [x] **Step 6: Run scoped static checks and update code graph**

Run:

1. `pnpm exec eslint apps/api/test/news-fault-isolation.test.ts apps/worker/test/news-fault-isolation.test.ts`
2. `pnpm --filter @crypto-force/api typecheck`
3. `pnpm --filter @crypto-force/worker typecheck`
4. `pnpm exec prettier --check apps/api/test/news-fault-isolation.test.ts apps/worker/test/news-fault-isolation.test.ts docs/testing/evidence/news/fault-isolation-v1.json`
5. `graphify update .`

Expected: Exit code 0 for every command.

- [x] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol. Write `docs/build/feat/news/implementation/reports/task-13-news-fault-isolation-suite.md`.
