# Task 12 Report: Composite save, edit, and drafts

Read this file to see what Task 12 changed, which checks ran, and what the checks do not cover.

## Files changed

- `apps/web/app/api/strategies.ts`: adds `createComposite` and `updateComposite` with the shared composite contract.
- `apps/web/app/hooks/useStrategies.ts`: adds `useCreateComposite`, `useUpdateComposite`, and `useCompositeDraftSync`.
- `apps/web/app/utils/composite-draft.ts`: new owner-specific draft reader, writer, clearer, and dirty check.
- `apps/web/app/utils/composite-draft.test.ts`: new draft storage test.
- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`: save, edit, recovery, discard dialog, loading and error states.
- `apps/web/e2e/strategy-backtest/flows.spec.ts`: thirteen composite lifecycle cases.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`: Task 12 is Done and links this report.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-12-composite-save-edit-and-drafts.md`: completed steps are checked.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`: new report index row.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-12-composite-save-edit-and-drafts.md`: this report.

## Behavior

- `/composite?edit=<id>` reads the saved item from the existing library query. The page shows a loading card while the query runs. A missing item, a list error, or an item of another kind shows an error card with Retry and disabled actions. The page never starts a new composite in this state.
- The saved blocks, vote method, and weights become the baseline. A matching owner draft with the same edit context overlays that baseline. A draft for another edit context is ignored. Invalid or blocked storage counts as no draft.
- The recovery notice shows the stored time. Keep hides the notice and keeps the changes. Discard draft restores the baseline, clears storage, and shows `Draft discarded.`
- Each change stores the draft while the form differs from the baseline. A form equal to the baseline clears the stored draft. Storage errors do not block the form.
- A clean edit shows Stop editing as a Library link. A dirty edit opens the discard dialog. Keep editing and Escape close the dialog. Discard changes clears the draft and opens Library.
- Save needs at least two blocks. A weighted composite with a zero total shows an error and sends no request. The button shows `Saving…` and blocks a second submit. A failed save keeps the form and the draft.
- A successful save uses the returned item as the baseline. A new composite replaces the URL with its edit ID. The owner draft is cleared. The toast names the result and offers `Backtest it`.
- The edit banner keeps the version and the immutable-run notice.

## Decisions the plan did not fix

- The error sentences are agent proposals: `That composite is no longer in your library.` for a missing edit target and `That library item is not a composite.` for a wrong kind. The browser cases assert these sentences. The mock handler uses the first sentence for its own 404.
- The zero-total message is the shared contract message: `Weighted vote needs a weight above zero.` The page shows it inline with `role="alert"`.
- The repository has no `apps/web/app/components/ui/alert-dialog.tsx`. The task Files list does not allow a new UI primitive file. The page uses the existing Task 2 `Dialog` primitives with `role="alertdialog"` and no close button. Radix supplies focus restoration, Escape, and focus trapping. This deviates from task line 112.
- The second-name browser case moves to `/composite` with `history.pushState` and a `popstate` event. A full page load resets the mock library, so two creates cannot share the naming state across documents.
- A missing edit target shows an error card instead of a disabled form. The Save action is absent, so the page cannot create a new composite from that state.

## Failure evidence

| Step                                                         | Command                                                                                                                                               | Result                                                                                                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Draft test before the helper                                 | `pnpm --filter @crypto-force/web test -- app/utils/composite-draft.test.ts`                                                                           | Exit 1. `Cannot find module './composite-draft' imported from ...composite-draft.test.ts`.                                                 |
| Browser cases before the lifecycle code                      | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite"`               | Exit 1. 11 failed, 1 passed. The 11 were save, edit, draft, and error assertions on behavior that did not exist.                           |
| Required edit-context case before the lifecycle code         | Same command with `--grep "composite draft from another edit context"`                                                                                | Passed before the code. Task 11 already built the Weighted control, so the plan sentence "the Weighted control is absent" did not apply.   |
| Mutant: recovery guard ignores the edit context              | Same command with `--grep "another edit context"`                                                                                                     | Exit 1. `toHaveAttribute('aria-pressed', 'true')` failed after 18.5s. The guard is restored.                                               |
| Mutant: draft sync does not stop while the form is not ready | Same command with `--grep "keeps a stored draft"`                                                                                                     | Exit 1. The localStorage assertion failed after 11.2s. The `!enabled` guard is restored.                                                   |
| Mutant: save-failure stub points at another path             | Same command with `--grep "selection and draft when the save fails"`                                                                                  | Exit 1. `The composite could not be saved.` was not found after 20.1s. The path is restored.                                               |
| Mutant: no-op draft write                                    | `pnpm --filter @crypto-force/web test -- app/utils/composite-draft.test.ts`                                                                           | Exit 1. `expected null to deeply equal { editId: null, … }`. The write is restored.                                                        |
| Mutant: draft read ignores the owner                         | Same command                                                                                                                                          | Exit 1. `expected { editId: null, … } to be null`. The owner key is restored.                                                              |
| Mutant: draft schema without duplicate and length checks     | Same command                                                                                                                                          | Exit 1. `expected { editId: null, … } to be null` on the duplicate payload. The checks are restored.                                       |
| First run of the second-name case with a full page load      | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite adds a number"` | Exit 1. `Composite MA + RSI 2 saved to your library.` was not found after 25.4s. The same-document navigation replaced the full page load. |

