# Task 39: Independent Phase Review Report

Read this file for the Phase 5 exit gate result, the behavior coverage, and the blockers that keep Phase 5 Active.

**Result:** Phase 5 is **Done**. Task 39 is **Done**. Phase 6 is **Active**. All eight gate rows pass after [Task 40](task-40-phase-5-gate-corrections.md).

## Source revision and scope

- HEAD: `c8ddbabed576e4c579f2cef708f88da9d4bef87a` (`test: add Discovery E2E and reconcile Search architecture`), branch `feat/discovery`.
- `git status --short` was empty at the start and at the end of the review.
- The two Playwright specs rewrote five committed screenshots under `docs/testing/evidence/discovery/phase-5-e2e/`. The review restored them with `git checkout --`. They are not part of this task.
- Runtime: Node.js `22.23.5`, pnpm `12.25.1`, PostgreSQL `17.10` from Docker Compose, Windows `10.0.26300` x64.
- The engine build wrote digest `44d70a6ee64aadcc475a1f926e923d7b98bf7841cc5a3422e553d549b30442e1` twice, with byte size `809,081`, ABI version `1`, and engine version `1.1.0`.
- This diagnosis task changes only this report, the task file, `README.md`, and `reports/README.md`.

## Step 1: Accepted work inventory

Each row reads its task report and checks the named artifact on the final source.

| Task | Artifact | Scoped checks | Red or mutation evidence | Independent review | Open finding |
| --- | --- | --- | --- | --- | --- |
| 14 | Shared wire schemas and ports | 12 shared tests. Typecheck. ESLint | 10 red tests on absent exports. 3 mutant classes | No finding | None |
| 15 | Engine artifact, ABI 1 | 6 artifact tests. Build. Boundary tests | 5 mutants. External-import probe rejected | No finding | None |
| 16 | Ledger schema and `0003`–`0004` | 18 tests. 5 existing schema tests | 2 migration mutants | Architecture claims corrected | None |
| 17 | Coordination schema and `0005`–`0006` | 8 tests. 18 ledger tests | 2 migration mutants | Damaged text restored | **B1: one test now contradicts the accepted Task 34 quarantine** |
| 18 | Pure lifecycle rules | 13 tests | 3 mutants | No finding | None |
| 19 | Candle snapshot codec | 33 tests | 4 mutants | Test oracle corrected | None |
| 20 | Worker ledger repository and `0007` | 8 tests. 3 label tests | 4 mutants | Critical pause defect corrected | None |
| 21 | Artifact loader and registration | 6 worker tests. 3 API tests | 2 mutants | Test timeout corrected | None |
| 22 | Liveness and permits | 5 and 6 tests | 7 mutants | Exit-duration test corrected | None |
| 23 | Search thread pool | 10 tests | 8 mutants | No finding | None |
| 24 | Recovery repository | 5 tests | 7 mutants | Retry clock defect corrected | None |
| 25 | Session coordinator | 6 tests | 3 mutants | Permit race regression added | None |
| 26 | Dispatcher and queue | 6 tests | 3 mutants | Group review covered it | None |
| 27 | Evaluate handler | 8 tests | 6 mutants | Duplicate-permit guard added | None |
| 28 | Manager and bootstrap | 5 tests. 2 bounded startups | 2 mutants | Group review covered it | None |
| 29 | API write repository | 12 tests | 3 required and 5 extra mutants | CHANGELOG finding corrected | None |
| 30 | API read repository and cursor | 10 and 8 tests | 3 required and 5 extra mutants | CHANGELOG finding corrected | None |
| 31 | API service and core routes | 7 HTTP tests and regressions | 3 mutants | Low and medium findings corrected | Reports 31–36 record digest `1df3108f…`, and the final build is `44d70a6e…`. Non-blocking report drift |
| 32 | API action routes | 6 action tests. 2 engine label tests | 3 required and 3 extra mutants | Label text and WS driver corrected | Same digest drift |
| 33 | WebSocket and bus | 6 gateway tests. 1 bus test | 3 required and 6 extra mutants | Same corrections | Same digest drift |
| 34 | Cleanup and account deletion and `0008` | 5 API, 4 Worker, and 2 scheduler tests | 10 fault mutants | No blocking finding | Trigger changed the Task 17 expectation (**B1**) |
| 35 | Web client and revision sync | 41, 20, and 15 tests. Real browser run | 3 required mutants | 5 findings corrected | None |
| 36 | Web actions and history | Same suites. Real browser run | 3 required and extra mutants | Same 5 findings | None |
| 37 | Terminal race, harness, and convergence runner | 2 and 3 tests. Official run exit 1 | 3 helper and terminal mutants | **No review section in the report** | **B2, B3, and B4** |
| 38 | Playwright E2E and architecture | 2 specs pass. Static checks | 2 product mutants | **No review section in the report** | None in the task. Step 4 below covers it |

