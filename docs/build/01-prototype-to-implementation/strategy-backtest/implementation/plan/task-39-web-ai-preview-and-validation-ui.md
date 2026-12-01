# Task 39: Strategy Engine UI for AI previews, Not converted, and save blocking

Read this file to update the Strategy Engine UI and MSW fixtures for AI rules, `Not converted` items, conditional `(assumed)` badges, and save blocking.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 5b Decisions and Execution](../README.md#phase-5b-decisions-and-execution) in `README.md`.
- `docs/UCs/strategy-engine.md` (rules `SE-04` to `SE-06`, `SE-37` to `SE-44`, `SE-99` to `SE-101`).
- `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx`.
- `apps/web/app/pages/StrategyEngine/components/StrategyInputCard.tsx`.
- `apps/web/app/pages/StrategyEngine/components/StrategyPreviewCard.tsx`.
- `apps/web/app/pages/StrategyEngine/components/StrategySaveCard.tsx`.
- `apps/web/mocks/fixtures/strategy-backtest.ts`.
- `.agents/skills/shadcn/SKILL.md`.
- `.agents/skills/react-best-practices/SKILL.md`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx`.
- Change: `apps/web/app/pages/StrategyEngine/components/StrategyInputCard.tsx`.
- Change: `apps/web/app/pages/StrategyEngine/components/StrategyPreviewCard.tsx`.
- Change: `apps/web/app/pages/StrategyEngine/components/StrategySaveCard.tsx`.
- Change: `apps/web/mocks/fixtures/strategy-backtest.ts`.
- Create: `apps/web/app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx`.

**Interfaces:**

- `StrategyInputCard.tsx`:
  - Rename the Describe it submit button label from `Preview example rules` to `Analyze strategy`, and pending label to `Analyzing strategy…`.
- `StrategyPreviewCard.tsx`:
  - Remove the prototype notice *"Illustrative example only. These sample rules are not generated from the current input."* and update the empty state text so it mentions **Analyze strategy** without claiming the prototype ignores input.
  - Render status badge `Ready` when `preview.canSave !== false`, and `Needs revision` when `preview.canSave === false`.
  - Render every entry in `preview.longRules` (fallback to `preview.rules[0]`) under **Go long**.
  - Render the `Short` row (rename rowheader from `Short condition (example)` to `Short`) only when `hasShort` is true and `preview.shortRuleText.trim() !== ''`. Change the assumption link label from `Remove short example` to `Remove short rule` (`SE-06`).
  - Render **Exit** row when `preview.exitSummary` is a non-empty string.
  - Render `(assumed)` next to Timeframe only when `preview.timeframeAssumed !== false`, and next to Pairs only when `preview.pairsAssumed !== false` (`SE-05`).
  - Render a **Not converted** section listing `preview.notConverted` when the array has at least one item (`SE-39`).
- `StrategySaveCard.tsx`:
  - Remove prototype copy (*"Example validation checks... this prototype does not run rule validation"*).
  - Show a destructive validation banner and disable the Save button when `preview.canSave === false` (`SE-41`, `SE-42`), expanding failed checks by default so the user sees what to fix.
  - Show a success or warning validation banner (save stays enabled) when `preview.canSave !== false` (`SE-43`).
- `StrategyEnginePage.tsx`:
  - Update `definitionForSave` so removing SHORT on a `rule_set` sets `allowShort: false`, `entryShort: null`, and `exitShort: null`, then parses with `executableStrategyDefinitionSchema.safeParse`.
  - Derive `effectiveCanSave` from `preview !== null && preview.canSave !== false && definitionForSave(preview, form.hasShort) !== null` and pass `canSave={effectiveCanSave}` to `StrategySaveCard`. When removing SHORT leaves a `rule_set` without an exit (`SE-42`), `Save strategy` disables immediately with an inline check message.
  - Block `handleSave` when `!effectiveCanSave` and show an error toast that states the user must include entry and exit rules.
- `apps/web/mocks/fixtures/strategy-backtest.ts`:
  - Populate `longRules`, `exitSummary`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, and `canSave` in mock preview responses.

**STOP when:**

- Existing component tests in `apps/web` fail on button copy changes outside Files without an explicit test update plan.
- The same step fails two times.

**Forbidden:**

- Add `useEffect` inside `StrategyEngine/` components (follow `eslint.config.js`).
- Import MSW or mock fixtures inside `apps/web/app/`.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing Strategy Engine UI tests**

Create `apps/web/app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx` testing:
1. Clicking `Analyze strategy` renders all `longRules`, dedicated `Exit` row, `Not converted` items (`SE-39`), and omits `(assumed)` when `timeframeAssumed: false` (`SE-05`).
2. Removing SHORT via `Remove short rule` updates the saved `rule_set` payload to `allowShort: false, entryShort: null, exitShort: null`, and Undo restores SHORT (`SE-06`).
3. A preview with `canSave: false` and a failed exit check renders the blocking banner and disables `Save strategy` (`SE-41`, `SE-42`).
4. A `503` preview failure shows the error alert with `Retry` while keeping the prompt text (`SE-99`, `SE-14`).

Run: `pnpm --filter @crypto-force/web test -- app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx`.
Expected: FAIL with exit 1 on missing `Analyze strategy` button, missing `Not converted` section, and enabled Save button.

- [x] **Step 2: Implement Strategy Engine UI updates and mock fixture sync**

Update `StrategyInputCard.tsx`, `StrategyPreviewCard.tsx`, `StrategySaveCard.tsx`, `StrategyEnginePage.tsx`, and `apps/web/mocks/fixtures/strategy-backtest.ts`.

- [x] **Step 3: Run scoped checks and browser check**

Run: `pnpm --filter @crypto-force/web test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/web typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx apps/web/app/pages/StrategyEngine/components/StrategyInputCard.tsx apps/web/app/pages/StrategyEngine/components/StrategyPreviewCard.tsx apps/web/app/pages/StrategyEngine/components/StrategySaveCard.tsx apps/web/mocks/fixtures/strategy-backtest.ts apps/web/app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx`.
Expected: exit 0.

Check the updated Strategy Engine UI in a browser with `playwright-cli` and record evidence in the report.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5b completion step in `README.md`.
