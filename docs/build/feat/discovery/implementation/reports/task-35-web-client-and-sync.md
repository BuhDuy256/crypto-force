# Task 35: Web Client and Revision Sync Report

Read this file for the Search client implementation and verification evidence.

## Implementation and scope

The client uses shared Search envelopes, same-origin credentials, and /api/search.
TanStack Query stores whole detail bundles. The sync controller compares bigint revisions.
It drains newer hints, rejects old generations, and preserves the last bundle after failed reads.
Visible fallback, focus, online, and socket events request synchronization.
Start requires matching normalized preview settings. Edits preserve the seed.
The client retains the operation key and body after network failure.
Settings expose configuration and evaluation fields. Composite Builder remains embedded.

Scope extension: the testware lint rule confused function results with imported constants.
A new valid-case regression failed before repair. The rule suite passes after repair.
Expected-value tracing still rejects product-derived oracles.
Both scripts/eslint-plugin-testware files belong to this group commit.

## Red evidence and mutations

Initial sync behavior failed on read count 1 versus 2, duplicate lower-revision application, and old-generation application.
Active-mode tests exposed pinned session reads and lost initial hints.
Preview tests exposed a delayed-response race. Session selection exposed seed 7 instead of 123.
The retained required mutations compare revisions as strings, drop in-flight hints, and remove the generation guard.
Each mutation exits 1. Each restored relevant test exits 0.
See [required results](evidence/group-6/required-mutations.json) and [additional results](evidence/group-6/additional-mutations.json).

## Real browser

Web 5185, API 3015, Worker, PostgreSQL, and the registered engine artifact run together.
The launcher disables MSW. The market provider reads a deterministic local HTTP candle fixture.
The database is crypto_force_discovery_group6_20261205. Development data stays unchanged.
Artifact digest: 1df3108f4c91821b91bb2ebb95fe7b94694fc6a910d170ac6f0c1c9149bbd5d0.

Session 6680e38c-2783-4f87-89a6-10f7ac53f3a8 displayed running revision 136, paused 279, resumed 281, and stopped 325.
Preview displayed seed 7, domain 8765856, excluded 4307196, and warm-up 200.
Changing Top-K disabled Start and retained seed 7.
Session 57e86016-67e3-4a1c-93b7-71cde12f191e displayed running 1, Pausing 3, Paused 4, and Stopped 5.
A DOM observer recorded those states in [Pausing evidence](evidence/group-6/pausing-observed.log).
Focus triggered active GET 200. Visible fallback triggered notifications GET 200.
Offline then online triggered history, notifications, and active GET 200.
No browser response replaces a Search API success.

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
