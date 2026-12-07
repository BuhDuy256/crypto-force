# Task 30: API Read Repository and Cursor Report

Read this file for owner-scoped reads, signed cursors, verification evidence, review, and limits.

Status: **Done**. Implementation and independent review passed.
The implementation follows the task contract and the approved group schedule [[1]](#ref-1) [[2]](#ref-2).

## Files changed

- `apps/api/src/repositories/search-read.repository.ts`
- `apps/api/src/services/search-cursor.ts`
- `apps/api/test/search/search-read-repository.test.ts`
- `apps/api/test/search/search-cursor.test.ts`
- The Task 30 file, plan index, report index, this report, and CHANGELOG.

## Scope and source revisions

Base commit: `ba82de6f7191a485ceca3314646b356ba9798da4`.
The initial worktree was clean on `feat/discovery`, with upstream `origin/feat/discovery`.
One executor implemented Tasks 29 and 30 under the user's group override.
Task 31 and HTTP routes remain outside this change.
The accepted prerequisite reports contain no unresolved blocking finding.

R0 contains the three tests and no-op product stubs.
R1 contains the initial repositories and cursor codec.
R2 contains the operation recheck after session locks, typed SQL fixtures, and direct public-call assertions.
R2 also uses Drizzle `accessMode: 'read only'` with `REPEATABLE READ`.
Final source digest: `7e598ac0574bcfec04d54210ec32a8c28bdcb0af9a9a144e094dad72ff914c1f`.
The digest covers the six changed TypeScript files.
Sort paths lexically. Hash each UTF-8 path, NUL, file bytes, and NUL with SHA-256.
Logs and mutation JSON records reside in `node_modules/.cache/discovery-group-3/`.
Git ignores that cache. The evidence below remains in this report.

## Group gate

The executor ran each database test file separately and sequentially.
The final files passed thirty distinct tests: write 12, read 10, cursor 8.
The total is 12 + 10 + 8 = 30. Repeated runs do not increase that total.
No database test files ran concurrently.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL started once. |
| `pnpm --filter @crypto-force/api test -- test/search/search-write-repository.test.ts` after final restoration | 0 | 12 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/search/search-read-repository.test.ts` after final restoration | 0 | 10 tests passed. |
| `pnpm --filter @crypto-force/api test -- test/search/search-cursor.test.ts` after final restoration | 0 | 8 tests passed. |
| `pnpm --filter @crypto-force/api typecheck` on the final source | 0 | API types passed. |
| Scoped `pnpm exec eslint` on all six TypeScript files | 0 | No finding. |
| Scoped `pnpm exec prettier --check` on code, tests, and CHANGELOG | 0 | Formatting passed. |
| `pnpm check:exports` | 1 | Exactly the accepted 16 unused values and 16 unused types. No new finding. |
| `pnpm check:docs` | 1 | The accepted 28 problems remain in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. No new problem. |
| `graphify update .` | 0 | AST graph updated after final code edits. No LLM call. |
| STE lint on product messages and the proposed commit message | 0 | No violation. |

The exports check ran once. New modules have no production composition before Task 31.
Production-mode analysis does not report exports in unreachable modules.
The temporary interfaces below remain part of the approved task contracts.
No unrelated new finding entered the accepted baseline.

## Independent review

One fresh reviewer read the full group diff, including all six untracked TypeScript files.
The reviewer had no inherited implementation conversation.
The reviewer read conventions, active lessons, test logs, and mutation evidence.
The reviewer found no product correctness defect or test-sensitivity issue.
One low finding asked the executor to retain the earlier worker entry in CHANGELOG.
The executor restored that entry, corrected its encoding, and kept the API entry as a separate bullet.
The same reviewer inspected the correction and reported no finding.
No file changed during either review pass. The product source digest stayed unchanged.
The correct skill treats this feedback as specific to this CHANGELOG entry.
No global rule, convention, or Lesson Learned changed.

## Retries and limitations

STOP events: none. All correction retries stayed inside the authorized scope.

The first Python command could not find `python`. The retry used `uv run python -I`.
PostgreSQL started before test-file creation completed because that command failed first.
The executor did not start PostgreSQL again.
One local memory-rule read used the wrong path. The absolute home path resolved it.
One architecture search used Bash brace syntax in PowerShell. Explicit file paths resolved it.
One file search used an unsupported wildcard path. The retry used an `rg` glob.
One closure script used the default Windows text encoding. Explicit UTF-8 resolved that read error.
The first mutation wrapper rejected a CRLF mismatch before a source edit.
The corrected wrapper then used `cmd`, which retained `--` and did not select the intended test file.
The executor stopped only that process tree and restored the product source.
That interrupted run does not count as mutation evidence.
The final wrapper used PowerShell and ran each named test file separately.

The first API typecheck exited 1 because Drizzle does not accept `readOnly`.
The executor used `accessMode: 'read only'`. Both later API typechecks exited 0.
Initial scoped ESLint runs exited 1 with 35 and then 4 findings in test code.
Typed SQL rows, explicit guards, and direct public-call assertions resolved those findings.
The executor retained replay IDs, snapshot identity, revisions, and history pagination assertions.
One initial Prettier check required formatting. One retry had a wrong test path.
The corrected check exited 0. The initial review prompt needed one STE synonym correction.
The project skill lacks the Vietnamese STE script. The global skill script passed the edited Vietnamese text.

An intermediate read-test process briefly overlapped a typecheck process during a correction.
The final restoration tests ran sequentially before the final typecheck.
The executor ran no unchanged workspace build and no full repository check.
Existing source files did not change, so no additional regression suite ran.
These checks do not prove HTTP behavior, browser flows, recovery latency, or production throughput.
The concurrent reservation tests do not control every possible database interleaving.
The write repository locks existing session rows for the account before expiry and target work.
The tests do not benchmark that locking cost.
Graphify reported skipped unsupported files.
The graph does not represent every repository file.

## Red and mutation evidence for Task 30

Each initial file command exited 1 on its absent module. Those errors prove no behavioral assertion.
With the write repository available, the read stub failed five tests and passed the expired-session test.
Its history assertion expected the latest session and received an empty list.
The read-visibility fault later failed the expired-session assertion.
The cursor stub failed all five original assertions. The round-trip assertion received an empty key.
Each required mutant used the relevant single-file test command in the gate table.
Each required mutant exited 1. Each restoration exited 0 before the next mutant.
The executor repeated all three required mutations after the assertion and formatting corrections.

| Required mutation | Failing assertion | Restored result |
| --- | --- | --- |
| Apply display sort before `LIMIT topK` | Expected `[2, 3, 1]`. Received `[2, 4, 5]`. | 10 read tests passed. |
| Remove `total_trades > 0` | Expected a resolved score page. The promise rejected on the zero-trade summary schema. | 10 read tests passed. |
| Skip cursor filter scope comparison | Expected null for another filter. Received the signed key. | 8 cursor tests passed. |

Final restored read-product SHA-256: `40fe93744587c03e0910c658e01dac66fbb55c8f2f7ecb9a67ae2f77b6e333b1`.
Final restored cursor-product SHA-256: `12dc8cf9df42884baf4f2e7cbe2b756dd03380d4a43c1c5119b3a989271c459f`.
The first zero-trade mutation failed with a Zod error before the outer assertion.
The executor kept the expected score sequence and used a `resolves` assertion to record the rejected promise.
The repeated mutation then failed that assertion. The restored file passed.

Extra faults removed read visibility, returned no session rows, removed cursor owner binding, returned an empty key, and accepted malformed text.
Each extra mutant exited 1. Each restoration exited 0.
The visibility fault returned foreign and expired sessions where the tests expected null or unavailable.
The empty-row fault failed tie order, detail, history, pagination, and active-clock assertions.
The owner fault returned a key where the cursor test expected null.
The extra faults ran before final formatting. Their JSON records contain the corresponding product hashes.
The final gate passed all ten read tests and all eight cursor tests after restoration.

## Temporary exports and planned consumers

| Export | Planned consumer |
| --- | --- |
| `SEARCH_FEW_TRADES` | Task 32 audit candidate mapping uses the same threshold. |
| `SEARCH_FAILURE_MESSAGES` | Task 32 action and audit mapping uses the specified failure messages. |
| `SearchPageRead` | Task 31 Search service handles revision-bound page results. |
| `SearchReadRepository` | Task 31 Search service accepts the read port. |
| `createSearchReadRepository` | Task 31 API composition creates the repository. |
| `SearchCursorRoute` | Tasks 31 and 32 bind cursors to their routes. |
| `SearchCursorScope` | Task 31 core pagination and Task 32 action pagination bind cursor scope. |
| `createSearchCursorCodec` | Task 31 API composition creates the codec. |

The table names planned consumers. This group does not add their implementations.
The read repository hides an expired Paused row.
Task 31 will call the write repository's expiry method before reads, as its task contract requires.
History keys preserve database microseconds. The tests do not exhaust every equal-timestamp history case.
The tests do not inject a concurrent ledger commit during each read transaction.
The reviewer inspected the transaction configuration and owner predicates on source.

## References

1. <a id="ref-1"></a>[Task 30: API Read Repository and Cursor](../plan/task-30-api-read-repository-and-cursor.md)
2. <a id="ref-2"></a>[Discovery, Leaderboard, and Continuous Loop Implementation Plan](../README.md)
