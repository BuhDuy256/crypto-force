# Task 13 Report: Composite Library and Backtest integration

Read this file to see what Task 13 changed, which checks ran, and what the checks do not cover.

## Files changed

- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx`: adds Backtest now, the current rules and name handoff, weight normalization, the saved-ID toast state, and a cleared selection alert on Save.
- `apps/web/app/pages/StrategyLibrary/StrategyLibraryPage.tsx`: sends New composite and Build a composite to `/composite`, sends composite row Edit to `/composite?edit=<id>`, and names Composite builder in the empty copy.
- `apps/web/app/pages/StrategyLibrary/components/StrategyDetailDrawer.tsx`: sends composite Edit to `/composite?edit=<id>`.
- `apps/web/e2e/strategy-backtest/flows.spec.ts`: eight composite library and handoff cases, a create-backtest payload capture, and the double fault evidence in the file header.
- `CHANGELOG.md`: merges the Composite Builder entry with the Library and Backtest handoff.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`: Task 13 is Done and links this report.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-13-composite-library-and-backtest.md`: completed steps are checked.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`: report index row.
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-13-composite-library-and-backtest.md`: this report.

## Behavior

- Library: New composite and the empty-state Build a composite open `/composite`. Composite row and drawer Edit open `/composite?edit=<encoded-id>`. The empty copy names Composite builder.
- Backtest now checks at least two blocks and a Weighted total above zero. It then opens `/backtest` with state `{ from: 'the Composite builder (current settings)', strategyName, unsavedRules }`. It sends no strategy query, writes nothing, and keeps the browser draft.
- Rules come from the current blocks and vote method. Weighted weights are normalized before formatting. The text matches the prototype `compositeRules`.
- A new composite uses the auto name from short block labels. An edit keeps the saved item name.
- The saved toast Backtest it opens `/backtest?strategy=<encoded-id>` with state `{ from: 'your library' }`. Backtest selects the returned item.
- The one-block and zero-total errors keep the user on the builder. Save clears an earlier selection alert before its own validation.

## Decisions the plan did not fix

- The one-block Backtest now sentence `Pick at least two building blocks.` is an agent proposal. The task only requires an error. Save keeps its longer prototype sentence. The browser case checks an alert with `building blocks`, not the full sentence.
- The page repeats the mock's short block labels, `compositeRules`, and weight normalization because the task Files list excludes `apps/web/mocks/strategy.handlers.ts` and no shared helper exists in scope. The report records this as a two-source limitation.
- The saved toast route state changed from `Composite builder` to `your library` to match the task Interfaces and the prototype `actionsCfg`.
- The duplicate case waits for the drawer Edit href to point at the copy. The trace shows a React Router transition: the URL changes to the copy first, while the parent still renders the original item for a short window. The test waits for the parent. The product transient remains.
- The tests that prove saved values save a weight change and a Majority vote first, so the reopened form differs from `initialForm()`.

## Failure evidence

| Step                                             | Command                                                                                                                                                       | Result                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Reachability test before product edits           | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite creation is reachable"` | Exit 1. New composite opened `http://localhost:5186/discovery`.                                                        |
| Composite edit href mutant (`/discovery`)        | Same command with `--grep "composite (row edit\|drawer edit\|duplicate edit)"`                                                                                | Exit 1. Three tests saw `/discovery` or an href `/discovery`.                                                          |
| Removed Backtest now selection checks            | Same command with `--grep "Backtest now rejects"`                                                                                                             | Exit 1. No alert with `building blocks`.                                                                               |
| Removed `unsavedRules` from the handoff          | Same command with `--grep "current settings send no strategy id"`                                                                                             | Exit 1. The unsaved handoff note was absent.                                                                           |
| Changed the majority decision text               | Same command with `--grep "current settings send no strategy id"`                                                                                             | Exit 1. Captured `unsavedRules` lacked `; ties hold`.                                                                  |
| Saved toast without the strategy query           | Same command with `--grep "saved toast hands"`                                                                                                                | Exit 1. URL was `/backtest`.                                                                                           |
| Persist a composite during Backtest now          | Same command with `--grep "new settings hand off"`                                                                                                            | Exit 1. Composite writes were 1, expected 0.                                                                           |
| Weighted normalization removed                   | Same command with `--grep "weighted current settings normalize"`                                                                                              | Exit 1. Captured `(1.00 / 1.00 / 0.50)`, expected `(0.40 / 0.40 / 0.20)`.                                              |
| Draft cleared before Backtest now                | Same command with `--grep "current settings send no strategy id"`                                                                                             | Exit 1. Recovery notice absent after go-back.                                                                          |
| `formFromItem` ignored saved weights             | Same command with `--grep "row edit opens"`                                                                                                                   | Exit 1. Weight label `(0.40 / 0.30 / 0.30)`, expected `(0.45 / 0.27 / 0.27)`.                                          |
| Handoff always used the auto name                | Same command with `--grep "current settings send no strategy id"`                                                                                             | Exit 1. Note `Loaded Edited composite ...` absent.                                                                     |
| Saved toast state changed to `Composite builder` | Same command with `--grep "saved toast hands"`                                                                                                                | Exit 1. `window.history.state.usr.from` was `Composite builder`.                                                       |
| `formFromItem` forced Weighted                   | Same command with `--grep "composite (row edit\|duplicate edit)"`                                                                                             | Exit 1. `Majority vote` had `aria-pressed=false`.                                                                      |
| First full-suite run of the duplicate case       | `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw`                                          | Exit 1 once. The click used the original Edit href during the router transition. The test now waits for the copy href. |

