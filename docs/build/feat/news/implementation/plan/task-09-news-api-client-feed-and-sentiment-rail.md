# Task 9: News API Client, Feed, Sentiment 24h Rail, and Article Drawer

Read this file to learn the steps of Task 9, which builds the `/news` data layer, feed, sentiment rail, and article drawer.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `docs/build/feat/news/implementation/README.md`
- `docs/design/prototype/screens/News.dc.html` (source of truth for markup, colors, layout grid, and copy per `LL-008`)
- `docs/conventions/ui.md`
- `docs/UCs/news.md` (rules `NW-01` to `NW-04`, `NW-08`, `NW-18` to `NW-33`, `NW-39`, `NW-48`, `NW-49`, `NW-58`, `NW-60`, `NW-62`)
- `packages/shared/src/schemas/news.schema.ts`
- `apps/api/src/api/routes/news.route.ts`
- `apps/web/app/api/strategies.ts` (for error envelope and fetch pattern)
- `apps/web/app/hooks/useStrategies.ts` (for TanStack Query key and invalidation pattern)
- `apps/web/app/routes/news.tsx`
- `.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/web/app/api/news.ts`
- Create: `apps/web/app/hooks/useNews.ts`
- Create: `apps/web/app/pages/News/news-display.ts`
- Create: `apps/web/app/pages/News/components/NewsFeedCard.tsx`
- Create: `apps/web/app/pages/News/components/SentimentSummaryCard.tsx`
- Create: `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx`
- Create: `apps/web/app/pages/News/NewsPage.tsx`
- Change: `apps/web/app/routes/news.tsx` (render `NewsPage` instead of `ScreenPlaceholder`)
- Test: `apps/web/test/pages/News/news-display.test.ts`
- Test: `apps/web/test/pages/News/NewsPage.feed.test.tsx`

**Interfaces:**

- Uses from `@crypto-force/shared`:
  - `newsFeedResponseSchema`, `newsSentimentSummary24hSchema`, `newsArticleSchema`, `newsSourcesResponseSchema`, `newsCrawlConfigSchema`, `startCrawlResponseSchema`, `toggleNewsSourceInputSchema`, `updateNewsCrawlConfigInputSchema`
  - Types `NewsArticle`, `NewsAsset`, `NewsCrawlConfig`, `NewsEventType`, `NewsFeedQuery`, `NewsFeedResponse`, `NewsRefreshIntervalMinutes`, `NewsSentimentLabel`, `NewsSentimentSummary24h`, `NewsSourceItem`, `NewsSourcesResponse`, `NewsSourceType`, `StartCrawlResponse`, `ToggleNewsSourceInput`, `UpdateNewsCrawlConfigInput`
- Produces in `apps/web/app/api/news.ts`:
  - `NewsApiError` (`code`, `message`, `status`)
  - `getNewsFeed(query?: Partial<NewsFeedQuery>, signal?: AbortSignal): Promise<NewsFeedResponse>`
  - `getNewsSentimentSummary(asset?: NewsAsset, signal?: AbortSignal): Promise<NewsSentimentSummary24h>`
  - `getNewsArticle(id: string, signal?: AbortSignal): Promise<NewsArticle>`
  - `getNewsSources(signal?: AbortSignal): Promise<NewsSourcesResponse>`
  - `toggleNewsSource(id: string, input: ToggleNewsSourceInput): Promise<NewsSourceItem>`
  - `getNewsCrawlConfig(signal?: AbortSignal): Promise<NewsCrawlConfig>`
  - `updateNewsCrawlConfig(input: UpdateNewsCrawlConfigInput): Promise<NewsCrawlConfig>`
  - `startNewsCrawl(): Promise<StartCrawlResponse>`
  - `stopNewsCrawl(): Promise<NewsCrawlConfig>`
- Produces in `apps/web/app/hooks/useNews.ts`:
  - `newsKeys`
  - `useNewsFeed`, `useNewsSentimentSummary`, `useNewsArticle`, `useNewsSources`, `useNewsCrawlConfig`
  - `useUpdateNewsCrawlConfig`, `useStartNewsCrawl`, `useStopNewsCrawl`, `useToggleNewsSource`
- Produces in `apps/web/app/pages/News/news-display.ts`:
  - `formatNewsTime(iso: string): string`
  - `formatNewsPublishedLabel(iso: string): string`
  - `formatSentimentScore(score: number): string`
  - `formatSentimentLabel(label: NewsSentimentLabel | null): string`
  - `formatEventTypeLabel(eventType: NewsEventType | null): string`
  - `formatSourceTypeLabel(sourceType: NewsSourceType): string`
  - `formatNewsError(error: unknown, fallback: string): string`

**STOP when:**

- Any API route path or response field in `apps/api/src/api/routes/news.route.ts` differs from `packages/shared/src/schemas/news.schema.ts`.

**Forbidden:**

- Render raw ISO timestamps, UUIDs, camelCase identifiers, or raw `error.message` strings in the UI (`ui.md`, `NW-08`).
- Copy TanStack Query data into `useState` or synchronize derived values through `useEffect`.
- Add `<div>` or `<span>` click handlers in place of `<button>` or `<a>`.
- Join dynamic values with `·` in a single flowing string where wrapping causes layout shift.

- [x] **Step 1: Write the failing unit test `apps/web/test/pages/News/news-display.test.ts`**

Add these concrete test cases:

