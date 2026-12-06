# Task 39: Independent Phase Review

Read this file to learn the steps of Task 39, which checks the Phase 5 exit gate and records whether Phase 5 can close.

**Type:** Diagnosis

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `plan/phase-5-design.md` (the heading `Verification gate`)
- `plan/phase-5-wave-2-design.md` (Wave 1 acceptance and Wave 2 decisions)
- `docs/UCs/discovery.md` (all functional rules)
- `docs/UCs/quality-attributes.md` (Search freshness, recovery, and convergence)
- `docs/conventions/code.md`, `docs/conventions/testware.md`, `docs/conventions/docs.md`, `docs/conventions/architecture.md`
- `reports/README.md` and the Phase 5 reports it indexes
- `docs/testing/evidence/discovery/phase-5-convergence/manifest.json`, `summary.json` in the same folder
- `.agents/skills/review-change/SKILL.md`, `.agents/skills/verification-before-completion/SKILL.md`

**Files:**

- Change: `docs/build/feat/discovery/implementation/README.md` (Phase 5 gate, task status, and next revision)
- Create: `docs/build/feat/discovery/implementation/reports/task-39-independent-phase-review.md`
- Change: `docs/build/feat/discovery/implementation/reports/README.md`
- No product, test, architecture, migration, or evidence changes in this diagnosis task

**Interfaces:** No new exports. Inputs are the retained source, scoped verification, task reports, and raw evidence.

**STOP when:** Any gate row fails or lacks evidence. Keep Phase 5 Active, leave Task 39 Pending, and record the blocker and its owning module. The report exists even when the phase cannot close.

**Forbidden:** Convert absent evidence to a pass. Change a test expectation to close the gate. Start Phase 6 benchmarks here.

- [x] **Step 1: Inventory the accepted work**

Run `git status --short` and `git log -n 30 --oneline`.
Expected: exit code 0. Record the source HEAD and dirty paths. a dirty tree is not itself a failure.
Read reports 14 to 38 in task order. Build `Task | Artifact | Scoped checks | Red or mutation evidence | Independent review | Open finding`.
For each task, check its artifact exists and matches the final exported names. An execution report alone does not prove the current source.

- [x] **Step 2: Check the requirement coverage**

Build `Behavior | Requirement source | Production entry | Test | Retained evidence | Result`.
Cover generation, preflight, replay, lifecycle, and both retry kinds. Cover ranking, detail, Re-test, Save, history, notifications, audit, attempts, and candles. Cover owner/expiry, deletion, artifact replay, self-fence, fairness, and cleanup.
Use this decision table:

| Signal | Action |
| --- | --- |
| Requirement, source, assertion, and evidence agree | Mark the behavior Verified |
| A test exists but has no defect or mutation evidence | Mark Unverified and name the missing proof |
| A source path contradicts the requirement | Mark Failed and name the smallest owning module |
| A claimed measurement has no raw samples or clock bounds | Mark Unverified |
| No row matches | Add the item to the report. Do not change it. |

- [x] **Step 3: Run the phase gate**

Run `pnpm check:docs` and `pnpm check:exports`.
Expected: only the accepted unchanged baselines. No unused Wave 2 export is accepted at the final gate.
Run these commands sequentially:

```bash
pnpm --filter @crypto-force/api typecheck
pnpm --filter @crypto-force/worker typecheck
pnpm --filter @crypto-force/engine typecheck
pnpm --filter @crypto-force/shared typecheck
pnpm --filter @crypto-force/web typecheck
```
Expected: exit code 0 for each workspace. Do not run `pnpm check`.
Run each Search database test separately:

```bash
while IFS= read -r file; do pnpm --filter @crypto-force/api test -- "${file#apps/api/}" || exit 1; done < <(rg --files apps/api/test/search -g "*.test.ts")
while IFS= read -r file; do pnpm --filter @crypto-force/worker test -- "${file#apps/worker/}" || exit 1; done < <(rg --files apps/worker/test/search -g "*.test.ts")
```
Run the changed Search Web and engine tests with the commands in their reports. Expected: exit code 0 for each scoped run.
Run each of the two Discovery Playwright specs separately with `--config playwright.discovery.config.ts --workers=1`.
Expected: exit code 0. This task does not rerun throughput benchmarks.
Run Prettier and the STE linter on the changed plan/report files. Expected: exit code 0. Retain command exit codes. do not paste full logs.

- [x] **Step 4: Request the independent review**

Use a new reviewer with only the final diff, applicable conventions, lesson scopes, and the evidence from Step 3. Apply the `review-change` checklist. Include untracked artifacts in the review input.
Ask it to inspect fencing, terminal immutability, operation-before-preflight, retained snapshot cleanup, permit proof, revision merging, same-snapshot reads, source-pinned Re-test, and measurement scope. The reviewer does not implement fixes.
If it finds a product problem, stop this task and record a follow-up task under the owning module. Do not widen this diagnosis task into an unreviewed fix.

- [x] **Step 5: Decide the phase state**

Build `Gate | Required evidence | Result | Limitation` with these rows:

| Gate | Required evidence |
| --- | --- |
| Durable behavior | Verified coverage for every in-scope behavior from Step 2 |
| Artifact replay | Retained artifact test with digest/ABI/Node checks and no source fallback |
| Fencing and capacity | Crash/race tests, quarantined permit proof, zero post-terminal acceptance |
| Freshness | Raw visible-tab samples at the specified load, p95 upper bound below 2,000 ms, zero rollbacks |
| Recovery | Different PID/incarnation, same snapshot, no lost/duplicate accepted rows, recovery at most 60,000 ms |
| Control convergence | Two tabs per account, p95 upper bound below 2,000 ms and immutable terminal ledger |
| Browser flow | Real Discovery to Save/Re-test and owner/expiry specs pass |
| Source and docs | Scoped checks match baselines, architecture agrees with source, no open review finding |

Only when every row passes, mark Phase 5 Done and Phase 6 Active. Set Next revision to the Phase 6 scope: generator extensibility proof, throughput/latency benchmarks, measured queue bottleneck decision, and CV evidence. Do not create Phase 6 task files in this task.
If any row fails or is unverified, keep Phase 5 Active and Task 39 Pending. Write the report with its blockers. Do not execute the successful-completion status updates of the default Task protocol.

- [x] **Step 6: Write the report file and stop**

Use `reports/task-39-independent-phase-review.md`. Include the coverage and gate tables, exact blockers, review result, source revision, and limits of the evidence. A successful report marks Task 39 Done. a blocked report leaves it Pending. Send the phase decision to the user.