The digest drift is a report accuracy problem. The final build produced `44d70a6e…`, which matches the Task 37 manifest. This review repeated the affected Search suites on that build and found no other difference.

## Step 2: Requirement coverage

| Behavior | Requirement source | Production entry | Test | Retained evidence | Result |
| --- | --- | --- | --- | --- | --- |
| Random sampling of the finite space | DI-54, DI-128 | `packages/engine/src/search/generators.ts`, `space.ts` | `search-generators.test.ts`, `search-space.test.ts` | 7 and 6 tests. Task 7 report | Verified |
| Domain-guided group subsets | DI-55, DI-56 | Same generators | `emits only the three permitted domain group subsets`, `rejects missing domain groups` | Engine suites pass | Verified |
| Preflight digest and candidate counts | DI-62, DI-63 | `search.service.ts`, `search-write.repository.ts` | `preflights without a reservation…` | 7 HTTP tests. `31-operation` mutant | Verified |
| Start replay by operation key | DI-81, DI-121 | `search-write.repository.ts` | `…replays Start, and rejects key reuse` | Task 29 mutants | Verified |
| Pause, Resume, Stop, and Paused expiry | DI-15–DI-23, DI-75, DI-85, DI-100 | `worker-search.repository.ts`, `search.service.ts` | 6 coordinator tests. `isolates owners and rejects stale control` | Task 20 pause mutant. Cleanup test | Verified |
| Stop conditions and failure streak | DI-03, DI-74, DI-112 | `lifecycle-rules.ts` | 13 lifecycle tests | 3 mutants | Verified |
| Candidate retry | DI-89 | `lifecycle-rules.ts`, `worker-search-recovery.repository.ts` | `schedules a candidate retry only after its delay…`, `retries only transient…two times` | Task 24 mutants | Verified |
| Infrastructure recovery | DI-111 | `worker-search-recovery.repository.ts` | `waits for the permit proof…5 seconds`, `fails…after three` | Task 24 mutants | Verified |
| Crash recovery end to end | DI-88, QA-24 | Coordinator manager and takeover | `continues after a takeover with the same order`. Recovery suite | Official recovery record is `null` | **Unverified** (B4) |
| Top-K, sort, tie-break, and zero trades | DI-91–DI-95 | `search-read.repository.ts` | 10 read tests | 3 required and 5 extra mutants | Verified |
| Detail, audit, attempts, and candle download | DI-106, DI-107 | `search-read.repository.ts`, `search-action.service.ts` | 6 action tests | `32-byte`, `32-expiry`, and `extra-zero` mutants | Verified |
| Re-test handoff | DI-40, DI-41, DI-104, DI-105 | `apps/web/app/utils/search-retest.ts` | 3 Web tests. `search-flow.spec.ts` | E2E passed in 20.9 s | Verified |
| Save to Library | DI-102, DI-103 | `search-action.repository.ts`, `strategy.repository.ts` | `saves and matches without a manual run`. E2E Save | `32-notification-owner`. Library copy kept after cleanup | Verified |
| History | DI-98 | `search-read.repository.ts`, `SearchHistory.tsx` | History pagination test. Deep-link test | Task 30 mutants | Verified |
| Notifications | DI-31, DI-90 | `search-action.repository.ts`, `search.ws.ts` | `marks read once…`, `paginates notifications…` | `33-terminal` and `33-owner` mutants | Verified |
| Owner and expiry filters | DI-115, DI-116 | `search-read.repository.ts`, `search-action.repository.ts` | `scopes every read by owner and expiry`. `search-access.spec.ts` passed in 16.2 s | Terminal expiry passes. The action path has no paused-TTL predicate | **Failed** (F1: the action path keeps a paused-expired session reachable) |
| Account deletion | DI-117 | `0008_search_cleanup_and_account_fence.sql` | 4 Worker deletion tests | Accepted quarantine behavior | **Failed** (B1: the Task 17 schema test still expects `held`) |
| Artifact replay and ABI | DI-107, DI-108 | `artifact-loader.ts`, `artifact/entry.ts` | 6 artifact tests. 6 loader tests | Digest reproduced. `search-integration.test.ts` | Verified for Node major 22 only |
| Self-fence | DI-88 | `process-liveness.ts` | 5 liveness tests | 7 mutants | Verified at unit level |
| Permit fairness and capacity | DI-83, DI-84 | `worker-search-permit.repository.ts` | 6 permit tests | 7 mutants | Verified |
| Cleanup and retention | DI-99 | `search-cleanup.ts`, `0008` | 5 API and 2 scheduler tests | 10 fault mutants | Verified |
| Freshness | QA-23 | Convergence runner | Official run | 72 of 100 samples. p95 `1,902.46 ms` | **Failed** (B2) |
| Control convergence | QA-25 | Convergence runner | Official run | 0 of 40 samples | **Failed** (B3) |

