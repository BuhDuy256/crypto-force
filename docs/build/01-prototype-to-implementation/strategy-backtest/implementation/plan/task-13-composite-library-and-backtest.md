# Task 13: Composite Library and Backtest integration

Read this file to execute composite library and backtest integration for Phase 1b.

**Read first:**

- [Global Constraints](../README.md#global-constraints).
- `docs/design/prototype/screens/Discovery.dc.html (lines 167-235 and 250-275 and 344-365 and 400-480)`.
- `docs/conventions/code.md`.
- `docs/conventions/project-structure.md`.
- `docs/conventions/testware.md`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `apps/web/app/pages/StrategyLibrary/StrategyLibraryPage.tsx`.
- `apps/web/app/pages/StrategyLibrary/components/StrategyDetailDrawer.tsx`.
- `apps/web/app/pages/Backtest/BacktestPage.tsx (lines 30-95 and 150-190)`.
- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`.
- `apps/web/e2e/strategy-backtest/flows.spec.ts`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.

**Files:**

- Change: `apps/web/app/pages/StrategyLibrary/StrategyLibraryPage.tsx` (composite links and empty copy).
- Change: `apps/web/app/pages/StrategyLibrary/components/StrategyDetailDrawer.tsx` (edit link).
- Change: `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx` (Backtest now and saved action).
- Change: `apps/web/e2e/strategy-backtest/flows.spec.ts` (handoff tests).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-13-composite-library-and-backtest.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-13-composite-library-and-backtest.md`.

**Interfaces:**

- Saved handoff: `/backtest?strategy=<encoded-id>` with route state `{ from: 'your library' }`.
- Current-settings handoff: `/backtest` with state `{ from: 'the Composite builder (current settings)', strategyName: string, unsavedRules: string[] }`.
- Reuse BacktestRouteState and its existing unsavedRules path. Do not add a shared backtest contract in this phase.
- Rules use current blocks and method. Normalize Weighted weights before formatting.
- Current-settings handoff always omits the strategy query, including during edit. This prevents saved rules from overriding dirty settings.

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

- [ ] **Write integration assertions before link and handoff edits**

Append inside the existing authenticated MSW test setup.

```ts
test('composite creation is reachable from Library', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/library');
  await page.getByRole('link', { name: 'New composite', exact: true }).click();
  await expect(page).toHaveURL(/\/composite$/);
  await expect(page.getByRole('heading', { name: 'Composite builder', exact: true })).toBeVisible();
});
```

Run first. Expected: exit 1 because New composite currently navigates to Discovery.

- [ ] **Connect Library entry points and current-settings Backtest**

Replace New composite and empty-state Build a composite links with `/composite`.
Replace both row and drawer composite edit links with `/composite?edit=<encoded-id>`.
Change Library empty copy to name Composite builder instead of Discovery.
Keep Library filters, drawer blocks, weights, duplicate, rename, delete, restore, and Realtime source selection.
Backtest now checks the same selection as Save. Do not persist or silently save the item.
For dirty edits send current rules through unsavedRules and retain the browser draft.
For new composites use the auto name. For edits retain the saved item name.
Saved toast Backtest it uses the saved-ID handoff.

Add and retain browser tests for this table before handoff edits.

| Case                                                    | Fixed expected result                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Library composite row Edit                              | Builder opens with matching edit ID and values                                                                                  |
| Library drawer Edit in Composite builder                | Same edit route                                                                                                                 |
| New MA + RSI, Majority, Backtest now                    | Backtest setup names MA + RSI, no item created                                                                                  |
| Edit weighted saved item, switch Majority, Backtest now | Request has strategyId null. Its unsavedRules contains the exact Majority rule from compositeRules in Discovery.dc.html:344-350 |
| Saved toast Backtest it                                 | Backtest setup selects returned item ID                                                                                         |
| Backtest now with one block or zero Weighted total      | Error, stays on Builder                                                                                                         |
| Duplicate composite then edit duplicate                 | Copy values match, original remains unchanged                                                                                   |

Intercept the create-backtest request to assert the actual payload. Do not infer the payload from the URL.
Check handoff and return-to-edit through `$playwright-cli` on desktop and mobile.

- [ ] **Verification**

Run: `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite"`.
Expected: exit 0, all composite handoff cases passed.

Run: `pnpm --filter @crypto-force/web typecheck`.
Expected: exit 0.

Run: `pnpm --filter @crypto-force/web build`.
Expected: exit 0.

Run `pnpm exec prettier --ignore-path /dev/null --check` with the exact Files paths that exist after this task. Expected: exit 0.
Run `pnpm check:docs`. Expected: exit 0. Report existing unrelated failures separately. Do not suppress them.

- [ ] **Review, report, commit, and stop**

1. Invoke `$review-change`. Supply scoped check results and pre-implementation failure evidence.
2. Use a new reviewer with no inherited context. Do not edit files during review.
3. Fix findings within Files. Repeat affected checks. STOP for findings outside Files.
4. Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-13-composite-library-and-backtest.md`. Start with a purpose sentence after H1.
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
