# Task 1: News Use Cases, Architecture, and ADRs

Read this file to learn the steps of Task 1. This task writes the News use case spec, completes the News architecture doc, and adds three ADRs.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/build/feat/news/implementation/README.md` (the sections `Decisions` and `Phase Roadmap`)
- `docs/build/feat/news/cv-goal.md`
- `docs/design/prototype/screens/News.dc.html`
- `docs/UCs/sources/project-brief.md` (sections 14 and 15)
- `docs/conventions/docs.md`
- `docs/conventions/use-cases.md`
- `docs/conventions/architecture.md`
- `docs/UCs/README.md`
- `docs/architecture/README.md`
- `docs/architecture/30-decisions.md` (the section `ADR-030` to match the format)
- `.agents/skills/write-use-case/SKILL.md`
- `.agents/skills/write-architecture-doc/SKILL.md`

**Files:**

- Create: `docs/UCs/news.md`
- Change: `docs/UCs/README.md` (add `news.md` to the table `Danh sách file`)
- Change: `docs/architecture/16-news-sentiment.md` (replace the stub with the full News and Sentiment architecture)
- Change: `docs/architecture/30-decisions.md` (append `ADR-031`, `ADR-032`, and `ADR-033`)
- Change: `docs/architecture/README.md` (update the status summary and add News rows to `Driver và file đáp ứng`)

**Interfaces:**

- Uses: Prototype screen `docs/design/prototype/screens/News.dc.html`, Project Brief sections 14 and 15, and approved decisions in `docs/build/feat/news/implementation/README.md`
- Produces: Use case prefix `NW` in `docs/UCs/news.md`, architecture design in `docs/architecture/16-news-sentiment.md`, and `ADR-031`, `ADR-032`, and `ADR-033` in `docs/architecture/30-decisions.md`

**STOP when:**

- `docs/design/prototype/screens/News.dc.html` contradicts an approved decision in `docs/build/feat/news/implementation/README.md` on a functional rule that this task does not settle.
- `pnpm check:docs` reports any error in a file that this task creates or changes.

**Forbidden:**

- Write implementation code or SQL migrations in this task.
- Copy prototype doc text from `docs/design/prototype/docs/requirements/news.md` without verifying it against `News.dc.html`.
- Describe internal mechanisms inside `docs/UCs/news.md`. Keep `docs/UCs/news.md` black-box.

- [x] **Step 1: Write `docs/UCs/news.md` in Vietnamese**

Follow `docs/conventions/use-cases.md` and `docs/conventions/docs.md`. Use the declared prefix `NW` and map every group to its source section. Cover these observable user flows from `News.dc.html` and Project Brief sections 14 and 15:

- Crawl settings: source type selector (`Website`, `RSS`, `HTML`, mapped to backend types `rss`, `json_api`, `website`, `html`), asset filter (`BTC, ETH, SOL`, `BTC`, `ETH`, `SOL`), refresh interval (`1`, `2`, `3`, `4`, `5` minutes), `Configure sources`, and `Start crawl` / `Stop crawl` with pending lock.
- Incoming news feed: sentiment filter chips (`All`, `Positive`, `Neutral`, `Negative` with counts) and article rows (`Time`, `Asset`, `Headline` + `Summary`, `Sentiment` + `Event type`, `Source`). Cover empty states when all sources are off or no item matches. Include the hidden-article notice linking to `Configure sources`.
- Sentiment 24h summary rail: stacked distribution bar (`Positive`, `Neutral`, `Negative` percentages), 24h delta vs previous 24h, top event types share table, `Average confidence`, `Articles analysed (24h)`, and `Source coverage`.
- Article detail drawer and Sources drawer: close on Escape and return focus. Show `Published`, `Source`, `Event type`, `Sentiment score` (`-1` to `+1`), `Extracted summary`, and the Strategy Engine handoff button. Toggle each source on or off with an all-off warning and a degraded-source notice.
- Strategy integration and out-of-scope note: `Use in strategies` links to Strategy Engine. `NewsSentimentStrategy` reads only articles with `publishedAt <= candle.time`. `Self-healing` template automation stays out of scope.
- Exception flows and non-functional rules: cover source timeout, HTTP 5xx, River AI timeout, invalid LLM output, and Redis outage. Isolate failures so Chart, Market Data, and Backtest stay unaffected.

- [x] **Step 2: Link `docs/UCs/news.md` in `docs/UCs/README.md`**

Add a row for `[news.md](news.md)` in the table `Danh sách file` of `docs/UCs/README.md`. Keep the existing rows unchanged.

- [x] **Step 3: Write `docs/architecture/16-news-sentiment.md` in Vietnamese**

Follow `docs/conventions/architecture.md` and `docs/conventions/docs.md`. Answer the `NW` use cases and quality attributes with these required sections:

- System boundaries and C4 container/component view (Mermaid flowchart) showing `apps/web`, `apps/api`, `apps/worker`, PostgreSQL, Redis (`BullMQ`), external news sources, and River AI.
- Three port and adapter boundaries: `NewsProvider` (`RssNewsProvider`, `JsonApiNewsProvider`), `SentimentAnalyzer` (`RiverSentimentAnalyzer`), and `NewsQueue` (`BullMqNewsQueue`). State that concrete adapters register only in the composition root.
- Decoupled 3-stage pipeline (`Collect -> Store -> Analyze`) across `news.collect` and `news.analyze` queues with `NewsCollected` and `SentimentAnalyzed` events. State that `NewsProvider` and crawl handlers never call `SentimentAnalyzer`.
- Deduplication and sentiment cache contract: canonical URL and content hash unique keys in `news_articles`. Use `(newsId, model, promptVersion)` unique key in `news_sentiments` to skip repeat River AI calls.
- Prompt-injection defense and validation: delimiter wrapping, Zod schema validation, and single repair retry following `river-strategy-extractor.ts`.
- Fault isolation and retry policy: bounded exponential backoff on provider and LLM failures. Keep Redis failures isolated from `pg-boss`, Chart, Market Data, and Backtest.
- Engine boundary for `NewsSentimentStrategy`: zero I/O inside `packages/engine`. Enforce strict `publishedAt <= candle.time` filtering.

- [x] **Step 4: Append `ADR-031`, `ADR-032`, and `ADR-033` to `docs/architecture/30-decisions.md`**

Match the exact heading and section structure of `ADR-030` in `docs/architecture/30-decisions.md`:

- `ADR-031`: Use `BullMQ` and Redis behind `NewsQueue` for News crawl and sentiment queues, isolated from `pg-boss` (Backtest and Search). Record trade-offs and revisit criteria.
- `ADR-032`: Use River AI (`POST /v1/chat/completions`) behind `SentimentAnalyzer` with `(newsId, model, promptVersion)` PostgreSQL caching and strict Zod validation. Record trade-offs and revisit criteria.
- `ADR-033`: Use keyless MVP `NewsProvider` adapters (`RssNewsProvider` for CoinDesk, Cointelegraph, and Decrypt, and `JsonApiNewsProvider` for `https://cryptocurrency.cv/api/news`). Enforce decoupled `Collect -> Store -> Analyze` stages and local HTTP stubs in automated tests.

- [x] **Step 5: Update `docs/architecture/README.md`**

Replace the stub sentence for `16-news-sentiment.md` with a summary of the News architecture and `ADR-031` to `ADR-033`. Add News rows to the table `Driver và file đáp ứng` linking `../UCs/news.md`, `16-news-sentiment.md`, and `30-decisions.md`.

- [x] **Step 6: Verify formatting and documentation rules**

Run: `pnpm exec prettier --check docs/UCs/news.md docs/UCs/README.md docs/architecture/16-news-sentiment.md docs/architecture/30-decisions.md docs/architecture/README.md`
Expected: PASS. Exit code 0.

Run: `pnpm check:docs`
Expected: PASS for all files changed by this task. Zero errors reference `docs/UCs/news.md`, `docs/UCs/README.md`, `docs/architecture/16-news-sentiment.md`, `docs/architecture/30-decisions.md`, or `docs/architecture/README.md`. Pre-existing errors outside these files stay unchanged.

- [x] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol in `../README.md`. Create `../reports/task-01-news-use-cases-and-architecture.md` and add its row to `../reports/README.md`.