## Step 3: Phase gate commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm check:docs` | 1 | Only the accepted 28 problems under `docs/knowledge/261125-market-data-deep-dive/self-resolve/` |
| `pnpm check:exports` | 1 | 16 unused exports and 15 unused types, as accepted since Task 31 |
| `pnpm --filter @crypto-force/{api,worker,engine,shared,web} typecheck` | 0 each | Five separate runs. No type error |
| 11 API Search files, one at a time | 10 × 0, 1 × 1 | 84 tests. 83 pass. One fails (**B1**) |
| 14 Worker Search files, one at a time | 0 each | 106 tests pass |
| 7 engine Search files, one at a time | 0 each | 42 tests pass |
| 10 Web Search files | 0 | 66 tests pass |
| `search-flow.spec.ts` with `--workers=1` | 0 | 1 test passed in 20.9 s |
| `search-access.spec.ts` with `--workers=1` | 0 | 1 test passed in 16.2 s |
| `pnpm --filter @crypto-force/engine build` twice | 0 | Same digest `44d70a6e…` |

The first attempt used `pnpm --filter @crypto-force/api test -- <file>`. Under pnpm `12.25.1`, the `--` reached Vitest as a literal separator, so Vitest ran the complete API suite of 40 files. That run reported one Search failure, one auth rate-limit timeout, and two Google rate-limit timeouts. The review discarded the result. It repeated each Search file with `pnpm --filter @crypto-force/api exec vitest run <file>`. The Search failure reproduced alone. The review did not investigate the three timeout-class failures outside Search.

This task does not rerun throughput benchmarks, so no QA-21 or QA-22 number appears here.

## Step 4: Independent review

One new reviewer read the phase diff `f80c8b5..c8ddbab`, the conventions, the lesson scopes, and the Step 3 evidence. The reviewer had no access to the implementation conversation. It ran no test and edited no file. It read the source and the migration text.

The reviewer examined nine requested invariants. The first four are fencing by lease epoch, terminal immutability through `search_finish_session`, operation before preflight, and retained snapshot and artifact cleanup. The last five are quarantine and release proof, monotonic revision merging, same-revision read bundles, the source-pinned Re-test handoff, and the measurement scope. It found one blocking item and three product findings outside those nine checks. The blocking item is B1, the stale Task 17 test. No product defect explains B1.

| # | Severity | Finding | Owning module |
| --- | --- | --- | --- |
| F1 | Non-blocking | `search-action.repository.ts:90` and `:93` filter by owner and terminal expiry only. The read path also hides a paused session after `paused_expires_at`. A paused-expired session stays Saveable, Re-testable, and downloadable through action routes until cleanup. DI-100 and DI-115 require denial. | `apps/api/src/repositories/search-action.repository.ts` |
| F2 | Non-blocking | `search-evaluate.handler.ts:78` starts the release proof as `thread_idle`. If `run` or `run.result` throws after a slot starts, the `finally` block releases with that default. Recovery can then treat a live attempt as stopped. | `apps/worker/src/jobs/search-evaluate.handler.ts` with the thread pool |
| F3 | Non-blocking | `search-session-coordinator.ts:177–192` returns `ended` when a replay yields no candidate and the admission is not a replay. It writes no terminal state, so the lease scan repeats the step every 30 s. | `apps/worker/src/search/search-session-coordinator.ts` |
| F4 | Note | The Re-test run always carries `strategyId: null`, even after a Library match. The E2E asserts that value. The product owner must decide the DI-40 reading. | Backtest Re-test handoff |
| F5 | Note | `search-evaluate.handler.ts:147` ignores the `recordCompletion` result and logs `completed` for a fenced or duplicate write. Data stays fenced. Only the log and metric overstate it. | `apps/worker/src/jobs/search-evaluate.handler.ts` |

