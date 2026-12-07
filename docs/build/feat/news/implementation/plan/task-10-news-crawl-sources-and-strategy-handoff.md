# Task 10: Crawl Controls, Sources Drawer, Extraction Panel, and Strategy Handoff

Read this file to learn the steps of Task 10, which completes the interactive controls on `/news` and wires sentiment handoff into `StrategyEnginePage`.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `docs/build/feat/news/implementation/README.md`
- `docs/design/prototype/screens/News.dc.html` (sections: Crawl settings form, Use in strategies, Sources & extraction, News sources drawer, and `addCondition`/`openSample` script)
- `docs/conventions/ui.md`
- `docs/UCs/news.md` (rules `NW-08` to `NW-17`, `NW-34` to `NW-43`, `NW-45`, `NW-46`, `NW-49`, `NW-59`, `NW-61`)
- `apps/web/app/api/news.ts`
- `apps/web/app/hooks/useNews.ts`
- `apps/web/app/pages/News/NewsPage.tsx`
- `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx`
- `apps/web/app/utils/landing-idea.ts`
- `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx` (lines around `StrategyEngineContent`, `readLandingIdea`, and `initialDraft`)
- `.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/web/app/utils/news-strategy-handoff.ts`
- Create: `apps/web/app/pages/News/components/CrawlSettingsBar.tsx`
- Create: `apps/web/app/pages/News/components/NewsSourcesDrawer.tsx`
- Create: `apps/web/app/pages/News/components/UseInStrategiesCard.tsx`
- Create: `apps/web/app/pages/News/components/SourcesExtractionPanel.tsx`
- Change: `apps/web/app/pages/News/NewsPage.tsx` (mount `CrawlSettingsBar`, `UseInStrategiesCard`, `SourcesExtractionPanel`, and `NewsSourcesDrawer`)
- Change: `apps/web/app/pages/News/components/ArticleDetailDrawer.tsx` (wire `Add {asset} sentiment as a condition` button to `writeNewsConditionHandoff` and navigate to `/strategy`)
- Change: `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx` (consume `readNewsConditionHandoff` on mount for both `append` and `new` modes)
- Test: `apps/web/test/pages/News/NewsPage.controls.test.tsx`

**Interfaces:**

- Uses from `apps/web/app/hooks/useNews.ts`:
  - `useNewsSources`, `useNewsCrawlConfig`, `useUpdateNewsCrawlConfig`, `useStartNewsCrawl`, `useStopNewsCrawl`, `useToggleNewsSource`
- Produces in `apps/web/app/utils/news-strategy-handoff.ts`:
  - `export interface NewsConditionHandoff { readonly mode: 'append' | 'new'; readonly text: string; }`
  - `export function buildAssetSentimentCondition(asset: NewsAsset): string` (returns `'Only enter when the 24-hour news sentiment for ' + asset + ' is positive.'`)
  - `export const SAMPLE_SENTIMENT_STRATEGY_TEXT = 'Go LONG BTC when the 24-hour news sentiment turns positive and the price closes above MA(50). Exit when sentiment turns negative. Stop loss 2%.'`
  - `export function readNewsConditionHandoff(storage: Pick<Storage, 'getItem'>): NewsConditionHandoff | null`
  - `export function writeNewsConditionHandoff(storage: Pick<Storage, 'setItem' | 'removeItem'>, handoff: NewsConditionHandoff): void`
  - `export function clearNewsConditionHandoff(storage: Pick<Storage, 'removeItem'>): void`

**STOP when:**

- Existing tests in `apps/web/test/pages/StrategyEngine/` fail after adding `readNewsConditionHandoff` support.

**Forbidden:**

- Allow adding custom website URLs inside `NewsSourcesDrawer` (`NW-40`).
- Trigger any API request or background job from the `Self-healing` reference card (`NW-45`).
- Steal keyboard focus when showing crawl status or toast notifications (`NW-49`).
- Use heights other than `h-9` for single-row controls in `CrawlSettingsBar` (`ui.md`).

- [x] **Step 1: Write the failing test `apps/web/test/pages/News/NewsPage.controls.test.tsx`**

Add these concrete test cases:

