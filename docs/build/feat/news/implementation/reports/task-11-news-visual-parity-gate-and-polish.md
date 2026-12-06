# Task 11: News Visual Parity Gate, Accessibility Audit, and Phase 3 Polish

Read this file to learn the Task 11 changes, visual parity results, accessibility audit summary, and unverified scope.

## Changes

- Created `apps/web/e2e/news-visual-parity.spec.ts` with four Playwright tests across `1440x900`, `1024x768`, and `390x844` viewports.
- Added an in-process static HTTP server in the spec to serve `docs/design/prototype/screens/News.dc.html` without `file://` CORS blocks.
- Added isolated E2E database seeding for seven 24h articles, three previous-24h articles, sentiment rows, and source health timestamps with per-run identifiers and `afterAll` cleanup that restores `news_sources`.
- Updated `apps/web/app/pages/News/NewsPage.tsx` to match prototype vertical padding (`px-4 pt-6 pb-10 sm:px-7`) and use `toggleSourceMutation.mutateAsync` so concurrent source toggles always clear `pendingSourceIds`.
- Updated `apps/web/app/pages/News/components/NewsFeedCard.tsx` to align the `Time` column flush left with `tabular-nums` and give headline buttons a `24px` minimum height (`min-h-6`).
- Updated `apps/web/app/pages/News/components/UseInStrategiesCard.tsx` to underline the secondary strategy link and align its left padding (`px-1`).
- Updated `apps/web/app/pages/News/components/SourcesExtractionPanel.tsx` to give `Restore` buttons a `24px` minimum height (`min-h-6`).
- Updated `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx` to give `Read original article` a `24px` minimum height (`min-h-6`).
- Updated `docs/build/feat/news/implementation/plan/task-11-news-visual-parity-gate-and-polish.md` and marked Task 11 `Done` in `docs/build/feat/news/implementation/README.md` while keeping the Phase 3 roadmap row `Active`.

No files changed outside the Task 11 `Files` block.

## Visual Parity Comparison

| Viewport | Layout and Controls | Parity Fixes Applied | Expected MVP Differences |
| --- | --- | --- | --- |
| `1440x900` | Single-row `36px` (`h-9`) crawl controls, two-column `1.65fr` / `0.95fr` grid, sticky right rail (`Sentiment, last 24h` and `Use in strategies`), full-width `Sources & extraction`, right drawers (`520px` and `480px`), zero overflow. | Aligned `Time` flush left and matched `24px`/`40px` vertical padding. Underlined `Start a sentiment strategy (sample)` and raised `Restore`, headline, and external link heights to `24px`. Settled drawer slide animations before capture. | Prototype disclaimer banner absent. Shared `WorkspaceHeader` replaces prototype search and bell icons. Four MVP sources (`CoinDesk`, `Cointelegraph`, `Decrypt` RSS, `CryptoCurrency.cv` JSON API) replace ten demo sources. Live `ArticleDetailDrawer` adds `Read original article` (`NW-32`). `Self-healing` controls stay disabled (`NW-45`). |
| `1024x768` | Crawl action buttons wrap cleanly to a right-aligned second row, `Incoming news` spans full width, `Sentiment, last 24h` and `Use in strategies` sit in a two-column row below, zero overflow. | Applied the same `Time` alignment, padding, link underline, target-size, and settled drawer capture fixes. | Same expected MVP differences as `1440x900`. |
| `390x844` | `Sentiment, last 24h` renders above `Incoming news`, feed rows switch to stacked two-column mobile cards without table overflow, drawers fill viewport width, zero horizontal overflow. | Reduced secondary link horizontal padding to `px-1` so `Start a sentiment strategy (sample)` aligns with `Add as a condition` on narrow screens. | Same expected MVP differences as `1440x900`. |

## Screenshot Paths

All screenshots stay untracked inside `apps/web/test-results/news-parity/`:

- Prototype baselines (`1440x900`, `1024x768`, `390x844`):
  - `apps/web/test-results/news-parity/prototype-1440x900-default.png`
  - `apps/web/test-results/news-parity/prototype-1440x900-article-drawer.png`
  - `apps/web/test-results/news-parity/prototype-1440x900-sources-drawer.png`
  - `apps/web/test-results/news-parity/prototype-1440x900-extraction-expanded.png`
  - `apps/web/test-results/news-parity/prototype-1024x768-default.png`
  - `apps/web/test-results/news-parity/prototype-390x844-default.png`
