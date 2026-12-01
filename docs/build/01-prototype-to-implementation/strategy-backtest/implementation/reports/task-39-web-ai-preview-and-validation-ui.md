# Task 39 Report: Strategy Engine UI for AI previews, Not converted, and save blocking

Read this report for the check results, pre-implementation failures, mutant evidence, browser evidence, and review outcome of Task 39.

## Scope

This change updates only the six files listed in Task 39 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx`
- `apps/web/app/pages/StrategyEngine/components/StrategyInputCard.tsx`
- `apps/web/app/pages/StrategyEngine/components/StrategyPreviewCard.tsx`
- `apps/web/app/pages/StrategyEngine/components/StrategySaveCard.tsx`
- `apps/web/mocks/fixtures/strategy-backtest.ts`
- `apps/web/app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx`

## Changes

- `StrategyInputCard.tsx`: renames the Describe it submit button from `Preview example rules` to `Analyze strategy`, and renames the pending label to `Analyzing strategy…`.
- `StrategyPreviewCard.tsx`: removes the prototype disclaimer and updates empty-state text to name `Analyze strategy`. Renders `Ready` or `Needs revision` badges, all `longRules` (fallback to `rules[0]`), the `Short` row with `Remove short rule`, and the `Exit` row (`SE-04`, `SE-06`). Shows `(assumed)` only when assumed (`SE-05`), and lists `Not converted` items (`SE-39`).
- `StrategySaveCard.tsx`: removes prototype validation copy and accepts `canSave` and optional `checks`. Renders a destructive `role="alert"` banner with failed checks expanded and disables Save when blocked (`SE-41`, `SE-42`). Shows a warning or success banner while keeping Save enabled otherwise (`SE-43`).
- `StrategyEnginePage.tsx`: updates `definitionForSave` so removing SHORT on a `rule_set` sets `allowShort: false`, `entryShort: null`, and `exitShort: null` and re-parses with `executableStrategyDefinitionSchema.safeParse`. Derives `effectiveCanSave` and inline validation checks so removing SHORT on an opposite-entry-only `rule_set` disables `Save strategy` with an inline exit check (`SE-42`), and blocks `handleSave` with an error toast when `!effectiveCanSave`.
- `apps/web/mocks/fixtures/strategy-backtest.ts`: replaces the legacy placeholder JSON in `buildStrategyPreview` with a schema-valid `rule_set` definition and populates `longRules`, `exitSummary`, `timeframeAssumed`, `pairsAssumed`, `notConverted`, and `canSave`.
- `StrategyEnginePage.ai-preview.test.tsx`: adds five component tests covering AI preview rendering, SHORT removal and Undo, `canSave: false` save blocking, opposite-entry-only SHORT removal blocking, and `503` preview failure with `Retry`.

## Pre-implementation failure evidence

Before editing the five UI and fixture files:

- `pnpm --filter @crypto-force/web test -- app/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx` exited 1 (5 failed): all five tests failed with `Error: Button "Analyze strategy" is missing.` because `StrategyInputCard.tsx` still rendered `Preview example rules`.

## Mutant and double-fault evidence

Each mutant or double fault reverted immediately after its failing run:

| Mutant or double fault | Target test file | Exit | Failed tests |
| --- | --- | --- | --- |
| Always render `<Assumed />` on Timeframe in `StrategyPreviewCard.tsx` | `StrategyEnginePage.ai-preview.test.tsx` | 1 | 1 failed (test 1 expected `4h`, got `4h (assumed)`) |
| Keep `entryShort` and `exitShort` on `rule_set` when removing SHORT in `StrategyEnginePage.tsx` | `StrategyEnginePage.ai-preview.test.tsx` | 1 | 2 failed (tests 2 and 4) |
| Remove `isSaveBlocked` from Save button `disabled` in `StrategySaveCard.tsx` | `StrategyEnginePage.ai-preview.test.tsx` | 1 | 2 failed (tests 3 and 4) |
| Return HTTP `500` from both `makeAiPreview()` stub responses in `StrategyEnginePage.ai-preview.test.tsx` | `StrategyEnginePage.ai-preview.test.tsx` | 1 | 3 failed (tests 1, 2, and 5) |

## Browser verification (`playwright-cli`)

Ran `apps/web` dev server (`WEB_PORT=5193`, `VITE_API_MOCKING=false`) and drove `/strategy` with `playwright-cli` and route stubs at `1440x900` and `390x844`:

- Empty state rendered `Analyze strategy` with no prototype disclaimer.
- Ready AI preview rendered `Ready`, two `Go long` rules, `Short`, `Exit`, `Timeframe` as `4h` without `(assumed)`, `Pairs` as `All USDT pairs, spot (assumed)`, `Not converted`, and enabled `Save strategy`.
- Clicking `Remove short rule` hid the `Short` row, and clicking `Undo` restored the `Short` row.
- Blocked preview (`canSave: false`) rendered `Needs revision`, expanded the failed `Exit rule` check inside the destructive banner, and disabled `Save strategy`.
- HTTP `503` preview response rendered the `Preview failed` alert with `Retry` while keeping the prompt text intact.
- Mobile viewport (`390x844`) had `scrollWidth <= clientWidth` (zero horizontal overflow) and zero uncaught page errors.

## Checks

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/web test` | Exit 0. 13 test files passed (63 tests passed). |
| `pnpm --filter @crypto-force/web typecheck` | Exit 0. |
| `pnpm exec eslint <6 Task 39 TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed code and docs files>` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. |
| `ste-lint.py` on new UI messages and this report | Exit 0 (0 violations). |

## Review findings

An independent `review-change` subagent reviewed the Task 39 diff and reported 0 high, 2 medium, and 2 low findings, all in `StrategyEnginePage.ai-preview.test.tsx`. Every finding closed before commit:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | Test 2 called `renderPage()` mid-test without dismissing the earlier Sonner `"Undo"` toast. | Fixed. Reordered Test 2 to run `Remove short rule` and `Undo` first, dismiss toasts, then remove SHORT and save once without re-rendering. |
| 2 | Test 3 did not assert the destructive `[role="alert"]` validation banner or `'Cannot save strategy yet.'`. | Fixed. Added `[role="alert"]` and `'Cannot save strategy yet.'` assertions in Test 3, and added the `'Ready to save with warnings.'` assertion in Test 1. |
| 3 | Test 5 checked `host.textContent` instead of checking `[role="alert"]` and `'Preview failed'`. | Fixed. Asserted `[role="alert"]`, `'Preview failed'`, error text, and `Retry` inside the alert. |
| 4 | File header cited `SE-41` and described the HTTP `500` double fault imprecisely. | Fixed. Narrowed the header citation to `SE-42, SE-43` and stated both `makeAiPreview()` stub responses. |

## What the checks do not prove

- Task 40 tests full-stack Playwright E2E against the real API, PostgreSQL, Worker, local stub fault injection (`503`, `502`, `422`, `missing_exit`), and live River AI (`RIVER_LIVE_TEST=true`).
- The component tests and `playwright-cli` browser check stub HTTP responses and do not exercise live network transport or backend persistence.
