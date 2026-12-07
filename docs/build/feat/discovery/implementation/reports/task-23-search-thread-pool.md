# Task 23: Search Thread Pool Report

Read this file for the Search thread pool, stop-proof tests, mutation evidence, and verification limits.

The pool implements the Task 23 protocol and uses a separate worker entry [[1]](#ref-1).
One executor implemented Tasks 22 through 24 under the user's group override.
Task 25 remains Pending. No commit or push occurred.

## Files and revisions

- Added `apps/worker/src/search/search-thread-pool.ts` and `apps/worker/src/search/search-worker-thread.ts`.
- Added `apps/worker/test/search/search-thread-pool.test.ts`.
- Added the stuck, crash, and error `.mjs` fixtures under `apps/worker/test/search/fixtures/`.
- Added the Search thread entry to `apps/worker/tsup.config.ts`.
- Updated the task checklist and both report indexes.

Base commit: `c5f93ba871531467859d2b93ed6e041d70db4fd7`.
The required mutations used the initial pool before formatting and the later teardown correction.
Its restored source had SHA-256 `cdfb3f46f34afa844300873c77d9864b9a4063a6327e28c76a877b5360cd8cd7`.
Final group source digest: `405899abfede06c0cb121ad4be87928fc4e37e028e20196c1ecee889a9b90752`.
The Task 22 report defines that digest's thirteen-file input and algorithm [[2]](#ref-2).
Final thread tests ran on 2026-12-04 at 16:28 local time.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine build` | 0 | Ran once before thread tests. Artifact digest `bce1a03f36844dc18b0fa65e72b1d9d2adf54e5b662452eec7255b2da559ddc5` remained unchanged. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-thread-pool.test.ts` before implementation | 1 | Missing module. Zero tests collected. This does not prove an assertion. |
| Same thread command after final restoration | 0 | Ten tests passed with real worker threads. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Final group check passed. |
| `pnpm --filter @crypto-force/worker build` | 0 | Final group build emitted `dist/search/search-worker-thread.js`. |
| Scoped `pnpm exec eslint` | 0 | Changed TypeScript passed with the repository configuration. |
| ESLint API on the three `.mjs` fixtures | 0 | Original rules passed with temporary parser options. |
| Scoped `pnpm exec prettier --check` | 0 | Group code passed before review. The final documentation gate checks edited files again. |
| `pnpm check:exports` | 1 | Ran once. The accepted sixteen exports and sixteen types remain. No group file appears. |

Fixture parser options use `defaultProject: 'apps/worker/tsconfig.json'` and the three explicit fixture paths in `allowDefaultProject`.
The executor did not change repository configuration or disable a rule.
The final four-file group run passed 26 tests. Database files ran separately.

## Red and mutation evidence

Each mutation changed product code. Each relevant thread command exited 1 on an assertion.
The executor restored each mutation before the next mutation. Each restored thread command exited 0.

| Mutation or defect | Failing assertion |
| --- | --- |
| Resolve timeout before termination | Expected `settled` false, received true. |
| Remove the `stopAll` await | Expected busy count zero, received two. The delayed-proof assertion also received true instead of false. |
| Write zero values into packed candles | Expected the six literal candle values, received six zeros. |
| Return `thread_terminated` for idle results | The artifact and queued-run tests expected `thread_idle`, received `thread_terminated`. |
| Change the crash code | Expected `THREAD_CRASHED`, received `WRONG_CODE`. |
| Resolve error teardown before termination | Error and timeout tests expected `settled` false, received true. |
| Ignore the pool size | Expected one busy thread, received two. The queue cancellation test also failed. |
| Join error teardown through `stopAll` before correction | Expected `cancelled`, received a `THREAD_CRASHED` failure. |

The final defect required a correction before review.
Teardown now reads the latest cancellation outcome after termination and clears the run timers before teardown.
The regression test failed on the defect and passed after the correction.
All ten thread tests passed after that change and in the final group run.

## Review, retries, and limits

One fresh reviewer inspected the complete group source, including untracked files.
The reviewer reported no Task 23 finding. The reviewer found three issues in Tasks 22 and 24.
Those reports record the corrections [[2]](#ref-2) [[3]](#ref-3).

The first Worker typecheck found two assignments incompatible with `exactOptionalPropertyTypes`.
The executor replaced assignments of `undefined` with property deletion. The next typecheck and thread tests passed.
Later source corrections required focused test, typecheck, and Worker build repeats.
The engine artifact was never rebuilt after its initial build.

ESLint first rejected the `.mjs` fixtures because they were outside the TypeScript project.
Two temporary parser configurations also failed during diagnosis.
The final fixture-only configuration passed without changing any rule.
Other test corrections removed non-null assertions and unbound method references.

The default source entry imported the artifact under `tsx` in passing tests.
The build emitted the compiled entry. Full bootstrap and packaged deployment behavior belong to Task 28 [[4]](#ref-4).
The tests use manual timers and gated termination promises. They do not measure real timeout latency or throughput.
The artifact comparison verifies transport. Engine correctness remains outside this task.
No unresolved STOP condition remains.

## Exports and closure

`createSearchThreadPool` awaits Task 28.
`packSearchCandles`, `SearchThreadPool`, `SearchThreadOutcome`, `SearchThreadStopProof`, and `SearchThreadTask` await Task 27 [[4]](#ref-4) [[5]](#ref-5).
`SearchThreadRun`, `SearchThreadTimers`, and `SEARCH_FORCE_TERMINATE_MS` remain prescribed parts of the Task 23 interface.
Later task files do not currently name separate imports of those three symbols.
The exports check reports no new temporary-export finding.

The executor will run the documentation gate after the final report and index edits.
The final response records that result against the accepted baseline.

## References

1. <a id="ref-1"></a>[Task 23: Search Thread Pool](../plan/task-23-search-thread-pool.md)
2. <a id="ref-2"></a>[Task 22: Process Liveness and Permits Report](task-22-liveness-and-permits.md)
3. <a id="ref-3"></a>[Task 24: Worker Recovery Repository Report](task-24-worker-recovery-repository.md)
4. <a id="ref-4"></a>[Task 28: Coordinator Manager and Worker Bootstrap](../plan/task-28-coordinator-manager-and-bootstrap.md)
5. <a id="ref-5"></a>[Task 27: Evaluate Handler](../plan/task-27-evaluate-handler.md)
