# Task 14 Report: Composite use cases and phase exit

Read this file to see the review of Tasks 10 to 13, the fixes, and the evidence for the Phase 1b exit.

## Scope and sources

The product owner requested a review of Tasks 10 to 13, fixes, Task 14 execution, and Phase 1b closure on 2026-11-30.
That request permits the two code fixes outside the original Task 14 file list.
The task does not start Phase 1c or Phase 2.

Reviewed commits: `a36bc4a`, `fe841fe`, `e4d5009`, and `7ce0469`.
Prototype sources: Discovery and Library at commit `0828ee6`. The prior Strategy Engine UC version is `341f9cb`.
The review used the plan, all four task reports, the prototype source matrix, and the implementation diff.
Use cases describe observable behavior. They do not claim engine execution or permanent Library storage.

## Review and fixes

An independent reviewer read Tasks 10 to 13 without inherited context.
The first review found two medium defects. The exit review found two additional medium defects and two low documentation findings.

| Finding                                                                   | Fix                                                                                       | Failure before the fix                                                                        |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| A clean Builder form removed a draft from another edit context.           | Draft sync removes only a draft with the current edit context.                            | The recovery notice was absent after Edit, Library, New composite, Library, and Edit.         |
| Duplicate showed the copy name while actions still targeted the original. | The drawer uses the returned copy for its content and actions while navigation completes. | With navigation held at the auth boundary, Edit linked to `cp-ma-rsi-sr` under the copy name. |
| Save removed a draft from another edit context.                           | The draft removal API requires a matching edit context at every call.                     | The recovery notice was absent after saving the new default composite.                        |
| MA first selected in Edit started at 0.40.                                | Unselected blocks start at 0.30. New-form defaults stay separate.                         | The slider returned 0.40 instead of 0.30 after editing RSI and Bollinger.                     |

The two permanent browser cases ran before product edits. Both failed on these defects.
After the fixes, both passed in the same filtered command.
The navigation gate uses the existing auth HTTP double. It has no fixed delay.
The draft case uses ordinary navigation and the MSW Library in one document.

Command: `pnpm --filter @crypto-force/web exec playwright test --config playwright.strategy-backtest.config.ts --project msw --grep 'keeps an edit draft|duplicate actions target'`.
Before: exit 1, two failures. After: exit 0, two passes.

The fixes use state ownership and behavioral tests. Generic lint cannot determine the item or draft context that each action requires.
No Lesson Learned or global instruction changed.

The exit review found two missing branches: Save removed another edit draft, and MA started at 0.40 in an edit context without MA.
The draft removal API now requires an edit context. Both the sync hook and Save use that API.
This prevents an owner-only call from removing another context's draft.
Unselected blocks start at 0.30. The new-form default still gives selected MA a weight of 0.40.
The hook comments now describe their own behavior. Separate rule rows describe identity, name, version, draft removal, and the saved toast.

Additional failure evidence:

- The Save-context browser case failed because the recovery notice was absent after saving a new default composite.
- The draft utility case failed because removing another context returned null instead of the retained draft.
- The MA case first failed because the test did not open the collapsed weight table. That run does not prove the product defect.
- After adding the missing click, the MA case failed with actual weight 0.40 and expected weight 0.30.

Commands: `pnpm --filter @crypto-force/web test -- app/utils/composite-draft.test.ts` and the browser command with `--grep 'save keeps a draft|first MA selection'`.
The MA-only red run used `--grep 'first MA selection'`. Each red command exited 1.

## Prototype matrix audit

| Prototype source                             | Use case coverage                                                                                                         | Evidence or approved exclusion                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery block rows, Quick picks, voting    | Supported blocks, defaults, Quick picks, vote controls (SE-57 to SE-63)                                                   | [Task 11](task-11-composite-builder-view.md): UI cases and desktop/mobile browser checks.                                                     |
| Discovery weights                            | Weight identity and new-block weight (SE-64, SE-65). Normalization stays in Backtest (BT-66, BT-100).                     | [Task 10](task-10-composite-contracts-and-stubs.md): HTTP/schema cases. [Task 11](task-11-composite-builder-view.md): retained-weight mutant. |
| Discovery illustrative snapshot              | Static snapshot (SE-66)                                                                                                   | [Task 11](task-11-composite-builder-view.md): snapshot values, labels, and scale assertions. No signal calculation.                           |
| Discovery save and actionsCfg                | Minimum blocks, busy state, names, versions, saved action (SE-67 to SE-72, SE-82, SE-83, SE-88 to SE-91)                  | [Task 10](task-10-composite-contracts-and-stubs.md) HTTP cases and [Task 12](task-12-composite-save-edit-and-drafts.md) lifecycle cases.      |
| Discovery constructor and componentDidUpdate | Draft storage, recovery, Keep, discard, edit context (SE-73 to SE-76, SE-81). Account isolation remains required (SE-54). | [Task 12](task-12-composite-save-edit-and-drafts.md) draft tests. This review adds the unchanged-context regression.                          |
| Discovery stopEditKey and dialog             | Clean exit, dirty confirmation, Escape, Keep editing, discard (SE-77 to SE-80)                                            | [Task 12](task-12-composite-save-edit-and-drafts.md): browser lifecycle cases.                                                                |
| Discovery handoff                            | Saved item and current settings handoff (BT-101 to BT-104)                                                                | [Task 13](task-13-composite-library-and-backtest.md): captured request checks, zero writes, and retained draft.                               |
| Library composite links and drawer           | Builder entry and edit triggers. Existing copy-drawer rule remains unchanged (SL-21).                                     | [Task 13](task-13-composite-library-and-backtest.md): row and drawer edit cases. This review fixes action targets during Duplicate.           |
| Discovery Search and leaderboard             | Outside Phase 1b                                                                                                          | Approved exclusion in the implementation plan.                                                                                                |

