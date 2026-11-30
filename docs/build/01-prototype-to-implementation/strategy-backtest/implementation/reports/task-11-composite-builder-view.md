# Task 11 Report: Composite Builder view

Read this file to see what Task 11 changed, which checks ran, and what the checks do not cover.

## Files changed

- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`: new page state, initial blocks and weights, workspace header links, and disabled lifecycle actions.
- `apps/web/app/pages/CompositeBuilder/components/CompositeBuilderForm.tsx`: new block selection, quick picks, vote method, weight table, and static snapshot.
- `apps/web/app/routes/composite.tsx`: new `/composite` route module.
- `apps/web/app/routes.ts`: registers `/composite` inside the workspace layout.
- `apps/web/app/layouts/workspace/AppHeader.tsx`: uses the shared active-tab helper.
- `apps/web/app/layouts/workspace/MobileNav.tsx`: uses the shared active-tab helper.
- `apps/web/app/layouts/workspace/tabs.ts`: owns the active-tab helper for both navigation surfaces.
- `apps/web/app/utils/auth-redirect.ts`: adds the `Composite builder` destination label.
- `apps/web/e2e/strategy-backtest/states.spec.ts`: adds the Composite Builder browser cases.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`: Task 11 is Done and links this report.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-11-composite-builder-view.md`: completed steps are checked.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`: new report index row.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-11-composite-builder-view.md`: this report.

## Behavior

- `/composite` runs inside `workspace-layout.tsx`. The Strategy Engine tab stays active on desktop and in the mobile drawer.
- The initial selection is MA, RSI, and Support / Resistance. The initial method is Weighted. The initial weights are 0.40, 0.30, and 0.30.
- SMC and Wyckoff stay disabled and show visible `Unsupported` text.
- All three quick picks replace the current selection. They are `MA + RSI`, `RSI + Bollinger`, and `MA + RSI + S/R`.
- Weights stay attached to the block identity. A deselected block keeps its value. A newly selected block starts at 0.30.
- The Weighted table is collapsed by default. It has one slider per selected block with min 0, max 1, step 0.05, and two-decimal output.
- Majority vote hides the weight table. Both vote buttons expose `aria-pressed`.
- The `+0.62` LONG snapshot, the `BTCUSDT 15m` label, the scale, and the illustrative-only text are static. The page does not calculate signals.
- A signed-out visit to `/composite` shows `Sign in to open Composite builder`.

## Decisions the plan did not fix

- The Bollinger Bands weight row uses `Bollinger Bands (20, 2)` and `Neutral`. The prototype names the lower Bollinger Band `(20, 2)` in its sample strategy and shows `Neutral` for Support / Resistance. The signal cell is illustrative only, as the task requires. This is an agent proposal.
- `Save composite` and `Backtest now` render disabled. Task 12 owns Save, edit, and drafts. Task 13 owns the Backtest handoff.
- The weight table has a 420px minimum width. At 390px it scrolls inside its own container, so the page has no horizontal overflow.
- The user approved the scope expansion on 2026-11-30 for the review findings in `MobileNav.tsx` and `auth-redirect.ts`.

## Failure evidence

| Step                                                       | Command                                                                                                                                                | Result                                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Browser test before the route and page                     | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project ui --grep "Composite Builder retains"` | Exit 1. `getByRole('heading', { name: 'Composite builder', exact: true })` was not found.                                |
| Mutant: remove the retained-weight guard in `handleChange` | Same command with `--grep "Composite Builder retains"`                                                                                                 | Exit 1. The MA slider returned `0.3` instead of `1` after deselecting MA and clicking `MA + RSI`. The guard is restored. |
| Mutant: remove the `Composite builder` destination label   | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project ui --grep "sign-in gate names"`        | Exit 1. The `Sign in to open Composite builder` heading was not found. The label is restored.                            |

## Verification

| Command                                                                                                                                        | Exit code | Result                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project ui --grep "Composite Builder"` | 0         | 2 tests passed.                                                                                                                                                                        |
| `pnpm --filter @crypto-force/web typecheck`                                                                                                    | 0         | No error.                                                                                                                                                                              |
| `pnpm exec eslint` with the changed TypeScript files                                                                                           | 0         | No finding.                                                                                                                                                                            |
| `pnpm exec prettier --ignore-path /dev/null --check` with the changed files                                                                    | 0         | All files formatted.                                                                                                                                                                   |
| `pnpm check:docs`                                                                                                                              | 1         | 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The document baseline exception accepts this count and path. No finding is in a file of this task. |

Manual browser checks through `playwright-cli`:

- At 1440x900 and 390x844, `document.documentElement.scrollWidth` equals `clientWidth`.
- Keyboard order reaches the four supported block checkboxes, the three quick picks, both vote buttons, `Adjust weights`, and then the three sliders.
- The desktop header marks Strategy Engine as current on `/composite`.
- The console has no errors and one font-preload warning.

## Review

An independent reviewer read the change with no inherited context. The table records each finding and its resolution.

| Finding                                                                                                              | Resolution                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1: the mobile drawer did not mark Strategy Engine active on `/composite`.                                           | `tabs.ts` now owns `isTabActive`. `AppHeader` and `MobileNav` use it. The browser test opens the 390px drawer and checks `aria-current="page"`.                                                            |
| F2: a signed-out `/composite` visit fell back to `Crypto Force`.                                                     | `auth-redirect.ts` maps `composite` to `Composite builder`. The browser test checks the gate heading. A label mutant failed that test.                                                                     |
| F3: the test did not pin the initial Support / Resistance selection, the initial weights, or quick-pick replacement. | The test checks the initial selection, the `0.40 / 0.30 / 0.30` values, and that Support / Resistance becomes unchecked after `MA + RSI`.                                                                  |
| F4: the test header claimed more than the assertions checked.                                                        | The header names the Composite Builder coverage. The test checks the quick-pick labels, `Unsupported` text, Save and Backtest controls, the active tab, the mobile drawer, and the static snapshot values. |
| Follow-up: the header said `static snapshot` but the test checked only the heading.                                  | The test now checks `+0.62`, `LONG`, `Example · BTCUSDT 15m`, the scale labels, and the illustrative-only text.                                                                                            |

The second review found one low comment gap about the snapshot assertions. The test now checks those static values.

## Limits

- Save, edit, drafts, and the Backtest handoff are not implemented. Tasks 12 and 13 own them.
- The page does not compute live signals. Every signal and weight row is an example.
- The page does not call the composite HTTP endpoints. Task 12 adds those calls.
- The main workspace E2E suite was not run because its fixed port 5173 was already in use. The signed-out gate case runs in the `ui` project.
- `pnpm check:docs` did not pass. The 28 findings are existing errors outside this task, and this report does not call the document check passed.