## Verification

| Command                                                                                                                                 | Exit code | Result                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep "composite"` | 0         | 22 tests passed.                                                                                                                                                                                                      |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw`                    | 0         | 25 tests passed. The three existing Strategy Engine, Library, and Backtest cases still pass.                                                                                                                          |
| `pnpm --filter @crypto-force/web typecheck`                                                                                             | 0         | No error.                                                                                                                                                                                                             |
| `pnpm --filter @crypto-force/web build`                                                                                                 | 0         | Client and SSR builds finished.                                                                                                                                                                                       |
| `pnpm exec eslint` with the four changed TypeScript files                                                                               | 0         | No finding.                                                                                                                                                                                                           |
| `pnpm exec prettier --ignore-path /dev/null --check` with the Files paths                                                               | 0         | All files formatted.                                                                                                                                                                                                  |
| `pnpm check:docs`                                                                                                                       | 1         | 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The baseline exception applies. The check did not pass.                                                                           |
| `$playwright-cli` at 1366x768 and 390x844                                                                                               | —         | Library New composite opened the builder. Row Edit opened `?edit=cp-ma-rsi-sr`. Backtest now loaded the current settings as unsaved. Go-back restored the draft and Majority. Both widths had no horizontal overflow. |

## Review

An independent reviewer read the change with no inherited context. Two later passes checked the fixes. The table records each finding and its resolution.

| Finding                                                          | Resolution                                                                                                                                          |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1: the saved toast test took the expected id from the URL.      | The test checks the visible option text and the note. A history state assertion checks `{ from: 'your library' }`. A state mutant failed the test.  |
| F2: the row edit test only checked default values.               | The test saves MA weight 0.50 and Majority, then reopens. It checks v1.0.2, Majority, and normalized weights. Weight and vote mutants failed.       |
| F3: the duplicate values matched the defaults.                   | The test saves weight 0.50 and Majority before Duplicate. The copy checks Majority and normalized weights. The original keeps Support and Majority. |
| F4: the current-settings case did not check writes or the draft. | The test counts zero composite writes and checks the recovery notice and Majority after go-back. A draft-clear mutant failed.                       |
| F5: the capture double had no header fault.                      | The header names the majority-rule mutant that failed on the captured payload.                                                                      |
| F6: the one-block sentence had no source.                        | The test asserts an alert with `building blocks` and the builder URL. The sentence is recorded as an agent proposal.                                |
| F7: the test used the internal `library:<id>` option key.        | The test uses the visible option text.                                                                                                              |
| F8: a failed Save kept an earlier selection alert.               | `handleSave` clears `saveError` before validation.                                                                                                  |
| F9: the page repeats rule and name logic from the mock.          | Recorded as a limitation. The task Files list excludes the mock and no shared helper exists.                                                        |
| F10: the duplicate drawer has a router transient.                | Recorded as a limitation. The test waits for the copy href.                                                                                         |
| F11: most tests were written after the product edits.            | Recorded as a deviation. Only the reachability test ran before the edits. The other seven use mutants as failure evidence.                          |
| F12: the saved vote method still matched the default.            | Row edit and duplicate save Majority after the weight save. A `formFromItem` vote mutant failed both tests.                                         |
| F13: the note fallback hid a missing `from` state.               | The saved-toast test reads `window.history.state.usr`. A `Composite builder` state mutant failed.                                                   |

## Limits

- All requests use MSW. The mock library state lasts for the page worker session, and a full document load resets it. This task does not test the real API, database, or worker.
- The page and the mock keep separate rule and name formatting. A later change to one does not change the other.
- The duplicate drawer has a short React Router transition where the URL names the copy and the parent still renders the original item. The test waits for the copy href. No product fix is in this task.
- Only the reachability case ran before the product edits. The other seven browser cases ran after the edits and use mutants for failure evidence.

The phase-exit review later fixed the copy-drawer transition. See the [Task 14 report](task-14-composite-use-cases-and-exit.md) for failure evidence and verification.

- The one-block Backtest now sentence is an agent proposal. Save still uses the longer prototype sentence.
- `pnpm check:docs` did not pass. The 28 findings are existing errors outside this task, and this report does not call the document check passed.