The reviewer reported "Open blocking findings: 1" and edited no files. It checked the conventions on a sample of the new tests, not on all 6,000 changed test lines.

## Step 5: Phase gate (re-evaluated after Task 40)

| Gate | Required evidence | Result | Limitation |
| --- | --- | --- | --- |
| Durable behavior | Verified coverage for every in-scope behavior | Pass | B1 expectation aligns with `0008` and DI-117. F1 passed at the HTTP route level (`search-actions.test.ts` 7/7). Task 40 corrected F2, F3, and F5 with red-then-green tests |
| Artifact replay | Retained artifact test with digest, ABI, and Node checks. No source fallback | Pass | One Node major (`22.23.5`). The Node-major guard has a unit test only |
| Fencing and capacity | Crash and race tests. Quarantined permit proof. Zero post-terminal acceptance | Pass | Repository level and convergence run 4 (`terminalLedgerChanges: 0`). One low pre-existing catch-block wake note in `search-evaluate.handler.ts` stays non-blocking because the database fences writes |
| Freshness | 100 raw visible-tab samples. p95 upper bound below 2,000 ms. Zero rollbacks | Pass | Run 4: 100 samples, p95 upper bound `1,661.43 ms`, 0 rollbacks. One Windows host with local candle stub |
| Recovery | New PID and incarnation. Same snapshot. No lost or duplicate accepted row. At most 60,000 ms | Pass | Run 4: PID `11808` replaced by PID `18736` (`24,511 ms`), same snapshot, 0 lost or duplicate rows |
| Control convergence | Two tabs per account. p95 below 2,000 ms. Immutable terminal ledger | Pass | Run 4: 40 samples, p95 upper bound `1,048.95 ms`, 0 post-terminal ledger changes |
| Browser flow | Real Discovery to Save and Re-test. Owner and expiry specs pass | Pass | `search-flow.spec.ts` (22.4 s) and `search-access.spec.ts` (19.2 s) pass. Product owner approved F4 (`strategyId: null` per DI-104) |
| Source and docs | Scoped checks match baselines. Architecture agrees with source. No open review finding | Pass | 5 typechecks, ESLint, Prettier, `pnpm check:docs` (28 baseline), and `pnpm check:exports` (16 exports / 15 types baseline) pass. All 11 API (86), 15 Worker (114), 7 Engine (42), and 7 Web (46) Search suites pass. Independent review on the Task 40 diff closed both medium findings (`snapshot-candles.test.ts` mutant proof and header, and stale `passed: false` claims in five architecture docs). Open blocking findings: 0 |

Decision: Phase 5 is **Done**. Task 39 is **Done**. Phase 6 is **Active**. Do not create Phase 6 task files in this task.

## Closure of Task 39 blockers and follow-ups

[Task 40](task-40-phase-5-gate-corrections.md) closed B1–B4 and F1–F5 on 2026-12-06:

- **B1:** `apps/api/test/search/search-coordination-schema.test.ts` updated to expect `quarantined` per `0008` and DI-117 (8/8 pass).
- **B2, B3, B4:** Task 40 applied five root-cause corrections and passed run 4 with 16/16 checks (`passed: true`). The corrections cover permit fairness, lock-free paused-expiry checks, snapshot candle cache concurrency and capacity, sequence-ordered dispatch with permit-limit hold (`docs/architecture/20-state-machine.md`), and harness terminal-Stop `200` handling.
- **F1:** Checked as no defect via new HTTP route test and mutant in `search-actions.test.ts` (7/7 pass).
- **F2, F3, F5:** Corrected with failing tests first (`search-evaluate-handler.test.ts` 10/10, `search-session-coordinator.test.ts` 7/7).
- **F4:** Product owner approved keeping `strategyId: null` on Re-test per DI-104.

