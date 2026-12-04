# Task 22: Process Liveness and Permits Report

Read this file for the heartbeat, self-fence, permit implementation, verification evidence, and limits.

The modules implement Task 22 and the Phase 5 liveness decisions [[1]](#ref-1) [[2]](#ref-2).
One executor implemented Tasks 22 through 24 under the user's group override.
The executor preserved the task interfaces and ran one group gate.
Task 25 remains Pending. No commit or push occurred.

## Files and source revisions

- Added `apps/worker/src/search/process-liveness.ts`.
- Added `apps/worker/src/repositories/worker-search-permit.repository.ts`.
- Added `apps/worker/test/search/process-liveness.test.ts` and `apps/worker/test/search/search-permits.test.ts`.
- Updated the task checklist and both report indexes.

Base commit: `c5f93ba871531467859d2b93ed6e041d70db4fd7`.
The required mutations used the initial implementation before formatting and review corrections.
The restored liveness source had SHA-256 `7a292bdb4e451a7a542306c7e497e32ba514314f87cc776e369223fb1edec566`.
The restored permit source had SHA-256 `01d976062a53c5b88e4e24751b1e076f11327248dba1cdb9c8dcef092feabd0e`.

Final group source digest: `405899abfede06c0cb121ad4be87928fc4e37e028e20196c1ecee889a9b90752`.
This digest covers the thirteen group code files, including tests, fixtures, and the tsup configuration.
Sort their repository paths lexically. Hash each UTF-8 path, NUL, file bytes, and NUL with SHA-256.
Final tests ran on 2026-12-04 at 16:28 local time with Node.js `22.23.5` and pnpm `12.25.1`.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | Ran once. PostgreSQL was running. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/process-liveness.test.ts` before implementation | 1 | Missing module. Zero tests collected. No behavioral assertion ran. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-permits.test.ts` before implementation | 1 | Missing module. Zero tests collected. No behavioral assertion ran. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/process-liveness.test.ts` after final restoration | 0 | Five tests passed. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-permits.test.ts` after final restoration | 0 | Six tests passed. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Final group check passed. |
| `pnpm --filter @crypto-force/worker build` | 0 | Final group build passed. |
| Scoped `pnpm exec eslint` | 0 | Both production modules and both tests passed. |
| Scoped `pnpm exec prettier --check` | 0 | The group code passed before review. The final documentation gate checks edited files again. |
| `pnpm check:exports` | 1 | Ran once. Exactly the accepted sixteen exports and sixteen types remain. No group file appears. |

The final four-file group run passed 26 tests: liveness 5, permits 6, thread pool 10, and recovery 5.
The executor ran each database test file separately.
The prerequisite reports mark Tasks 20 and 21 Done. The executor did not repeat their checks.

## Red and mutation evidence

Each mutation changed product code. Each relevant test command exited 1 on an assertion.
The executor restored each mutation before the next mutation. Each restoration exited 0 on the relevant file.

| Mutation or defect | Failing assertion |
| --- | --- |
| Double the self-fence threshold | Expected `fenced`, received `failed`. The hung-query test also expected `isFenced()` to be true. |
| Remove fairness from the wait condition | Expected `wait`, received `granted`. |
| Use a twenty-second death threshold | Expected zero releases at twenty-nine seconds, received one. |
| Stop writing the heartbeat timestamp | Expected a fresh heartbeat, received false. |
| Treat a stopped process row as renewed | Expected `fenced`, received `renewed`. |
| Prevent all permit grants | All six permit tests failed assertions. Grant checks received `wait`. Release checks received `not_found` or zero releases. |
| Set the exit deadline to zero after review | Expected requested duration `10000`, received `0`. The restored file passed five tests. |

The first liveness implementation exited when the successful stop raced an immediate fake deadline.
The test failed because the module called `exit`. Calling the stop immediately corrected the ordering. Five tests then passed.

## Review, retries, and limits

One fresh reviewer inspected the complete group source, including untracked files.
The reviewer found one Task 22 issue: the exit test did not establish its ten-second claim.
The corrected test controls deadline completion and asserts `10000` milliseconds and no exit before completion.
The zero-deadline mutation proves that assertion can fail.

The executor used the `correct` workflow to enforce the correction with a regression test.
No lesson, global configuration, or lint rule changed.

The initial ESLint run rejected non-null assertions and assertion forms from the task examples.
The executor added explicit token guards and checked asynchronous results inside assertion callbacks.
One token-helper replacement caused three `ReferenceError` failures. The executor corrected those calls and restored six passing tests.
An extra capacity mutation ran during that broken test revision. Its unrelated failures do not count as behavioral evidence.
The repeated mutation on the corrected revision produced six assertion failures and six restored passes.

The first file-generation command could not find `python`. The retry used `uv run python -I`.
No unresolved STOP condition remains.
The tests use controlled time. They do not measure real process-exit latency or deployment recovery targets.
Worker bootstrap wiring belongs to Task 28 [[3]](#ref-3).

## Exports and closure

`createProcessLiveness` and `ProcessLiveness` await Task 28.
`createWorkerSearchPermitRepository` and `WorkerSearchPermitRepository` await Tasks 27 and 28 [[3]](#ref-3) [[4]](#ref-4).
The four `SEARCH_*` liveness constants remain because Task 22 prescribes them.
No later task currently specifies a separate import of those constants.
The exports check reports no new temporary-export finding.

The executor will run the documentation gate after all three reports and indexes have their final text.
The final response records that command's result against the accepted twenty-eight-problem baseline.

## References

1. <a id="ref-1"></a>[Task 22: Process Liveness and Permits](../plan/task-22-liveness-and-permits.md)
2. <a id="ref-2"></a>[Phase 5 Execution Design](../plan/phase-5-design.md)
3. <a id="ref-3"></a>[Task 28: Coordinator Manager and Worker Bootstrap](../plan/task-28-coordinator-manager-and-bootstrap.md)
4. <a id="ref-4"></a>[Task 27: Evaluate Handler](../plan/task-27-evaluate-handler.md)
