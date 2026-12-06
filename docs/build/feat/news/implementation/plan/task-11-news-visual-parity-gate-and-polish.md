# Task 11: News Visual Parity Gate, Accessibility Audit, and Phase 3 Polish

Read this file to learn the steps of Task 11, which runs Playwright visual parity checks against `News.dc.html` and closes Phase 3.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `docs/build/feat/news/implementation/README.md`
- `docs/design/prototype/screens/News.dc.html`
- `docs/conventions/ui.md`
- `docs/UCs/news.md` (rules `NW-08`, `NW-39`, `NW-49`, `NW-60`, `NW-62`)
- `apps/web/e2e/environment.ts`
- `apps/web/app/pages/News/NewsPage.tsx`
- `.agents/skills/playwright-cli/SKILL.md`
- `.agents/skills/review-change/SKILL.md`

**Files:**

- Create: `apps/web/e2e/news-visual-parity.spec.ts`
- Change: `apps/web/app/pages/News/**` (only files that need visual, layout, contrast, or accessibility fixes found by the parity gate)
- Change: `docs/build/feat/news/implementation/README.md` (mark Phase 3 `Done` after all checks and `review-change` pass)

**Interfaces:**

- Uses live `/news` route wired to `apps/api` and `docs/design/prototype/screens/News.dc.html` opened as reference in Playwright.

**STOP when:**

- PostgreSQL or Redis fails to start, or the local E2E server ports `5173`/`3000` are busy because `pnpm dev` is running.
- Any axe-core serious or critical violation remains unfixed after two fix attempts.

**Forbidden:**

- Commit screenshots or temporary parity artifacts into the repository. Save screenshots only in `apps/web/test-results/` or the conversation scratch folder.
- Weaken contrast, overflow, or accessibility assertions to make the parity test pass.

- [x] **Step 1: Check that infrastructure is up and E2E ports are free**

Run: `pnpm infra:up`
Expected: PASS. Exit code 0. PostgreSQL and Redis containers are healthy.

- [x] **Step 2: Create `apps/web/e2e/news-visual-parity.spec.ts`**

Add these concrete Playwright checks across three viewports (`1440x900`, `1024x768`, `390x844`):

- `captures side-by-side reference and live screenshots for all key states`:
  - Open `docs/design/prototype/screens/News.dc.html` (via local file URL or static server) and capture baseline screenshots at `1440x900`, `1024x768`, and `390x844`.
  - Sign in to the live app, open `/news`, and capture screenshots at `1440x900`, `1024x768`, and `390x844` for: default loaded view, filtered sentiment view, `ArticleDetailDrawer` open, `NewsSourcesDrawer` open, and `SourcesExtractionPanel` expanded.
- `verifies zero console errors, zero page errors, and zero horizontal overflow`: assert `consoleErrors.length === 0`, `pageErrors.length === 0`, and `document.documentElement.scrollWidth <= document.documentElement.clientWidth` at every viewport.
- `verifies ui.md structural invariants`:
  - All single-row controls in `Crawl settings` share equal rendered height (`36px`, `h-9`, tolerance `1px`).
  - At `1440x900`, right rail (`Sentiment, last 24h` + `Use in strategies`) uses `position: sticky` beside the feed.
  - At `390x844`, `Sentiment, last 24h` renders above `Incoming news` and the table displays without horizontal scroll overflow.
  - Opening and closing `ArticleDetailDrawer` and `NewsSourcesDrawer` via `Escape` returns focus to the triggering button (`NW-39`).
  - No raw ISO timestamps (`\d{4}-\d{2}-\d{2}T`) or UUIDs appear in visible page text (`NW-08`).
- `runs @axe-core/playwright WCAG 2.2 A and AA check on /news`: assert zero `serious` or `critical` violations on default view, `ArticleDetailDrawer`, and `NewsSourcesDrawer`.

- [x] **Step 3: Run the visual parity spec and inspect every screenshot pair**

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1`
Expected: Record every visual or assertion discrepancy between `News.dc.html`, `docs/conventions/ui.md`, and `/news`.

Inspect every captured screenshot pair (`News.dc.html` versus `/news`) across `1440x900`, `1024x768`, and `390x844`. Use this decision table to classify each visual difference:

| Signal | Action |
| --- | --- |
| Prototype-only disclaimer banner or 10 illustrative demo sources differ from live MVP 4 sources | Record as expected MVP difference in the task report. Do not change code. |
| Control height, card framing, dark-mode active contrast, spacing, alignment, sticky rail, mobile order, or typography differs from `News.dc.html` or `ui.md` | Fix the component in `apps/web/app/pages/News/**` and re-capture screenshots. |
| No row matches | Add the item to the report. Do not change it. |

- [x] **Step 4: Re-run parity, unit tests, static checks, and independent `review-change`**

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.feed.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web exec vitest run test/pages/News/NewsPage.controls.test.tsx`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/web typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint apps/web/e2e/news-visual-parity.spec.ts apps/web/app/pages/News`
Expected: PASS. Exit code 0.

Run: `pnpm exec prettier --check apps/web/e2e/news-visual-parity.spec.ts apps/web/app/pages/News`
Expected: PASS. Exit code 0.

Invoke a `review-change` subagent on the Phase 3 diff against `docs/conventions/ui.md`, `docs/conventions/code.md`, and `docs/conventions/testware.md`. Fix every valid finding and re-run the affected checks.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [x] **Step 5: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol. Include the parity comparison table (`1440x900`, `1024x768`, `390x844`), screenshot paths, axe-core summary, and `review-change` outcome in `reports/task-11-news-visual-parity-gate-and-polish.md`.