- Live `/news` captures (`1440x900`, `1024x768`, `390x844`):
  - `apps/web/test-results/news-parity/live-1440x900-default.png`
  - `apps/web/test-results/news-parity/live-1440x900-filtered.png`
  - `apps/web/test-results/news-parity/live-1440x900-article-drawer.png`
  - `apps/web/test-results/news-parity/live-1440x900-sources-drawer.png`
  - `apps/web/test-results/news-parity/live-1440x900-extraction-expanded.png`
  - `apps/web/test-results/news-parity/live-1440x900-light.png`
  - `apps/web/test-results/news-parity/live-1024x768-default.png`
  - `apps/web/test-results/news-parity/live-1024x768-filtered.png`
  - `apps/web/test-results/news-parity/live-1024x768-article-drawer.png`
  - `apps/web/test-results/news-parity/live-1024x768-sources-drawer.png`
  - `apps/web/test-results/news-parity/live-1024x768-extraction-expanded.png`
  - `apps/web/test-results/news-parity/live-390x844-default.png`
  - `apps/web/test-results/news-parity/live-390x844-filtered.png`
  - `apps/web/test-results/news-parity/live-390x844-article-drawer.png`
  - `apps/web/test-results/news-parity/live-390x844-sources-drawer.png`
  - `apps/web/test-results/news-parity/live-390x844-extraction-expanded.png`

## Accessibility Summary

`@axe-core/playwright` ran with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa` at `1440x900` across both dark and light themes:

| State | Dark Theme Serious/Critical | Light Theme Serious/Critical |
| --- | --- | --- |
| `/news` default loaded view | 0 | 0 |
| `SourcesExtractionPanel` expanded | 0 | 0 |
| `ArticleDetailDrawer` open | 0 | 0 |
| `NewsSourcesDrawer` open | 0 | 0 |

Structural checks passed for `36px` (`h-9`, tolerance `1px`) control height across `Crawl settings` and `position: sticky` on the desktop right rail.
Mobile checks passed for summary-first order without table overflow.
Focus returned on `Escape` for both drawers (`NW-39`), and zero raw ISO timestamps or UUIDs appeared in `<main>` or open drawers (`NW-08`).

## Checks

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm infra:up` | 0 | `crypto-force-postgres-1` and `crypto-force-redis-1` containers running. |
| `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1` (run 1) | 1 | Failed during seed because source keys used underscores instead of hyphens (`coindesk-rss`). |
| `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1` (run 2) | 1 | Three tests passed and captured initial screenshots. Test 3 failed because `document.body.innerText` included the `signInNewUser` UUID email in the header. |
| `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1` (final) | 0 | All 4 tests passed with isolated DB seed cleanup, settled drawer axe-core checks, and scoped UUID check. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts` | 0 | All 6 tests passed. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx` | 0 | All 6 tests passed. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx` | 0 | All 6 tests passed. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | Typegen and TypeScript check passed. |
| `pnpm exec eslint apps/web/e2e/news-visual-parity.spec.ts apps/web/app/pages/News` | 0 | Zero errors and zero warnings. |
| `pnpm exec prettier --check apps/web/e2e/news-visual-parity.spec.ts apps/web/app/pages/News` | 0 | All matched files passed. |
| `graphify update .` | 0 | Updated the local code graph. |
| `uv run python -I .agents/skills/asd-ste100/scripts/ste-lint.py` on this report | 0 | Zero hard violations. |
| `pnpm exec prettier --check` on changed Task 11 docs and `README.md` | 0 | All matched markdown files passed. |
| `pnpm check:docs` | 1 | Pre-existing errors in unchanged Market Data knowledge files only. Zero errors in News docs. |

## Review Outcome and Unverified Scope

The independent Phase 3 `review-change` pass reported 5 findings (1 high, 2 medium, 2 low):

- High: `NewsPage.tsx` used `toggleSourceMutation.mutate` with `onSettled`, which skips callbacks for superseded concurrent calls. Switching to `toggleSourceMutation.mutateAsync` with `.catch()` and `.finally()` guarantees every concurrent source toggle clears its `pendingSourceIds` entry.
- Medium: `news-visual-parity.spec.ts` skipped seeding when `news_articles` was non-empty and left parity rows plus mutated `news_sources` health fields in the shared `_e2e` database. The spec now snapshots `news_sources`, inserts parity articles with per-run identifiers, deletes only those parity rows in `afterAll`, and restores the snapshotted `news_sources` fields.
- Medium: Test 4 ran `runAxeWcag22(page)` before `ArticleDetailDrawer` and `NewsSourcesDrawer` finished sliding open. Test 4 now calls `expectDrawerSettled(page, 1440)` before each drawer axe scan.
- Low: `news-visual-parity.spec.ts` header comment cited unasserted rules (`NW-49`, `NW-60`, `NW-62`). The header now cites only asserted rules (`NW-08`, `NW-39`, `ui.md`, and WCAG 2.2 A/AA).
- Low: Task 11 plan and report needed the final `review-change` outcome recorded. This report records all five findings and their fixes.

Run 1 of `news-visual-parity.spec.ts` failed on hyphenated source keys in `DEFAULT_NEWS_SOURCES`.
Run 2 failed because the UUID check scanned the workspace header containing the E2E user's generated email.
Run 2 screenshots also showed mid-animation drawer captures and `0%` source coverage from missing `last_success_at` seed timestamps.
They also showed right-aligned `Time` cells, an un-underlined secondary strategy link, and `20px` target height on `Restore` buttons.
Fixing those items and re-running Playwright resolved every visual and assertion failure.

Live crawl execution, News-to-Backtest end-to-end flows, provider extensibility, and Redis or River AI fault isolation belong to Phase 4.
