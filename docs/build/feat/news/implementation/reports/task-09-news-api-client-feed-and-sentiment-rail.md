# Task 9: News API Client, Feed, Sentiment 24h Rail, and Article Drawer

Read this file to learn the Task 9 changes, test evidence, and unverified scope.

## Changes

- Created `apps/web/app/api/news.ts` with internal `NewsApiError`, Zod contract validation, and nine News API functions.
- Created `apps/web/app/hooks/useNews.ts` with internal `newsKeys`, five query hooks, and four mutation hooks.
- Created `apps/web/app/pages/News/news-display.ts` for timestamps, sentiment scores, labels, event types, source types, and safe errors.
- Created `apps/web/app/pages/News/components/NewsFeedCard.tsx` with the 5-column table, sentiment filter chips, empty states, and load error retry.
- Created `apps/web/app/pages/News/components/SentimentSummaryCard.tsx` with the 24h distribution bar, delta text, top event types table, and summary metrics.
- Created `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx` using `shadcn/ui` `Sheet`, safe external link attributes, and a `/strategy` link CTA.
- Created `apps/web/app/pages/News/NewsPage.tsx` with the responsive layout from `News.dc.html`, focus restoration via `useReturnFocus`, and clean slots for Task 10.
- Updated `apps/web/app/routes/news.tsx` to render `NewsPage`.
- Created `apps/web/test/pages/News/news-display.test.ts` and `apps/web/test/pages/News/NewsPage.feed.test.tsx`.

No file outside Task 9 scope changed.
`news-display.ts` reads error metadata without importing `~/api/news` to respect Web layer rules.
`NewsPage` stores only `selectedArticleId` and derives `activeArticle` from `feedQuery.data?.items`.
`useNewsFeed` and `useNewsSentimentSummary` use `placeholderData: keepPreviousData` to prevent table collapse during filter switches.

## Checks

Tests ran one file at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts` (before implementation) | 1 | Failed because `~/api/news` did not exist. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx` (before implementation) | 1 | Failed because `~/pages/News/NewsPage` did not exist. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx` (mutant fault check) | 1 | Passing `false` to `useReturnFocus` failed the Escape focus-return test. Focus landed on `body` instead of `headlineButton`. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts` (final) | 0 | All 6 unit tests passed, including same-day and prior-day timestamps. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx` (final) | 0 | All 6 component tests passed, including focus entry into `[role="dialog"]` and focus return on Escape. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | Typegen and TypeScript check passed. |
| Scoped ESLint on all 10 Task 9 code and test files | 0 | Zero errors and zero warnings. |
| Scoped Prettier check on all 10 Task 9 code and test files | 0 | All matched files passed. |
| `pnpm check:exports` | 1 | 26 unused exports and 16 unused types. Only six intentional Task 10 exports appear from Task 9 (`useNewsCrawlConfig`, `useUpdateNewsCrawlConfig`, `useStartNewsCrawl`, `useStopNewsCrawl`, `useToggleNewsSource`, `formatSourceTypeLabel`). |
| `pnpm check:docs` | 1 | 28 existing problems in unchanged Market Data knowledge files. Zero problems in News files. |
| `graphify update .` | 0 | Updated the local code graph. |
| `uv run python -I .agents/skills/asd-ste100/scripts/ste-lint.py` on this report | 0 | Zero hard violations. |
| Scoped Prettier check on Task 9 docs and `README.md` | 0 | All matched markdown files passed. |

## Retries, Review Fixes, and Unverified Scope

The first component test run failed two assertions.
First, the sentiment chip label and count lacked a space between spans. Adding a space fixed both screen reader output and the test.
Second, the filter test checked table removal before the MSW response replaced `keepPreviousData`. Moving that check inside `vi.waitFor` resolved the race.

The first typecheck failed because MSW v3 expects `onUnhandledFrame` instead of `onUnhandledRequest` in `server.listen`.
The first ESLint run flagged redundant `void` mutation type parameters in `useNews.ts`.

Independent review raised six follow-up items, and this update resolved all six.
`SentimentSummaryCard` now uses `text-primary-foreground` instead of a hex color on the distribution bar.
`NewsPage` removed `selectedArticleFallback` state.
`NewsApiError` and `newsKeys` are no longer exported.
`formatNewsPublishedLabel` accepts an optional `now` date, and unit tests cover both same-day and prior-day output.
`NewsPage.feed.test.tsx` checks that focus enters `[role="dialog"]` before Escape and passed a real mutant check on `useReturnFocus`.

The `Add {asset} sentiment as a condition` drawer CTA currently renders a plain `/strategy` link without `cf.condition` handoff until Task 10 wires `writeNewsConditionHandoff`.
This task does not test a live browser session, real Express API responses, Crawl settings controls, `NewsSourcesDrawer`, `UseInStrategiesCard`, or `SourcesExtractionPanel`.
Task 10 adds those controls, and Task 11 runs the Playwright visual parity gate at `1440x900`, `1024x768`, and `390x844`.