## Use cases and decisions

`strategy-engine.md` adds Composite Builder to the scope, actor map, flows, and rule tables.
New rules use the existing SE prefix. Existing IDs keep their meaning.
`backtest.md` adds saved-item and unsaved-settings handoff rules.
`docs/UCs/README.md` includes Composite Builder under Strategy Engine.

Prototype-derived behavior stays `Inferred`. Supported and unsupported block scope stays `Confirmed` from the approved plan.
Weight identity, a new block weight of 0.30, load errors, save errors, and handoff validation remain Proposed.
The 0.30 proposal follows prototype defaults for RSI and Support / Resistance. It replaces fixed weight rows.
These proposals do not become approved requirements because their tests pass.
The Phase 1b exit closes the stub UI scope. It does not approve Proposed domain rules.

The added rules are SE-57 to SE-85, SE-88 to SE-91, and BT-101 to BT-104.
The new gap entries are SE-86 and SE-87.
Preserving another edit draft on Save stays `Proposed` (SE-91). It prevents unrelated draft loss and narrows the prototype's owner-wide removal.
The independent requirements baseline uses WCAG 2.2, SC 3.3.1 (A), 3.3.3 (AA), and 4.1.3 (AA).
Error identification has rule coverage. Full screen-reader verification remains in Phase 1c.

Account draft isolation and Sign out rules stay intact.
Phase 1b does not check Sign out cleanup, expiry, or login with another real account.
The engine, backend, database, worker, Discovery embedding, and stored notifications remain outside this phase.

## Changed files

- Web: `useStrategies.ts`, `CompositeBuilderPage.tsx`, `StrategyDetailDrawer.tsx`, `composite-draft.ts`, `composite-draft.test.ts`, and `flows.spec.ts`.
- Use cases: `docs/UCs/strategy-engine.md`, `backtest.md`, and the index.
- Tracking: the implementation README, Task 14 checklist, report index, and this report.
- Earlier reports: Task 12 and Task 13 link to the phase-exit fixes.
- Changelog: the reviewed Composite corrections.

## Verification

| Check                                        | Result                                   |
| -------------------------------------------- | ---------------------------------------- |
| Shared composite schema tests                | Exit 0. Two tests passed.                |
| Web mock HTTP and draft utility tests        | Exit 0. Twelve tests passed.             |
| Existing browser suite before fixes          | Exit 0. Thirty tests passed.             |
| New regression cases before fixes            | Exit 1. Both defects reproduced.         |
| New regression cases after fixes             | Exit 0. Two tests passed.                |
| Web typecheck and production build           | Exit 0. Client and SSR builds completed. |
| ESLint on the three changed TypeScript files | Exit 0. No finding.                      |
| Vietnamese STE lint on the three UC files    | Exit 0. No finding.                      |

The initial shell could not access Node.js through the sandbox PATH.
The intermediate browser suite after the first fixes passed: exit 0, 32 tests, with five UI cases and 27 MSW cases.
The final ESLint scope contains all six changed TypeScript files and passes with exit 0.
The final web typecheck and production build pass with exit 0.
The final complete browser suite passes with exit 0: 34 tests, comprising five UI cases and 29 MSW cases.
The final web utility and HTTP run passes with exit 0: 12 tests.
The final CLI flow also checks Save preserving another draft and MA first selection at 0.30.
The Graphify AST update passed after the access retry. The graph has 7,076 nodes.
Playwright CLI checked draft recovery at 1366x768 and Duplicate then Edit at 390x844.
The mobile page width and scroll width both measured 390px.
The checks then used installed Node.js 22.23.5 and pnpm 9.15.9 with approved execution access.
The initial graph update failed on access to the global gitignore. A retry used approved access.
The document baseline has 28 existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
The task accepts that exact baseline. The full document check does not pass.

## Exit review

Browser evidence: `node_modules/.cache/phase1b-review-mobile.png`.
Desktop evidence: `node_modules/.cache/phase1b-review-desktop.png`. Both screenshots received visual inspection.
Desktop page width and scroll width both measured 1366px.
The first manual browser attempt used a page-level auth route and failed to load the workspace.
A BrowserContext auth route, as used by the existing suite, allowed the flow to run.
The CLI flow uses session and Library stubs. It does not test real authentication.

The independent exit reviewer found no remaining issue after the follow-up review.
The scoped formatting checks pass. Task 14 and Phase 1b have status Done.
Phase 1c and Phase 2 remain Pending.
No benchmark, real execution, durable Library storage, or full accessibility claim follows from the stub checks.
