# Task 10: Crawl Controls, Sources Drawer, Extraction Panel, and Strategy Handoff

Read this file to learn the Task 10 changes, test evidence, and unverified scope.

## Changes

- Created `apps/web/app/utils/news-strategy-handoff.ts` with `NewsConditionHandoff`, `SAMPLE_SENTIMENT_STRATEGY_TEXT`, `buildAssetSentimentCondition`, `readNewsConditionHandoff`, `writeNewsConditionHandoff`, and `clearNewsConditionHandoff` under key `cf.condition`.
- Updated `apps/web/app/hooks/useStrategies.ts` to add `useClearNewsConditionHandoff`, which removes `cf.condition` after mount without breaking React StrictMode or placing `useEffect` in a page module.
- Updated `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx` to read `readNewsConditionHandoff` on mount for both `append` and `new` modes and show a non-focus-stealing status banner.
- Created `apps/web/app/pages/News/components/CrawlSettingsBar.tsx` with `h-9` single-row controls, unclipped `:focus-visible` outlines (`focus-visible:z-10` without `overflow-hidden`), `bg-primary text-primary-foreground` active segmented buttons, and user-safe error feedback.
- Created `apps/web/app/pages/News/components/NewsSourcesDrawer.tsx` using `shadcn/ui` `Sheet`, `formatSourceTypeLabel`, per-source `pendingSourceIds` disabling, accessible switches, down-source notice, all-off alert, and zero custom URL inputs.
- Created `apps/web/app/pages/News/components/UseInStrategiesCard.tsx` with `/strategy` links for appending the BTC sentiment condition and opening the sample sentiment strategy.
- Created `apps/web/app/pages/News/components/SourcesExtractionPanel.tsx` with collapsible extraction steps, JSON selector block, `Template versions` restore with an 8-second `Undo` toast, and an informational disabled `Self-healing` card.
- Updated `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx` to store the asset sentiment handoff on link click and navigate to `/strategy`.
- Updated `apps/web/app/pages/News/NewsPage.tsx` to connect all crawl and source hooks from `useNews.ts`, track concurrent `pendingSourceIds` via `mutateAsync`, guard rapid double-clicks on `Start crawl`, and restore focus after either drawer closes.
- Created `apps/web/test/pages/News/NewsPage.controls.test.tsx` with seven component tests. They cover crawl settings, double-click guards, stop crawl, 503 focus-preserving recovery, sequential and concurrent source toggles, 8-second Undo restore, `Self-healing` isolation, and strategy handoff.

Scope expanded by one file inside `apps/web`: `apps/web/app/hooks/useStrategies.ts`.
That file holds `useClearNewsConditionHandoff` because `code.md` allows `useEffect` only under `app/hooks/` and clearing browser storage inside `useState` fails under React StrictMode.

## Checks

Tests ran one file at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx` (before implementation) | 1 | Failed because `~/utils/news-strategy-handoff` did not exist. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx` (product mutant check) | 1 | Removing the `crawlActionInFlightRef` guard in `NewsPage.tsx` failed the rapid double-click test (`expected 2 to be 1`). |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx` (simulated MSW fault check) | 1 | Returning HTTP 500 from `PATCH /api/news/sources/:id` failed the `NewsSourcesDrawer` toggle test (`toggleCalls` remained `[]` and CoinDesk stayed visible). |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx` (final) | 0 | All 7 tests passed. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx` | 0 | All 6 tests passed. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx` | 0 | All 5 tests passed. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/Landing/LandingIdeaHandoff.test.tsx` | 0 | All 4 tests passed. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | Typegen and TypeScript check passed. |
| Scoped ESLint on all 10 Task 10 code and test files | 0 | Zero errors and zero warnings. |
| Scoped Prettier check on all 10 Task 10 code and test files | 0 | All matched files passed. |
| `pnpm check:exports` | 1 | 20 unused exports and 16 unused types remain outside Web News. Zero unused exports come from `apps/web` News files or `news-strategy-handoff.ts`. |
| `graphify update .` | 0 | Updated the local code graph. |
| `uv run python -I .agents/skills/asd-ste100/scripts/ste-lint.py` on this report | 0 | Zero hard violations. |
| Scoped Prettier check on Task 10 docs and `README.md` | 0 | All matched markdown files passed. |
| `pnpm check:docs` | 1 | Pre-existing problems in unchanged Market Data knowledge files only. Zero problems in News files. |

## Retries, Review Fixes, and Unverified Scope

The first implementation run failed test 1 because `disabled={isUpdatingConfig}` blocked clicking `3` while `invalidateQueries` finished after changing `Assets`.
Removing `disabled={isUpdatingConfig}` from config controls and waiting for the controlled select value fixed the race.
The first ESLint pass reported one missing blank line in `NewsPage.controls.test.tsx`, and Prettier formatted six files before final verification.

Independent review raised three remediation groups, and this update resolved all of them.
`CrawlSettingsBar` removed `overflow-hidden` from both segmented containers, rounded the first and last buttons, and added `focus-visible:z-10`.
`NewsPage` and `NewsSourcesDrawer` replaced single `pendingSourceId` state with `pendingSourceIds` and `mutateAsync` promise settlement so concurrent source toggles unlock independently and preserve errors.
`NewsPage.controls.test.tsx` added end-to-end `Add as a condition` handoff checks, `server.events` listener cleanup, and 8000ms Undo duration checks.
It also added source metadata assertions (`NW-34`), 503 focus-preservation checks (`NW-49`), aligned rule citations, and a simulated MSW `PATCH /api/news/sources/:id` HTTP 500 fault check.

This task does not test a live browser session, real Express API responses, Redis queue behavior, or Playwright screenshot parity.
Task 11 runs the Playwright visual parity gate at `1440x900`, `1024x768`, and `390x844` across all key states, and Phase 4 tests live E2E and fault isolation.
