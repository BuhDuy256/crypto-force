# Task 24: Worker Recovery Repository Report

Read this file for the lease scan, recovery transactions, retry evidence, and verification limits.

The repository implements Task 24 and the Wave 2 transaction rules [[1]](#ref-1) [[2]](#ref-2).
One executor implemented Tasks 22 through 24 under the user's group override.
Task 25 remains Pending. No commit or push occurred.

## Files and source revisions

- Added `apps/worker/src/repositories/worker-search-recovery.repository.ts`.
- Added `apps/worker/test/search/search-recovery.test.ts`.
- Updated the task checklist and both report indexes.

Base commit: `c5f93ba871531467859d2b93ed6e041d70db4fd7`.
The required mutations first ran before formatting and review corrections.
That restored repository had SHA-256 `818c6f79a00915e2980c0e03ce27b78245bf6720ea69cb7a252f770bd58b97b0`.
Final group source digest: `405899abfede06c0cb121ad4be87928fc4e37e028e20196c1ecee889a9b90752`.
The Task 22 report defines that digest's thirteen-file input and algorithm [[3]](#ref-3).
Final recovery tests ran on 2026-12-04 at 16:28 local time.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-recovery.test.ts` before implementation | 1 | The permit module was missing. Zero tests collected. No behavioral assertion ran. |
| Same recovery command after final restoration | 0 | Five tests passed with PostgreSQL. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Final group check passed. |
| `pnpm --filter @crypto-force/worker build` | 0 | Final group build passed. |
| Scoped `pnpm exec eslint` | 0 | Repository and tests passed after the review corrections. |
| Scoped `pnpm exec prettier --check` | 0 | Group code passed before review. The final documentation gate checks edited files again. |
| `pnpm check:exports` | 1 | Ran once. Exactly the accepted sixteen exports and sixteen types remain. No group file appears. |

PostgreSQL started once for the group. Each database file ran separately.
The final four-file run passed 26 tests: liveness 5, permits 6, thread pool 10, and recovery 5.
The executor did not repeat the accepted Task 20 or Task 21 checks.

## Red and mutation evidence

Each mutation changed product code. Each relevant command exited 1 on an assertion.
The executor restored each mutation before the next mutation. Each restored recovery command exited 0 with five passing tests.

| Mutation or defect | Failing assertion |
| --- | --- |
| Remove the held/quarantined permit exclusion | Expected zero superseded attempts while the permit state remained `held`, received one. |
| Keep the pending attempt's old token | The token inequality assertion failed because both tokens matched. |
| Pass `infra_retry_count + 1` to the retry decision | Expected the five-second delay predicate true, received false. |
| Return no lease candidates | Expected the free session ID in the list, received an empty list. |
| Skip infrastructure exhaustion | Expected `failed: true`, received false. |
| Return zero scheduled candidate retries | Expected one scheduled retry, received zero. |
| Use separate schedule timestamps before the review correction | Expected exact delay and shared schedule predicates true, received false for both. |

The retry-counter mutation ran again after the schedule correction.
It still failed the exact five-second assertion. The restored file passed five tests.

## Independent review and correction

One fresh reviewer inspected the complete group source, including untracked files.
The reviewer found two Task 24 issues and one Task 22 issue.

The first Task 24 issue used separate statement timestamps for attempts and the session.
The repository now creates one typed batch schedule from database time.
It uses the same creation and retry timestamps for each infrastructure attempt.
Each dispatch copies the attempt's retry timestamp. The session stores that exact retry timestamp.
The retry policy still runs once for the batch.

The second issue compared retry time with a later query inside a one-second tolerance.
The corrected test compares persisted timestamps with an exact five-second difference.
It also checks equality between the attempt, dispatch, and session schedules.
The corrected test failed before the source correction and passed afterward.
The executor used the `correct` workflow to make the schedule one owned value and test its persisted effects.

## Retries, exports, and limits

The initial checks passed before review. The review correction required recovery tests, Worker typecheck/build, ESLint, and formatting repeats.
The unchanged exports check and engine build were not repeated.
No unresolved STOP condition remains.

`createWorkerSearchRecoveryRepository` and `WorkerSearchRecoveryRepository` await Tasks 25 and 28 [[4]](#ref-4) [[5]](#ref-5).
The exports check reports no new temporary-export finding.
The repository never releases permits and never changes the infrastructure counter while scheduling candidate retries.

The tests prove the listed transaction scenarios. They do not measure recovery latency or concurrent coordinator throughput.
Coordinator orchestration belongs to Task 25. End-to-end recovery measurements belong to later tasks.
The executor will run the documentation gate after the final report and index edits.
The final response records that result against the accepted twenty-eight-problem baseline.

## References

1. <a id="ref-1"></a>[Task 24: Worker Recovery Repository](../plan/task-24-worker-recovery-repository.md)
2. <a id="ref-2"></a>[Phase 5 Wave 2 Design](../plan/phase-5-wave-2-design.md)
3. <a id="ref-3"></a>[Task 22: Process Liveness and Permits Report](task-22-liveness-and-permits.md)
4. <a id="ref-4"></a>[Task 25: Session Coordinator Step](../plan/task-25-session-coordinator.md)
5. <a id="ref-5"></a>[Task 28: Coordinator Manager and Worker Bootstrap](../plan/task-28-coordinator-manager-and-bootstrap.md)
