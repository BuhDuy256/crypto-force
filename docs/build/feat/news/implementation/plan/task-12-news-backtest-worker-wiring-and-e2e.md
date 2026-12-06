# Task 12: News Sentiment Backtest Worker Wiring and Full-Stack E2E

Read this file to learn Task 12. It wires `newsItems` into the Backtest worker and tests the News to Strategy Engine to Backtest flow.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/tdd/SKILL.md`
- `docs/conventions/testware.md`
- `apps/worker/src/repositories/worker-news.repository.ts` (the function `createWorkerNewsRepository`)
- `apps/worker/src/jobs/backtest.handler.ts` (the function `createBacktestJobHandler`)
- `apps/worker/src/services/backtest-thread-runner.ts` (the types `StartBacktestThreadParams` and `BacktestWorkerData`)
- `apps/worker/src/services/backtest-worker-thread.ts` (the function `executeBacktest`)
- `apps/worker/src/index.ts` (the `handlerForJob` factory and `newsRepository` setup)
- `apps/worker/test/macd-extensibility.test.ts` (the worker integration test pattern)
- `apps/web/e2e/news-visual-parity.spec.ts` (the News database seed helper)
- `apps/web/e2e/strategy-backtest-e2e.spec.ts` (the candle stub helpers and Backtest E2E flow)

**Files:**

- Change: `apps/worker/src/repositories/worker-news.repository.ts` (add `listSentimentForBacktest`)
- Change: `apps/worker/src/services/backtest-thread-runner.ts` (pass `newsItems` in `StartBacktestThreadParams` and `BacktestWorkerData`)
- Change: `apps/worker/src/services/backtest-worker-thread.ts` (forward `newsItems` to `runBacktest`)
- Change: `apps/worker/src/jobs/backtest.handler.ts` (load `newsItems` only when a strategy uses `news_sentiment`)
- Change: `apps/worker/src/index.ts` (pass `newsRepository` into `createBacktestJobHandler`)
- Create: `apps/worker/test/news-sentiment-backtest.test.ts`
- Create: `apps/web/e2e/news-strategy-backtest.spec.ts`

**Interfaces:**

- Uses:
  - `EngineNewsSentimentItem`, `ExecutableStrategyDefinition`, `NewsAsset` from `@crypto-force/shared`
  - `runBacktest({ candles, strategy, config, newsItems }, options)` from `@crypto-force/engine`
  - `createWorkerNewsRepository(pool)` from `apps/worker/src/repositories/worker-news.repository.ts`
  - `createBacktestJobHandler`, `startBacktestThread`, `createWorkerProgressBus` in `apps/worker`
  - `signInNewUser` from `apps/web/e2e/support.ts` and `query` from `apps/web/e2e/environment.ts`
- Produces:
  - `listSentimentForBacktest(input: { asset: NewsAsset; fromMs: number; toMs: number }): Promise<EngineNewsSentimentItem[]>` on `WorkerNewsRepository`
  - Optional `newsItems?: readonly EngineNewsSentimentItem[]` on `StartBacktestThreadParams` and `BacktestWorkerData`
  - Optional `newsSentimentSource?: Pick<WorkerNewsRepository, 'listSentimentForBacktest'>` on `createBacktestJobHandler`

**STOP when:**

- `pnpm infra:up` cannot start PostgreSQL or Redis.
- A running `pnpm dev` process blocks E2E ports `5173`, `3000`, `5174`, or `3001`.
- Any existing Strategy, Backtest, or News test regresses.

**Forbidden:**

- Query `news_articles` or `news_sentiments` during a backtest whose strategy contains no `news_sentiment` block.
- Call live Binance, live news feeds, or live River AI inside automated tests.
- Change `packages/engine` or `packages/shared` contracts in this task.

## Steps

- [x] **Step 1: Write the failing worker integration test**

Create `apps/worker/test/news-sentiment-backtest.test.ts` following the isolated database setup in `apps/worker/test/macd-extensibility.test.ts` (`_worker_news_bt_test`).

Test cases:

1. `single news_sentiment backtest executes through worker thread`: seed `BTC` articles and sentiment rows inside the candle window. Run a `news_sentiment` definition (`lookbackHours: 24, buyThreshold: 0.2, sellThreshold: -0.2, minConfidence: 0.5, minArticles: 1, allowShort: true`). Expect `status = 'completed'`, `progress_percent = 100`, `total_trades > 0`, and a matching `backtest_trades` row count.
2. `composite rsi plus news_sentiment backtest is deterministic`: run the same seeded composite definition two times in two separate runs. Expect identical `total_trades`, `net_profit_usd`, and ordered trade entry timestamps.
3. `future news never alters earlier trades (zero look-ahead bias)`: run once with baseline articles. Insert a strong negative `BTC` article with `published_at` strictly after the first entry candle `openTime` and run again. Expect the trade entries before that timestamp to stay identical.
4. `non-news strategy skips sentiment queries`: run an `rsi` strategy with a spy `newsSentimentSource`. Expect `listSentimentForBacktest` to receive `0` calls.

- [x] **Step 2: Run the worker test and check that it fails**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-sentiment-backtest.test.ts`

Expected: FAIL because `listSentimentForBacktest` and `newsSentimentSource` do not exist yet.

