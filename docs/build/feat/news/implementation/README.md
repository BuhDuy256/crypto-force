# News and Sentiment Implementation Plan

Read this file to learn the goal, approved decisions, global constraints, and four-phase roadmap for News and Sentiment.

> **For executors:** Follow the active phase in the [Phase Roadmap](#phase-roadmap). Read Global Constraints, Decisions, and your task file. Write reports in `reports/`. Create `plan/task-NN-<slug>.md` files only for the active phase after earlier phase gates pass.

**Goal:** Deliver multi-source crypto news ingestion, River AI sentiment analysis with prompt-version caching, prototype-parity News UI, and `NewsSentimentStrategy` backtest integration.

**Approach:** Use a four-phase vertical-slice plan (`12–16` cohesive tasks total). Reuse the River AI extractor pattern and isolate News queues on `BullMQ` and Redis. Connect the Web UI directly to the real API, and gate UI quality against `News.dc.html` and `docs/conventions/ui.md`.

**Tech stack:** TypeScript (strict), Node.js `>=22.22` (ESM), `pnpm`, React Router, TanStack Query, Zod, Tailwind CSS, shadcn/ui, Express, PostgreSQL, Drizzle ORM, Redis, `BullMQ`, River AI (`POST /v1/chat/completions`), Vitest, and Playwright.

**Sources:** [CV Goals](../cv-goal.md), [Project Brief](../../../../UCs/sources/project-brief.md), [News Prototype Screen](../../../../design/prototype/screens/News.dc.html), [UI Conventions](../../../../conventions/ui.md), and [Architecture Decisions](../../../../architecture/30-decisions.md).

## Decisions

| Topic | Decision |
| --- | --- |
| Plan location | Store this plan in `docs/build/feat/news/implementation/`. Store task files in `plan/` and execution reports in `reports/` inside this folder. |
| Just-in-time task creation | Generate `plan/task-NN-<slug>.md` files only for the active phase after earlier phase gates pass. Keep `3–4` cohesive vertical-slice tasks per phase. |
| Queue infrastructure | Product owner approved `BullMQ` + Redis for News crawl and sentiment queues. Keep `pg-boss` for Backtest and Search. Isolate Redis failures so Chart, Market Data, and Backtest stay unaffected. |
| AI provider | Use River AI (`POST /v1/chat/completions`) behind a `SentimentAnalyzer` port. Reuse the validation, delimiter, retry, and prompt-version pattern from `apps/api/src/providers/strategy/river-strategy-extractor.ts`. |
| Port and adapter boundaries | Hide external providers and queue libraries behind three ports: `NewsProvider`, `SentimentAnalyzer`, and `NewsQueue`. Register concrete adapters (`RssNewsProvider`, `JsonApiNewsProvider`, `RiverSentimentAnalyzer`, `BullMqNewsQueue`) only in the composition root. Keep services and workers free of provider-specific logic. |
| Decoupled 3-stage pipeline | Enforce `Collect -> Store -> Analyze` across separate jobs (`NewsCollected` and `SentimentAnalyzed`). Never call `SentimentAnalyzer` inside a `NewsProvider` or crawl handler. |
| Sentiment caching and traceability | Store `sentiment`, `score` (`-1` to `+1`), `eventType`, `summary`, `model`, and `promptVersion` in PostgreSQL. Reuse saved results when `(newsId, model, promptVersion)` already exists. |
| MVP news sources | Agent-selected under product-owner delegation: `RssNewsProvider` (CoinDesk, Cointelegraph, Decrypt RSS) and `JsonApiNewsProvider` (`https://cryptocurrency.cv/api/news`). No source requires an API key. All automated tests use local HTTP stubs. Live checks sit behind an opt-in env flag. |
| Prototype source of truth | Read `docs/design/prototype/screens/News.dc.html` directly as the UI source of truth (`LL-008`). Use `docs/design/prototype/docs/requirements/news.md` only for cross-checking and report any mismatch. |
| Direct API wiring | Wire the `/news` UI directly to the real API in Phase 3. Skip an intermediate MSW mock layer. |
| Visual parity gate | Phase 3 must capture side-by-side Playwright screenshots of `News.dc.html` and `/news` at `1440x900`, `1024x768`, and `390x844` across all key states, and pass an independent `review-change` check against `docs/conventions/ui.md`. |
| Engine boundary | Implement `NewsSentimentStrategy` in `packages/engine` with zero I/O. Only read news items with `publishedAt <= candle.time` to prevent look-ahead bias. |
| Out of scope | Keep `Self-healing` template automation out of scope, as marked in the prototype. |
| Evidence integrity | Record only reproducible, measured numbers in `../cv-goal.md`. Never estimate metrics. |

## Global Constraints

- Operating system: Windows. Run commands from the repository root (`C:\Users\Duy\Desktop\crypto-force`).
- Runtime and package manager: Use Node.js `>=22.22` (ESM) and the root `packageManager` pnpm version.
- Dependency boundaries: Put shared Zod contracts in `packages/shared`. Put zero-I/O strategy logic in `packages/engine`. Never import `apps/api` or `apps/worker` source inside `apps/web`.
- Scoped verification: Run ESLint, workspace typecheck, targeted Vitest or Playwright tests, `pnpm exec prettier --check <changed-files>`, and `pnpm check:docs` for changed docs. Do not run `pnpm check` unless a person asks for it.
- Rule enforcement: Never add `eslint-disable`, `@ts-expect-error`, or warning comments (`todo`, `fixme`, `hack`, `xxx`).
- Language rules: Write plan files and task reports in English using short active sentences and ASD-STE100 rules. Write repository docs under `docs/UCs/` and `docs/architecture/` in Vietnamese per `docs/conventions/docs.md`.
- Graph navigation: Before each code exploration question, run `graphify query`. Run `graphify affected` before changing a shared symbol and `graphify update .` after code changes.
- UI standards: Every UI task in `apps/web` must follow `docs/conventions/ui.md` and `News.dc.html`.
- Database and E2E tests: Run API and Worker integration tests with `pnpm db:up` and Redis running. Run one test file at a time. Run one Playwright spec file at a time with `--workers=1`.
- Verification evidence: Each new test must fail once on absent behavior or a defect. Run `review-change` before closing a phase.

### Task protocol

Each task obeys this protocol. A task file adds only its special conditions and actions.

**STOP when:**

- The output of a command does not match `Expected`.
- A file differs from the task description.
- The task needs a design decision that the plan does not contain.
- The same step fails two times.

**Forbidden:**

- Change a file outside the `Files` block of the task.
- Delete, skip, or weaken a test or check.
- Add `eslint-disable` or `@ts-expect-error`.
- Commit or push without user authorization.

**Step `Write the report file and stop`:**

1. Mark completed steps as `- [x]` in the task file and update the task status in `README.md`.
2. Write `reports/task-NN-<slug>.md` with a one-sentence purpose line, changed files, commands with exit codes, failure-first test evidence, any STOP or retry, and unverified scope.
3. Run scoped checks and stop.

## Phase Roadmap

| Phase | Scope | Target tasks | Exit Gate | Status |
| --- | --- | --- | --- | --- |
| **Phase 1: Specs, Architecture, Contracts & Infra** | Write `docs/UCs/news.md` from `News.dc.html` and Project Brief. Add News architecture doc and ADRs (`BullMQ` + Redis, River AI sentiment v1, MVP sources). Add Zod contracts in `packages/shared`, Drizzle migration for news/sources/sentiments, and Redis service in Docker Compose. | `2–3` | `pnpm check:docs` adds 0 new errors. `packages/shared` typecheck and schema tests pass. DB migration and Redis container start cleanly. | Done |
| **Phase 2: Ingestion, River AI Sentiment & REST API** | Build `NewsProvider`, `SentimentAnalyzer`, and `NewsQueue` ports with `RssNewsProvider`, `JsonApiNewsProvider`, `RiverSentimentAnalyzer`, and `BullMqNewsQueue` adapters. Enforce `Collect -> Store -> Analyze` separation, URL/content dedup, `(newsId, model, promptVersion)` cache reuse, and Express REST endpoints. | `4–5` | Worker and API integration tests pass against local HTTP stubs. Cache hit skips repeat River AI calls. Crawl never invokes `SentimentAnalyzer` directly. Provider and LLM errors retry without crashing worker or API. | Done |
| **Phase 3: Prototype-Parity UI & `NewsSentimentStrategy`** | Port `News.dc.html` to `apps/web` wired to the real API (Crawl settings, feed, Sticky Sentiment 24h rail, Use in strategies, Sources panel, and drawers). Implement `NewsSentimentStrategy` in `packages/engine` with zero look-ahead bias and Strategy Engine handoff. | `3–4` | Visual Parity Gate passes against `News.dc.html` at `1440x900`, `1024x768`, and `390x844`. `review-change` passes against `docs/conventions/ui.md`. Engine golden and property tests pass. | Done |
| **Phase 4: E2E, Fault Isolation & CV Evidence** | Wire `newsItems` into the Backtest worker and run Playwright E2E (News → Strategy Engine → Backtest). Run fault-isolation tests (News provider, River AI, and Redis failures during live Chart and Backtest). Prove adapter extensibility by adding one new `NewsProvider` adapter with zero core edits, measure cache hit rate, and record measured numbers in `../cv-goal.md`. | `2–3` | All E2E, extensibility, and fault-isolation gates pass. Reproducible JSON/report evidence exists for every metric added to `../cv-goal.md`. | In review |

## Review Focus

- **Look-ahead bias in `NewsSentimentStrategy`:** Changing any news item with `publishedAt > candle.time` must never change the signal at `candle.time`. Owned by [Task 8](plan/task-08-news-sentiment-strategy-engine.md).
- **Sentiment cache reuse and cost control:** Reprocessing the same `(newsId, model, promptVersion)` must reuse the stored sentiment row with zero repeat River AI requests. Owned by [Task 5](plan/task-05-bullmq-news-queue-and-worker-pipeline.md).
- **Fault isolation across services:** Failures in `NewsProvider`, River AI, or Redis must not return HTTP 5xx on Chart, Market Data WebSocket, or Backtest endpoints. Owned by [Task 13](plan/task-13-news-fault-isolation-suite.md).
- **Prototype visual parity and UI standards:** Every card, drawer, table, control height (`h-9`), and dark-mode contrast state on `/news` must match `News.dc.html` and `docs/conventions/ui.md`. Owned by [Task 11](plan/task-11-news-visual-parity-gate-and-polish.md).
- **Provider extensibility:** Adding a new `NewsProvider` adapter must require zero edits to storage, `RiverSentimentAnalyzer`, REST API, or Web UI. Owned by [Task 14](plan/task-14-news-provider-extensibility-and-cv-evidence.md).

## Tasks

### Phase 1: Specs, Architecture, Contracts & Infra

| Task | Status | File | Report |
| --- | --- | --- | --- |
| 1 | Done | [News Use Cases, Architecture, and ADRs](plan/task-01-news-use-cases-and-architecture.md) | [Report](reports/task-01-news-use-cases-and-architecture.md) |
| 2 | Done | [Shared News Contracts, Ports, and Env Schema](plan/task-02-shared-news-contracts-and-ports.md) | [Task 2 Report](reports/task-02-shared-news-contracts-and-ports.md) |
| 3 | Done | [News Database Schema, Migration, and Redis Infra](plan/task-03-news-database-schema-and-redis-infra.md) | [Report](reports/task-03-news-database-schema-and-redis-infra.md) |

### Phase 2: Ingestion, River AI Sentiment & REST API

| Task | Status | File | Report |
| --- | --- | --- | --- |
| 4 | Done | [News Providers and River AI Sentiment Analyzer](plan/task-04-news-providers-and-river-sentiment-analyzer.md) | [Report](reports/task-04-news-providers-and-river-sentiment-analyzer.md) |
| 5 | Done | [BullMQ News Queue and Worker Pipeline](plan/task-05-bullmq-news-queue-and-worker-pipeline.md) | [Report](reports/task-05-bullmq-news-queue-and-worker-pipeline.md) |
| 6 | Done | [News API Repository, BullMQ Producer, and Service](plan/task-06-news-api-repository-and-service.md) | [Report](reports/task-06-news-api-repository-and-service.md) |
| 7 | Done | [News REST Routes and API Composition Root](plan/task-07-news-rest-routes-and-composition-root.md) | [Report](reports/task-07-news-rest-routes-and-composition-root.md) |

### Phase 3: Prototype-Parity UI & `NewsSentimentStrategy`

Track A (Engine: Task 8) can run in parallel with Track B (Web UI: Tasks 9, 10, and 11 in order).

| Task | Status | File | Report |
| --- | --- | --- | --- |
| 8 | Done | [NewsSentimentStrategy Engine and Shared Schema](plan/task-08-news-sentiment-strategy-engine.md) | [Report](reports/task-08-news-sentiment-strategy-engine.md) |
| 9 | Done | [News API Client, Feed, Sentiment 24h Rail, and Article Drawer](plan/task-09-news-api-client-feed-and-sentiment-rail.md) | [Report](reports/task-09-news-api-client-feed-and-sentiment-rail.md) |
| 10 | Done | [Crawl Controls, Sources Drawer, Extraction Panel, and Strategy Handoff](plan/task-10-news-crawl-sources-and-strategy-handoff.md) | [Report](reports/task-10-news-crawl-sources-and-strategy-handoff.md) |
| 11 | Done | [News Visual Parity Gate, Accessibility Audit, and Phase 3 Polish](plan/task-11-news-visual-parity-gate-and-polish.md) | [Report](reports/task-11-news-visual-parity-gate-and-polish.md) |

### Phase 4: E2E, Fault Isolation & CV Evidence

Task 12 and Task 13 can run in parallel. Task 14 runs after Task 12 and Task 13 complete because it links their measured evidence into `cv-goal.md`.

| Task | Status | File | Report |
| --- | --- | --- | --- |
| 12 | Done | [News Sentiment Backtest Worker Wiring and Full-Stack E2E](plan/task-12-news-backtest-worker-wiring-and-e2e.md) | [Report](reports/task-12-news-backtest-worker-wiring-and-e2e.md) |
| 13 | Done | [News Fault Isolation Suite and Measured Evidence](plan/task-13-news-fault-isolation-suite.md) | [Report](reports/task-13-news-fault-isolation-suite.md) |
| 14 | In review | [NewsProvider Extensibility Proof, Cache Metrics, and CV Evidence](plan/task-14-news-provider-extensibility-and-cv-evidence.md) | [Report](reports/task-14-news-provider-extensibility-and-cv-evidence.md) |
