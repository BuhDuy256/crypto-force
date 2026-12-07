# Task 40: Phase 5 Gate Corrections

Read this file to learn the steps of Task 40, which closes the Task 39 blockers B1–B4 and follow-ups F1–F5.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- [Task 39 report](../reports/task-39-independent-phase-review.md) (the headings `Blockers and owning modules` and `Follow-up items`)
- `docs/UCs/discovery.md` (DI-40, DI-83, DI-84, DI-100, DI-104, DI-115, DI-117)
- `docs/UCs/quality-attributes.md` (QA-23, QA-24, QA-25)
- `docs/architecture/20-state-machine.md` (the scheduler and the Pausing drain)
- `docs/architecture/22-api-endpoints.md` (Stop on a terminal session)
- `docs/conventions/testware.md`, `.agents/skills/review-change/SKILL.md`

**Authority:** The product owner told the agent on 2026-12-06 to resolve Phase 5 until it closes. This authority covers the B1 test expectation change and the F4 decision.

**Files:**

- Test: `apps/api/test/search/search-coordination-schema.test.ts` (B1)
- Test: `apps/api/test/search/search-actions.test.ts` (F1)
- Change: `apps/worker/src/search/search-session-coordinator.ts`, Test: `apps/worker/test/search/search-session-coordinator.test.ts` (F3)
- Change: `apps/worker/src/jobs/search-evaluate.handler.ts`, Test: `apps/worker/test/search/search-evaluate-handler.test.ts` (F2, F5)
- Change: `apps/worker/src/repositories/worker-search-permit.repository.ts`, Test: `apps/worker/test/search/search-permits.test.ts` (B2–B4 root cause 1)
- Change: `apps/api/src/repositories/search-write.repository.ts`, Test: `apps/api/test/search/search-write-repository.test.ts` (B2 root cause 2)
- Change: `apps/worker/src/search/snapshot-candles.ts`, `apps/worker/src/index.ts`, Test: `apps/worker/test/search/snapshot-candles.test.ts` (B2–B4 root cause 3)
- Change: `apps/worker/src/repositories/worker-search-dispatch.repository.ts`, Test: `apps/worker/test/search/search-dispatcher.test.ts` (B2–B4 root cause 4)
- Change: `docs/architecture/20-state-machine.md`, `docs/architecture/README.md`, `docs/architecture/15-search.md`, `docs/architecture/21-database.md`, `docs/architecture/22-api-endpoints.md` (document root cause 4 and reconcile convergence status)
- Change: `apps/web/e2e/discovery/system-harness.ts` (B3 harness defect)
- Evidence: `docs/testing/evidence/discovery/phase-5-convergence/` (official rerun)

**Interfaces:** `createSnapshotCandleCache` now requires `capacity`. No other export changes.

**STOP when:** A new test does not fail on the old code. A fix changes a requirement value. The official rerun fails for a reason that this task does not name.

**Forbidden:** Weaken an existing assertion except the B1 expectation. Raise a harness timeout to pass the gate. Change a quality target.

- [x] **Step 1: Fix the B1 expectation**

Change the account-deletion assertion to `quarantined`, `quarantined_at` set, and null links. The accepted `0008` trigger and DI-117 own this behavior.

- [x] **Step 2: Check F1 at the HTTP level**

Write a route test with a paused session after its pause expiry. Expect `failed`, `PAUSED_EXPIRED`, and 30 days of retention after one action. If the route already gives this result, record F1 as no defect.

- [x] **Step 3: Fix F2, F3, and F5**

F3: fail the session with `REPLAY_MISMATCH` when the replayed stream is shorter than the emitted count. Cache the stream only after the replay matches.
F2: after a thread starts, take the release proof only from the thread pool. Cancel the run and wait for its proof. If no proof comes, keep the permit held.
F5: return `fenced` and do not wake the coordinator when `recordCompletion` does not return `recorded`.

- [x] **Step 4: Decide F4**

Keep `strategyId: null` in the Re-test run. Keep the Library link in `?strategy=` and the version notice. DI-104 requires the source definition, and a Library item can change after the Search.

- [x] **Step 5: Find the cause of B2–B4 on the official workload**

Run the official runner one time on the old code. Sample the database during the run. Record the permit use, the dispatch order, the lock waits, and the cache reads.

- [x] **Step 6: Fix each cause with a failing test first**

1. Permit fairness: an account at its own limit must not block another account (the design says "eligible account").
2. Paused expiry: a read without a due paused session must not lock session rows.
3. Snapshot cache: keep one snapshot for each evaluation slot. Share one read for concurrent misses.
4. Dispatch: send evaluate jobs in sequence order. Hold the jobs of an account at its permit limit.
5. Harness: a stale Stop that arrives after the valid Stop meets a terminal session. Accept `200` with a terminal status, as `22-api-endpoints.md` specifies.

- [x] **Step 7: Run the official measurement again**

Run `pnpm --filter @crypto-force/engine build`, then `pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts`. Expected: exit code 0 and `passed: true` in `summary.json`.

Status 2026-12-06: run 4 with fixes 1–5 exited with code 0 and passed 16 of 16 checks (`acceptance p95 = 1,661.43 ms`, `control p95 = 1,048.95 ms`, `recovery = 24,511 ms`). See the [Task 40 report](../reports/task-40-phase-5-gate-corrections.md).

- [x] **Step 8: Write the report file and stop**

Follow the Task protocol. Record each red result, each run, and what the commands do not prove.
