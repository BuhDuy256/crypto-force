# Task 36: Web Actions and History Report

Read this file for Search actions, the Backtest handoff, and browser evidence.

## Implementation and scope

History uses server cursors and explicit session deep links.
Retry uses the checked mode and command revision. Reload mode requires confirmation.
Candidate Save sends only a checked name and inchecks Library queries.
Re-test checks route state and retains the immutable definition and source evaluation.
Dates can change without losing the overlap warning or source links.
Navigation creates no Backtest run. Manual Backtest behavior remains separate.
Notifications use server event IDs and server read state.

Necessary extensions include the mock Library writer and Backtest timeframe select.
The shared Search error enum now accepts existing Library name, quota, and missing-item errors.
An API test exposed the prior parse failure. Shared tests and consumer typechecks cover the extension.

## Red evidence and mutations

The handoff page test exposed timeframe 1m instead of source 1h.
The repaired test verifies every source setting, persistent warning, no navigation POST, and one POST after Run.
Required mutants replace evaluation with manual defaults, drop the warning on date edits, and create a run during Re-test.
Each exits 1 with an assertion. Each restored relevant test exits 0.
The [mutation results](evidence/group-6/required-mutations.json) record the failing assertions.
Additional faults check route validation, Library version pinning, history, Retry, Save, and notification behavior.

## Real browser

The same combined real-service session as Task 35 covers these actions.
Candidate e55ba845-7a29-4189-966c-4b77646951eb belongs to session 6680e38c-2783-4f87-89a6-10f7ac53f3a8.
Save created Library item 72859c75-d7e5-4c1a-84d8-cae0ca6fb8fe named Group Six retained candidate.
The Library displayed the item as Composite, Built in Discovery, version 1.0.0.
Re-test displayed BTCUSDT, 1h, 2026-01-01 through 2026-02-01, capital 100, fee 0.08, and slippage 5.
The pinned unsaved composite and overlap warning appeared. Editing the end date retained the source link.
Runs remained zero before Run.

A fixture script cloned rows only inside the isolated database to create INPUT_LOAD_FAILED with failed input.
Failed source c6a8c0b3-b23a-44e1-acdf-f730b19663d4 revision 1 offered reload_input.
Retry stayed disabled until confirmation. Retry selected new session 737248d2-6ac1-400f-9f3c-2bdd02d18bea revision 2.
Selecting failed history then Return to active displayed that new running session at revision 317.
The original stopped notification changed Unread to Read and retained Read after reload.

Session f9615934-039f-4549-8312-57dce872a664 stopped at revision 3.
A DOM observer counted one Search stopped toast after terminal delivery and two focus notification reads.
The [browser dedup log](evidence/group-6/browser-toast-dedup.log) records the observed count.

## Verification

Base: 9c29a1f, branch feat/discovery. The initial working tree was clean.
The group stops before Task 37. Phase 5 remains Active.
The scope includes both task Files blocks and necessary prerequisite repairs.

| Command | Exit | Result |
| --- | --- | --- |
| Web test with the five required task paths and test/mocks/discovery.test.ts | 0 | 6 files, 41 tests |
| Web test with composite-draft, strategy-backtest, and useBacktests.rerun paths | 0 | 3 files, 20 tests |
| Web typecheck | 0 | No type error |
| Shared Search wire test | 0 | 15 tests |
| Shared, API, Worker typecheck sequence | 0 | All three commands complete |
| Scoped ESLint on 27 group files and both testware rule files | 0 | No diagnostic |
| node --test scripts/eslint-plugin-testware.test.mjs | 0 | Valid and invalid rule cases pass |

Logs and screenshots: [evidence](evidence/group-6/).
No full pnpm check or full E2E suite ran. No Task 37 measurement ran.
The first mutation runner passed a literal separator and selected 21 Web files.
The report excludes that attempt. The repaired runner enforces one selected test file.
Every retained mutation failed an assertion and passed after restoration.
Missing-module failures count only as setup evidence.

Documentation checks return the accepted 28 knowledge diagnostics. The saved Group 5 diagnostic lines match exactly.
Exports checks return the existing 16 unused exports and 15 unused types. No new export appears.
English STE reports zero hard violations. CHANGELOG has 44 lines.

## Review and closure

Status: **Done**. One fresh reviewer completed the group review.
The reviewer reported five findings. The group repairs all five.
A sixth reconnect finding was withdrawn after source comparison with the existing Backtest client.

| Finding | Correction and evidence |
| --- | --- |
| Uncertain Retry crosses source selection | Store operations by source ID. The new A/B/A test fails before repair and passes after repair. |
| Mock candidate identity | Select fixture definitions by candidate sequence. The second-candidate test fails before repair and passes after repair. |
| Save refresh assertion | Compare reads before and after Save and inspect the cached Library item. Removing invalidation fails the assertion. |
| Changelog encoding | Write the Vietnamese entry through Unicode escapes and inspect the file. |
| Report index table | Remove the blank line that separates the two new rows. |

The affected Actions and mock suites pass 16 tests across two files after repair.
Browser Retry after an aborted A request selects B and receives 201 for B.
B is a2901e27-4f06-45ac-9678-4c4f7ff2b561. The new session is 31042821-796f-40b3-aed5-7181e7293e0b.
[Review evidence](evidence/group-6/review-browser-retry.log) records the real response.
The same reviewer checked all five repairs. No review finding remains.
Implementation and scoped verification are complete. Commit and push follow this report.