The original blocked findings from the initial review on `c8ddbab` remain below for audit history.

## Blockers and owning modules

**B1 — The Task 17 schema test contradicts the accepted Task 34 deletion behavior.**
`apps/api/test/search/search-coordination-schema.test.ts:311` deletes a user and expects `search_permits.state = 'held'` with null links. Migration `0008_search_cleanup_and_account_fence.sql:20` and `:76` now set `'quarantined'`. The Worker account-deletion tests assert the quarantine. The trigger matches the accepted design and UC DI-117. The test expectation is stale.
Owner: the Task 17 test and the Task 34 trigger. A follow-up task under Task 17 ownership must update the expectation after the product owner accepts the change. This diagnosis task does not change the assertion.
Blocks: Durable behavior. Source and docs.

**B2 — Freshness evidence is short.**
`docs/testing/evidence/discovery/phase-5-convergence/summary.json` holds 72 of 100 acceptance samples. The p95 upper bound is `1,902.46 ms`, below the `2,000 ms` target, but the sample count makes the run invalid. The last sample arrived at `10:35:59.499Z`. Collection stopped after a 30-second event timeout.
Owner: `apps/web/e2e/discovery/convergence-runner.ts` and the host capacity. Task 37 owns the rerun.

**B3 — Control convergence has no samples.**
The same summary holds 0 of 40 control samples. The Pause drain did not reach `paused` within `180,000 ms`, so the runner raised `HarnessError`.
Owner: Task 37 harness and the host.

**B4 — Recovery is not measured.**
`summary.json` reports `recovery: null`. The checks for a new process, the 60,000 ms bound, no lost row, and no duplicate row all fail on absent data.
Owner: Task 37 harness.

## Follow-up items

Each item needs a new task under its owning module after the product owner accepts it. This diagnosis task does not change them.

**F1 — Action routes keep a paused-expired session reachable.**
`search-action.repository.ts:90` filters by owner and `expires_at`. The read path in `search-read.repository.ts:75` also hides a paused session after `paused_expires_at`. The action service does not call `expirePausedSessions`. Add the paused predicate or expire the session at the start of each action. Owner: Task 32.

**F2 — The permit release proof has a default.**
`search-evaluate.handler.ts:78` sets `proof` to `thread_idle` before a thread exists. An exception from `run` or `run.result` releases the permit with that default. Set the proof only from a real thread stop. Owner: Task 27, with Task 23.

**F3 — A replay shortfall ends the step without a terminal state.**
`search-session-coordinator.ts:177–192` returns `ended` and writes no terminal status. The lease scan then repeats the step. Call `failSession` with `REPLAY_MISMATCH`. Owner: Task 25.

**F4 — Decide the Re-test Library link interpretation.**
The run always carries `strategyId: null`, and the E2E asserts it. The product owner must decide this reading of DI-40. Owner: Backtest handoff.

## What these commands do not prove

- The measurement target of QA-21 (Leaderboard 500 ms, control 1 s) has no run. Phase 6 owns throughput.
- The artifact replay ran on Node.js 22 only.
- Mutation evidence comes from the task reports. This review repeated the tests, not the mutations.
- The independent reviewer ran no test. Its findings F1–F5 come from the source and the migrations.
- The convergence evidence comes from one host. No CPU or heartbeat trace explains the stop in B2 and B3.
- The two browser specs use headless Chromium and a local candle stub.
- The API and Worker tests use one API process and one Worker process.
- Three timeout-class failures in auth and Google rate-limit tests appeared only in the accidental full-suite run. They are outside this review scope and are not proven either way.

## References

1. [Task 39: Independent Phase Review](../plan/task-39-independent-phase-review.md)
2. [Phase 5 Execution Design](../plan/phase-5-design.md)
3. [Phase 5 Wave 2 Design](../plan/phase-5-wave-2-design.md)
4. [Discovery Use Cases](../../../../../UCs/discovery.md)
5. [Quality Attributes](../../../../../UCs/quality-attributes.md)
6. [Phase 5 Convergence Summary](../../../../../testing/evidence/discovery/phase-5-convergence/summary.json)
