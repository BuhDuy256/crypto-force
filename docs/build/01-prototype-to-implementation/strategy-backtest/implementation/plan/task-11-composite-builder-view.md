# Task 11: Composite Builder view

Read this file to execute composite builder view for Phase 1b.

**Read first:**

- [Global Constraints](../README.md#global-constraints).
- `docs/design/prototype/screens/Discovery.dc.html (lines 167-235 and 250-275 and 344-365 and 400-480)`.
- `docs/conventions/code.md`.
- `docs/conventions/project-structure.md`.
- `docs/conventions/testware.md`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `apps/web/app/pages/StrategyEngine/StrategyEnginePage.tsx`.
- `.agents/skills/shadcn/SKILL.md`.
- `.agents/skills/react-best-practices/SKILL.md`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.

**Files:**

- Create: `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`.
- Create: `apps/web/app/pages/CompositeBuilder/components/CompositeBuilderForm.tsx`.
- Create: `apps/web/app/routes/composite.tsx`.
- Change: `apps/web/app/routes.ts` (workspace route list).
- Change: `apps/web/app/layouts/workspace/AppHeader.tsx` (active Strategy Engine tab).
- Change: `apps/web/e2e/strategy-backtest/states.spec.ts` (Builder UI cases).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-11-composite-builder-view.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-11-composite-builder-view.md`.

**Interfaces:**

- Export `CompositeBuilderPage(): JSX.Element` and default route component from `routes/composite.tsx`.
- Export `CompositeBuilderForm({ value, onChange }: { value: CompositeInput; onChange: (value: CompositeInput) => void }): JSX.Element`.
- Route `/composite` stays inside the workspace layout. Strategy Engine tab stays active.
- Initial selection: MA, RSI, Support / Resistance. Initial method: Weighted. Weights: 0.4, 0.3, 0.3.

**STOP when:**

- A command differs from its Expected result. The document baseline exception below is an expected result.
- A source file differs from the task description.
- The task needs an unspecified decision.
- The same step fails twice.

**Forbidden:**

- Change files outside Files.
- Delete, skip, or weaken a test or check.
- Add comments, lint-disable directives, or `@ts-expect-error` to bypass checks.
- Write temporary implementations, probes, or throwaway tests to discover expected results.
- Change expected results to match implementation output.
- Implement the engine, API server, database, or Discovery Search.
- Commit or push before verification and independent review pass.

- [ ] **Add the browser test before route or component edits**

Append inside the existing authenticated UI test setup in `states.spec.ts`.

```ts
test('Composite Builder retains prototype controls', async ({ page, context }) => {
  await stubSession(context);
  await page.route('**/api/backtests/active', (route) => route.fulfill({ json: { run: null } }));
  await page.route('**/api/strategies', (route) =>
    route.fulfill({ json: { items: [], totalCount: 0 } }),
  );
  await page.goto('/composite');
  await expect(page.getByRole('heading', { name: 'Composite builder', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^SMC/ })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /^Wyckoff/ })).toBeDisabled();
  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /^MA/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^RSI/ })).toBeChecked();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  await expect(page.getByRole('slider', { name: 'Weight for MA' })).toBeVisible();
  const ma = page.getByRole('slider', { name: 'Weight for MA', exact: true });
  await ma.focus();
  await ma.press('End');
  await expect(ma).toHaveValue('1');
  await page.getByRole('checkbox', { name: /^MA/ }).uncheck();
  await expect(page.getByRole('slider', { name: 'Weight for RSI', exact: true })).toHaveValue(
    '0.3',
  );
  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await expect(ma).toHaveValue('1');
  await expect(page.getByRole('slider', { name: 'Weight for RSI', exact: true })).toHaveValue(
    '0.3',
  );
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await expect(page.getByRole('slider')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Illustrative signal snapshot' })).toBeVisible();
});
```

Run the targeted test first. Expected: exit 1 because the Builder heading does not exist.

- [ ] **Port the Builder view from prototype markup and handlers**

Keep breadcrumb to Strategy Engine and link to Library. Keep all six block rows and prototype descriptions.
Disable SMC and Wyckoff with visible Unsupported text. Supported blocks use native checkbox labels.
Keep all three Quick picks with exact prototype labels and selections.
Keep Majority vote and Weighted buttons with aria-pressed.
Keep collapsed Adjust weights control and expanded Indicator / Weight / Signal table.
Render one slider for each selected block. Use min 0, max 1, step 0.05, and two-decimal output.
Keep weights attached to block identity when selections change. Retain deselected values in page state.
Newly selected blocks start at 0.3. Quick picks retain existing values by identity.
This default is a plan proposal to replace the prototype's fixed three-row defect.
Keep the static +0.62 LONG snapshot, BTCUSDT 15m label, scale, and illustrative-only explanation.
Do not compute live signals. Keep Save composite and Backtest now controls for lifecycle wiring.
Use existing shadcn primitives and theme tokens. Do not copy the prototype runtime or inline styles.
Check 1440px and 390px layouts through `$playwright-cli`. Check keyboard access and horizontal overflow.

- [ ] **Verification**

Run: `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project ui --grep "Composite Builder retains"`.
Expected: exit 0, 1 passed.

Run: `pnpm --filter @crypto-force/web typecheck`.
Expected: exit 0.

Run `pnpm exec prettier --ignore-path /dev/null --check` with the exact Files paths that exist after this task. Expected: exit 0.
Run `pnpm check:docs`. Expected: exit 0. Report existing unrelated failures separately. Do not suppress them.

- [ ] **Review, report, commit, and stop**

1. Invoke `$review-change`. Supply scoped check results and pre-implementation failure evidence.
2. Use a new reviewer with no inherited context. Do not edit files during review.
3. Fix findings within Files. Repeat affected checks. STOP for findings outside Files.
4. Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-11-composite-builder-view.md`. Start with a purpose sentence after H1.
5. Record changed files, commands, exit codes, failure evidence, review findings, and verification limits.
6. Mark this task Done in the implementation README. Link the report. Update the report index.
7. Mark this task's completed checkboxes. Check report formatting and document links.
8. Invoke `$commit-push`. Include only this task's reviewed files. Never force push or stage unrelated work.
9. Report the commit ID and push result in the response. Do not start the next task without user approval.

A failed push leaves delivery incomplete. Report the failure. Never claim remote delivery from a local commit alone.

## Document baseline exception

For `pnpm check:docs`, accept exit 0 with no findings.
Also accept exit 1 with exactly 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
This exception applies to every check:docs step in this task.
STOP for another count, another path, or any finding in changed files.
Record baseline failures as unresolved existing errors. Do not call the full document check passed.