## Verification

| Command                                                                                                                                 | Exit code | Result                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @crypto-force/web test -- app/utils/composite-draft.test.ts`                                                             | 0         | 1 test passed.                                                                                                                                                                         |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite"` | 0         | 13 tests passed.                                                                                                                                                                       |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw`                    | 0         | 16 tests passed. The three existing Strategy Engine, Library, and Backtest cases still pass.                                                                                           |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project ui --grep "Composite"`  | 0         | 2 tests passed.                                                                                                                                                                        |
| `pnpm --filter @crypto-force/web typecheck`                                                                                             | 0         | No error.                                                                                                                                                                              |
| `pnpm exec eslint` with the six changed TypeScript files                                                                                | 0         | No finding.                                                                                                                                                                            |
| `pnpm exec prettier --ignore-path /dev/null --check` with the changed files in Files                                                    | 0         | All files formatted.                                                                                                                                                                   |
| `pnpm check:docs`                                                                                                                       | 1         | 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The document baseline exception accepts this count and path. No finding is in a file of this task. |

## Review

An independent reviewer read the change with no inherited context. A second pass checked the fixes. The table records each finding and its resolution.

| Finding                                                                                   | Resolution                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1: the draft sync cleared storage while the edit target was not ready.                   | The sync hook now returns early when the form is not ready. The new stored-draft case fails a list load, checks the draft survives, allows Retry, and checks recovery. A mutant of the guard failed. |
| F2: the required edit-context case had no failure evidence.                               | A mutant that ignored the edit context made the case fail. The result is in the failure evidence table.                                                                                              |
| F3: the doubles had no fault evidence.                                                    | The test file header names each double. Test 1 proves the write counter with one POST and one PATCH. The save-failure stub and the unit-test storage fake each failed once as a mutant.              |
| F4: the header overstated the pre-implementation failures.                                | The header now says 11 of 12 failed and names the edit-context exception.                                                                                                                            |
| F5: the missing and wrong-kind error sentences came from the implementation.              | Recorded above as agent decisions. The assertions check the visible sentences.                                                                                                                       |
| F6: a failed background refetch hid a loaded edit form.                                   | `editError` now checks the loaded item first. Retry gaps count as loading. No browser case covers this branch.                                                                                       |
| F7: the prototype `Draft discarded.` toast was missing.                                   | The page shows the toast. The discard case asserts it.                                                                                                                                               |
| F8: the draft schema accepted duplicate blocks and mismatched weights.                    | A `superRefine` rejects both. The unit test checks both payloads, and a schema mutant failed.                                                                                                        |
| F9: the page used `Dialog` with `role="alertdialog"` instead of an AlertDialog primitive. | Recorded above as a deviation. The task Files list allows no new primitive file, and Radix gives the focus and Escape behavior.                                                                      |
| Second pass: the list-load stub was not named in the header.                              | Added to the header.                                                                                                                                                                                 |
| Second pass: F5 and F9 needed a report entry.                                             | Recorded in this report.                                                                                                                                                                             |
| Second pass: the background-refetch branch has no browser case.                           | Kept as a limit. The branch needs a cached item plus a failing refetch.                                                                                                                              |

## Limits

- The mock library keeps its state only for the page worker session. A full document load resets it. The naming case uses same-document navigation, so it does not claim durable library persistence.
- All requests use MSW. This task does not test a real API server or database.
- The background-refetch error branch has no browser case. It has no product mutant behind it; the order change is small and the existing list-error case covers the empty-cache state.
- Drafts live in the browser of one owner. Sign-out cleanup and active-run warnings remain Phase 5.

The phase-exit review found that a clean form could remove a draft from another edit context. See the [Task 14 report](task-14-composite-use-cases-and-exit.md) for the fix and regression evidence.

- `pnpm check:docs` did not pass. The 28 findings are existing errors outside this task, and this report does not call the document check passed.