- `updates crawl settings and sends only one start request on rapid double-click (NW-09 to NW-12, NW-59)`: render `NewsPage`, click `RSS`, select `BTC`, click `3`, and click `Start crawl` two times while the first `POST /api/news/crawl/start` promise is pending. Expect button shows `Starting…` with `disabled` and `aria-busy="true"`, only 1 `POST /api/news/crawl/start` call occurs, and after resolve button text becomes `Stop crawl`.
- `stops crawl while keeping loaded articles visible (NW-13)`: start from `isCrawling: true` with 2 articles, click `Stop crawl`, expect `POST /api/news/crawl/stop` call and both articles still rendered.
- `recovers cleanly on HTTP 503 queue failure without leaking internal text (NW-17, NW-08)`: mock `POST /api/news/crawl/start` returning HTTP 503 `{ error: { code: 'NEWS_QUEUE_UNAVAILABLE', message: 'Redis down' } }`. Expect button re-enabled and user-safe error feedback shown.
- `toggles sources in NewsSourcesDrawer, warns when all are off, and shows down note (NW-34 to NW-40, NW-61)`: open `NewsSourcesDrawer` via `Configure sources`. Check that a failing enabled source shows `'Didn’t respond on the last crawl. It is retried automatically.'`. Toggle a source switch (`PATCH /api/news/sources/:id`), check zero custom-URL add controls exist, check `role="alert"` appears when `enabledCount === 0`, and press `Escape` to close and return focus.
- `expands SourcesExtractionPanel, supports 8-second Undo on Restore, and keeps Self-healing disabled (NW-45, NW-46)`: click `Show details`, click `Restore` on `v1.4.1`, expect active version updates and toast offers `Undo` action that reverts version. Expect `Self-healing` badge `'Under review · not in current scope'`, disabled `View diff (not available yet)` button, and zero network requests from `Self-healing`.
- `hands off sentiment condition and sample strategy to StrategyEnginePage (NW-41, NW-42, NW-43)`: test `writeNewsConditionHandoff` + `StrategyEnginePage` initialization for `mode: 'append'` (appends to existing draft prompt) and `mode: 'new'` (populates `SAMPLE_SENTIMENT_STRATEGY_TEXT` and clears stored handoff after reading).

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx`
Expected: FAIL. Exit code non-zero.

- [x] **Step 3: Implement `news-strategy-handoff.ts` and update `StrategyEnginePage.tsx`**

Store `NewsConditionHandoff` under key `'cf.condition'` with safe `try/catch` guards matching `apps/web/app/utils/landing-idea.ts`. In `StrategyEnginePage.tsx`, read `readNewsConditionHandoff(window.localStorage)` once during state initialization. Append to the active prompt on `append`, or start a fresh prompt with `SAMPLE_SENTIMENT_STRATEGY_TEXT` on `new`, then clear `'cf.condition'` without an extra `useEffect` loop.

- [x] **Step 4: Implement `CrawlSettingsBar.tsx`, `NewsSourcesDrawer.tsx`, `UseInStrategiesCard.tsx`, and `SourcesExtractionPanel.tsx`**

Match `News.dc.html` and `docs/conventions/ui.md`:

- `CrawlSettingsBar`: `Source type` segmented group (`Website`, `RSS`, `HTML`), `Assets` select (`BTC, ETH, SOL`, `BTC`, `ETH`, `SOL`), `Refresh every` segmented group (`1 min`, `2`, `3`, `4`, `5 min`), `Configure sources` button, and `Start crawl` / `Stop crawl` button. All row controls share `h-9` height and active segmented buttons use `bg-primary text-primary-foreground`.
- `NewsSourcesDrawer`: Radix/shadcn `Sheet` (`side="right"`, `480px`), accessible switch per source (`role="switch"`, `aria-checked`, `aria-labelledby`), down-source notice when `enabled && healthStatus !== 'ok'`, all-off `role="alert"`, and `Done` button returning focus on close.
- `UseInStrategiesCard`: `Add as a condition` (`mode: 'append'`, asset `BTC`) and `Start a sentiment strategy (sample)` (`mode: 'new'`) navigating to `/strategy`.
- `SourcesExtractionPanel`: collapsible panel with `aria-expanded` and `aria-controls`. Shows 4-step extraction overview, JSON selector block, `Template versions` table with `Restore` and `sonner` toast `Undo` (`duration: 8000`), and the reference `Self-healing` card (`NW-45`).

Wire all four components into `NewsPage.tsx` and wire the drawer CTA in `ArticleDetailDrawer.tsx`.

- [x] **Step 5: Run scoped verification**

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/web/app/utils/news-strategy-handoff.ts apps/web/app/pages/News/components/CrawlSettingsBar.tsx apps/web/app/pages/News/components/NewsSourcesDrawer.tsx apps/web/app/pages/News/components/UseInStrategiesCard.tsx apps/web/app/pages/News/components/SourcesExtractionPanel.tsx apps/web/app/pages/News/components/ArticleDetailDrawer.tsx apps/web/app/pages/News/NewsPage.tsx apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx apps/web/test/pages/News/NewsPage.controls.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm exec prettier --check apps/web/app/utils/news-strategy-handoff.ts apps/web/app/pages/News/components/CrawlSettingsBar.tsx apps/web/app/pages/News/components/NewsSourcesDrawer.tsx apps/web/app/pages/News/components/UseInStrategiesCard.tsx apps/web/app/pages/News/components/SourcesExtractionPanel.tsx apps/web/app/pages/News/components/ArticleDetailDrawer.tsx apps/web/app/pages/News/NewsPage.tsx apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx apps/web/test/pages/News/NewsPage.controls.test.tsx`
Expected: PASS. Exit code 0.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
