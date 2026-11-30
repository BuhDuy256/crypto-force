# Task 12: Composite save edit and drafts

Read this file to execute composite save edit and drafts for Phase 1b.

**Read first:**

- [Global Constraints](../README.md#global-constraints).
- `docs/design/prototype/screens/Discovery.dc.html (lines 167-235 and 250-275 and 344-365 and 400-480)`.
- `docs/conventions/code.md`.
- `docs/conventions/project-structure.md`.
- `docs/conventions/testware.md`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `apps/web/app/api/strategies.ts`.
- `apps/web/app/hooks/useStrategies.ts`.
- `apps/web/app/utils/strategy-draft.ts`.
- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`.
- `apps/web/e2e/strategy-backtest/flows.spec.ts`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.

**Files:**

- Change: `apps/web/app/api/strategies.ts` (composite request functions).
- Change: `apps/web/app/hooks/useStrategies.ts` (composite mutations).
- Create: `apps/web/app/utils/composite-draft.ts`.
- Create: `apps/web/app/utils/composite-draft.test.ts`.
- Change: `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx` (save, edit, recovery, dialogs).
- Change: `apps/web/e2e/strategy-backtest/flows.spec.ts` (save and draft cases).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-12-composite-save-edit-and-drafts.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-12-composite-save-edit-and-drafts.md`.

**Interfaces:**

- `createComposite(input: CompositeInput): Promise<StrategyLibraryItem>` uses POST `/api/composites`.
- `updateComposite(id: string, input: CompositeInput): Promise<StrategyLibraryItem>` uses PATCH `/api/composites/:id`.
- `useCreateComposite()` and `useUpdateComposite()` invalidate `strategyKeys.all` after success.
- `CompositeDraftSnapshot = { editId: string | null; blocks: CompositeInput['blocks']; voteMethod: CompositeInput['voteMethod']; weights: number[]; savedAt: string }`.
- `readCompositeDraft(storage: Pick<Storage, 'getItem'>, ownerId: string): CompositeDraftSnapshot | null`.
- `writeCompositeDraft(storage: Pick<Storage, 'setItem'>, ownerId: string, draft: CompositeDraftSnapshot): void`.
- `clearCompositeDraft(storage: Pick<Storage, 'removeItem'>, ownerId: string): void`.
- Key: `cf.draftComposite:${ownerId}`. Read the session user through `useRouteLoaderData` for `routes/workspace-layout`. Do not use email.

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

- [ ] **Write draft tests before helper implementation**

```ts
import { expect, test } from 'vitest';
import { readCompositeDraft, writeCompositeDraft, clearCompositeDraft } from './composite-draft';

test('isolates composite drafts by owner and clears discarded drafts', () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const draft = {
    editId: null,
    blocks: ['MA', 'RSI'] as ('MA' | 'RSI')[],
    voteMethod: 'weighted' as const,
    weights: [0, 0],
    savedAt: '10:42',
  };
  writeCompositeDraft(storage, 'a', draft);
  expect(readCompositeDraft(storage, 'a')).toEqual(draft);
  expect(readCompositeDraft(storage, 'b')).toBeNull();
  clearCompositeDraft(storage, 'a');
  expect(readCompositeDraft(storage, 'a')).toBeNull();
  data.set('cf.draftComposite:a', '{');
  expect(readCompositeDraft(storage, 'a')).toBeNull();
});
```

Run first. Expected: exit 1 with unresolved `./composite-draft` import.
Draft validation accepts incomplete selections and zero total. Save validation remains stricter.

- [ ] **Connect lifecycle without changing prototype interactions**

Read `?edit=<id>` from the existing library query. Show loading, Retry, missing ID, and wrong-kind errors.
Do not replace a missing edit target with a new composite. Disable save until loading succeeds.
Load saved blocks, method, and weights. Capture the baseline before recovery.
Recover only drafts with matching owner and editId. Keep hides the notice without clearing changes.
Discard draft resets the baseline and clears storage. Invalid storage counts as no draft.
Catch unavailable storage at the UI boundary. The form must remain usable.
Persist dirty block/method/weight state after each change. Reverting to baseline clears storage.
Keep clean Stop editing as a Library link. Dirty Stop editing opens the prototype discard dialog.
Keep editing and Escape close the dialog. Discard changes clears the draft and returns to Library.
Use the existing AlertDialog primitives for focus restoration and keyboard behavior.
Save requires two supported blocks. Weighted zero total shows an error and sends no request.
Show Saving state and prevent double submission. On error retain fields and draft for Retry.
On success use the returned item as the baseline. Replace the URL with its edit ID.
Clear the owner draft. Show saved toast with Backtest it action. Keep version and immutable-run notice.

Add browser cases before lifecycle edits with the existing MSW session setup.

| Case                                          | Fixed expected result                       |
| --------------------------------------------- | ------------------------------------------- |
| Save default selection twice without changes  | One new item, second save updates that item |
| Save MA + RSI, then save another new MA + RSI | Names MA + RSI and MA + RSI 2               |
| Edit saved composite and save                 | Same ID/name, patch version increments      |
| Dirty edit, Stop editing, Keep editing        | Dialog closes, values remain                |
| Dirty edit, Stop editing, Discard changes     | Library opens, saved item unchanged         |
| Change method, reload, Keep                   | Recovery notice, changed method retained    |
| Reload, Discard draft                         | Initial or saved baseline restored          |
| Weighted zero weights                         | Error, no POST or PATCH                     |
| Save HTTP 500                                 | Error visible, selection and draft retained |
| Unknown edit ID                               | Error, no create request                    |

Keep all browser tests. Run them before edits and record failures on missing lifecycle behavior.

- [ ] **Verification**

Run: `pnpm --filter @crypto-force/web test -- app/utils/composite-draft.test.ts`.
Expected: exit 0, draft test passed.

Run: `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite"`.
Expected: exit 0, all composite lifecycle cases passed. Use lowercase composite in each new test name.

Run: `pnpm --filter @crypto-force/web typecheck`.
Expected: exit 0.

Run `pnpm exec prettier --ignore-path /dev/null --check` with the exact Files paths that exist after this task. Expected: exit 0.
Run `pnpm check:docs`. Expected: exit 0. Report existing unrelated failures separately. Do not suppress them.

- [ ] **Review, report, commit, and stop**

1. Invoke `$review-change`. Supply scoped check results and pre-implementation failure evidence.
2. Use a new reviewer with no inherited context. Do not edit files during review.
3. Fix findings within Files. Repeat affected checks. STOP for findings outside Files.
4. Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-12-composite-save-edit-and-drafts.md`. Start with a purpose sentence after H1.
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

## Required edit-context test

Add this permanent test before recovery code changes. Run it with the composite browser cases.

```ts
test('composite draft from another edit context is ignored', async ({ page, context }) => {
  await stubSession(context);
  await page.addInitScript(() => {
    localStorage.setItem(
      'cf.draftComposite:strategy-user',
      JSON.stringify({
        editId: 'cp-other',
        blocks: ['MA', 'RSI'],
        voteMethod: 'majority',
        weights: [0.4, 0.3],
        savedAt: '10:42',
      }),
    );
  });
  await openMocked(page, '/composite');
  await expect(page.getByRole('button', { name: 'Weighted', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Discard draft', exact: true })).toHaveCount(0);
});
```

Expected before implementation: the Weighted control is absent. Expected after implementation: all three assertions pass.