- `formats positive, negative, and zero sentiment scores`: input `0.72`, `-0.58`, `0`, expect `'+0.72'`, `'−0.58'` (Unicode minus U+2212), `'0.00'`.
- `maps sentiment labels and null pending state`: input `'positive'`, `'neutral'`, `'negative'`, `null`, expect `'Positive'`, `'Neutral'`, `'Negative'`, `'Pending'`.
- `maps all 8 NewsEventType values to readable labels`: input `'etf_fund_flow'`, `'protocol_upgrade'`, `'security_incident'`, expect `'ETF / fund flow'`, `'Protocol upgrade'`, `'Security incident'`.
- `sanitizes internal errors without leaking stack or technical text (NW-08)`: input `new Error('ECONNREFUSED 127.0.0.1:6379')`, expect fallback string without `ECONNREFUSED` or `6379`. Input `new NewsApiError('NEWS_QUEUE_UNAVAILABLE', 'Queue down', 503)`, expect user-safe unavailability message.

- [x] **Step 2: Write the failing component test `apps/web/test/pages/News/NewsPage.feed.test.tsx`**

Use Vitest and `happy-dom` with MSW or mocked `fetch` for `/api/news/*`. Add these concrete test cases:

- `renders Incoming news table with 5 columns and sentiment filter counts (NW-19, NW-60, NW-62)`: input 3 articles (`positive`, `neutral`, `negative`) and `hiddenByDisabledSources: 2`. Expect columns `Time`, `Asset`, `Headline`, `Sentiment`, `Source`, filter chips `All`, `Positive`, `Neutral`, `Negative` with counts, text labels beside sentiment dots, and `Manage sources` button for hidden articles.
- `filters feed when user clicks a sentiment chip`: click `Positive`, expect `GET /api/news/feed?sentiment=positive` call and `aria-pressed="true"` on `Positive` chip with primary selected classes.
- `renders empty state for all-sources-off and for empty filter result (NW-24, NW-25)`: test `enabledCount: 0` message and non-zero enabled sources with empty filtered list message.
- `renders load error state with Retry button without crashing (NW-27, NW-08)`: mock HTTP 500 on `/api/news/feed`, expect user-safe error alert (`role="alert"`) and working `Retry` button that refetches.
- `renders Sentiment, last 24h without NaN when articlesAnalysed is 0 (NW-28, NW-31, NW-48)`: input `articlesAnalysed: 0`, `averageConfidence: null`, all distribution percents `0`. Expect no `NaN` in text and `—` for `Average confidence`.
- `opens ArticleDetailDrawer on headline click, shows safe external link, and returns focus on Escape (NW-32, NW-33, NW-39)`: click article headline button, expect dialog with `Extracted summary`, `Sentiment score`, external link with `target="_blank"` and `rel="noopener noreferrer"`, and `Add BTC sentiment as a condition` action. Press `Escape`, expect dialog closed and focus returned to the headline button.

- [x] **Step 3: Run both tests and confirm that they fail**

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts`
Expected: FAIL. Exit code non-zero.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx`
Expected: FAIL. Exit code non-zero.

- [x] **Step 4: Implement `apps/web/app/api/news.ts`, `apps/web/app/hooks/useNews.ts`, and `apps/web/app/pages/News/news-display.ts`**

Follow `apps/web/app/api/strategies.ts` for `NewsApiError` and Zod response validation. In `useNewsFeed`, use `placeholderData: keepPreviousData` so switching filters or background refresh never collapses the table height (`ui.md` CLS rule).

- [x] **Step 5: Implement `NewsFeedCard.tsx`, `SentimentSummaryCard.tsx`, `ArticleDetailDrawer.tsx`, `NewsPage.tsx`, and wire `apps/web/app/routes/news.tsx`**

Match `docs/design/prototype/screens/News.dc.html` and `docs/conventions/ui.md`:

- Page container uses `mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7` with `News` heading and subtitle from `News.dc.html`.
- Content grid uses 2 columns at `min-[1250px]` (`minmax(0,1.65fr) minmax(320px,.95fr)`) with `sticky top-4 self-start` on `<aside>`, stacked 2-column aside between `721px` and `1249px`, and summary-first mobile layout at `max-width:720px`.
- Sibling panels use `shadcn/ui` `Card` with consistent padding, `rounded-xl`, and `bg-card`.
- Active sentiment filter chip uses `bg-primary text-primary-foreground` (`ui.md` dark-mode contrast rule).
- All numeric cells and metrics use `tabular-nums` and right alignment in tables.
- `ArticleDetailDrawer` uses `shadcn/ui` `Sheet` (`side="right"`), traps focus, closes on `Esc`/backdrop/`Close`/`X`, and returns focus to the triggering headline button.
- Render clean placeholder slots in `NewsPage.tsx` for Crawl settings, Sources drawer trigger, Use in strategies card, and Sources extraction panel. Task 10 plugs them in without rewriting `NewsFeedCard` or `SentimentSummaryCard`.

- [x] **Step 6: Run scoped verification**

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/web/app/api/news.ts apps/web/app/hooks/useNews.ts apps/web/app/pages/News/news-display.ts apps/web/app/pages/News/components/NewsFeedCard.tsx apps/web/app/pages/News/components/SentimentSummaryCard.tsx apps/web/app/pages/News/components/ArticleDetailDrawer.tsx apps/web/app/pages/News/NewsPage.tsx apps/web/app/routes/news.tsx apps/web/test/pages/News/news-display.test.ts apps/web/test/pages/News/NewsPage.feed.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm exec prettier --check apps/web/app/api/news.ts apps/web/app/hooks/useNews.ts apps/web/app/pages/News/news-display.ts apps/web/app/pages/News/components/NewsFeedCard.tsx apps/web/app/pages/News/components/SentimentSummaryCard.tsx apps/web/app/pages/News/components/ArticleDetailDrawer.tsx apps/web/app/pages/News/NewsPage.tsx apps/web/app/routes/news.tsx apps/web/test/pages/News/news-display.test.ts apps/web/test/pages/News/NewsPage.feed.test.tsx`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [x] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