- [x] **Step 3: Wire `newsItems` into repository, thread runner, worker thread, handler, and worker entry**

1. In `apps/worker/src/repositories/worker-news.repository.ts`, add `listSentimentForBacktest({ asset, fromMs, toMs })`. Join `news_articles` with the latest `news_sentiments` row per article (`DISTINCT ON (a.id)` ordered by `s.analyzed_at DESC, s.id DESC`). Filter by `a.asset = $1` and `a.published_at >= to_timestamp($2 / 1000.0)` and `a.published_at <= to_timestamp($3 / 1000.0)`. Order the final result by `published_at ASC, id ASC`. Return `{ publishedAtMs, score, confidence }[]`.
2. In `apps/worker/src/services/backtest-thread-runner.ts`, add optional `newsItems?: readonly EngineNewsSentimentItem[]` to `StartBacktestThreadParams` and `BacktestWorkerData`. Forward `newsItems` in both `startBacktestThread` and `createBacktestThreadPool`.
3. In `apps/worker/src/services/backtest-worker-thread.ts`, pass `newsItems: data.newsItems` to `runBacktest({ candles, strategy: definition, config, ...(data.newsItems ? { newsItems: data.newsItems } : {}) }, ...)`.
4. In `apps/worker/src/jobs/backtest.handler.ts`, add optional `newsSentimentSource`. Derive the news asset from `run.pair` (`BTCUSDT -> BTC`, `ETHUSDT -> ETH`, `SOLUSDT -> SOL`). When any block in `blocks` has `kind === 'news_sentiment'` and `newsSentimentSource` exists, compute `maxLookbackHours = Math.max(...newsBlocks.map((block) => block.lookbackHours))`, query `listSentimentForBacktest` for `[firstCandleOpenTime - maxLookbackHours * 3_600_000, lastCandleOpenTime]`, and pass `newsItems` into `threadRunner`.
5. In `apps/worker/src/index.ts`, move `newsRepository` creation above `handlerForJob` and pass `newsSentimentSource: newsRepository` into `createBacktestJobHandler`.

- [x] **Step 4: Run worker tests and check that they pass**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/news-sentiment-backtest.test.ts`

Expected: PASS. All 4 tests pass.

Run: `pnpm --filter @crypto-force/worker exec vitest run test/backtest-worker.test.ts`

Expected: PASS. Existing Backtest worker tests pass with 0 regressions.

- [x] **Step 5: Write and run the full-stack News to Strategy Engine to Backtest E2E spec**

Create `apps/web/e2e/news-strategy-backtest.spec.ts` with top-of-file testware header comments (`docs/conventions/testware.md`).

Test cases (serial, `--workers=1`, real API + Worker + PostgreSQL `_e2e` + local candle stub on `127.0.0.1:3100`):

1. `News feed filters, drawers, and source toggle work against live API`: seed `BTC`, `ETH`, and `SOL` articles with sentiments into `_e2e` via `query`. Sign in with `signInNewUser` and open `/news`. Filter by `BTC`, open `ArticleDetailDrawer`, check the sentiment badge and `Read original article` link, and press `Escape`. Open `NewsSourcesDrawer`, toggle one source off and back on, and reload to check persistence.
2. `News strategy handoff prefills Strategy Engine draft`: on `/news`, click `Add as a condition` in `Use in strategies` and check navigation to `/strategies`. Check that Strategy Engine consumes `cf.condition` and applies the text to the input. Then check that `Start a sentiment strategy (sample)` starts a clean sentiment prompt.
3. `NewsSentimentStrategy runs end-to-end on Backtest with real Worker`: seed `BTC` articles across `2026-01-01` to `2026-01-05` and save a `news_sentiment` strategy via `POST /api/strategies`. Open `/backtest`, select the saved strategy and `BTCUSDT`, and start the run. Wait for `Completed`, then assert non-empty metrics and trades with zero HTTP 5xx responses.

Run `pnpm infra:up`, then run:

`pnpm --filter @crypto-force/web exec playwright test e2e/news-strategy-backtest.spec.ts --workers=1`

Expected: PASS. All 3 E2E tests pass.

- [x] **Step 6: Run scoped static checks and update code graph**

Run:

1. `pnpm exec eslint apps/worker/src/repositories/worker-news.repository.ts apps/worker/src/services/backtest-thread-runner.ts apps/worker/src/services/backtest-worker-thread.ts apps/worker/src/jobs/backtest.handler.ts apps/worker/src/index.ts apps/worker/test/news-sentiment-backtest.test.ts apps/web/e2e/news-strategy-backtest.spec.ts`
2. `pnpm --filter @crypto-force/worker typecheck`
3. `pnpm --filter @crypto-force/web typecheck`
4. `pnpm exec prettier --check apps/worker/src/repositories/worker-news.repository.ts apps/worker/src/services/backtest-thread-runner.ts apps/worker/src/services/backtest-worker-thread.ts apps/worker/src/jobs/backtest.handler.ts apps/worker/src/index.ts apps/worker/test/news-sentiment-backtest.test.ts apps/web/e2e/news-strategy-backtest.spec.ts`
5. `graphify update .`

Expected: Exit code 0 for every command.

- [x] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol. Write `docs/build/feat/news/implementation/reports/task-12-news-backtest-worker-wiring-and-e2e.md`.
