# Task 34: Cleanup and Account Deletion Report

Read this file for cleanup, account fencing, and the Group 5 verification evidence.

Status: **Done**. Implementation, the verification gate, and independent review pass.
Task 35 remains Pending. This group implements Task 34 only [[1]](#ref-1).

## Scope and prerequisites

Base commit: `41b7846` on `feat/discovery`.
The initial working tree was clean. HEAD and upstream had zero commits of difference.
The configured upstream remote is `https://github.com/BuhDuy256/crypto-force.git`.
Reports 31 through 33 contain no unresolved blocking finding.
Both Phase 5 designs and the required task references informed this implementation.
No applied migration, Auth endpoint, foreign key, Web protocol, or Library implementation changes.

The task Files block owns the migration, repository, scheduler, bootstrap, and two database test files.
Generated metadata includes `meta/0008_snapshot.json` and the journal entry.
One scope extension adds `apps/worker/test/search/search-cleanup.test.ts`.
That file checks batching, timers, overlap, failure logs, and stop drainage through the repository port.
The task file, this report, the implementation index, the report index, and CHANGELOG also change.

## Migration and behavior

`pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name=search_cleanup_and_account_fence` exits 0.
The generator creates `0008_search_cleanup_and_account_fence.sql` and journal index 8.
The implementation uses those generated names and metadata.
Only the designated API and Worker test databases rebuild from migrations.
The development database receives no migration or destructive test operation.

The BEFORE DELETE user trigger locks capacity, schedule, ordered sessions, snapshots, candidates, attempts, and permits.
It fences epochs and command revisions, cancels dispatch, and detaches permit references before deleting sessions.
Held permits become quarantined. Released proof and existing quarantine remain unchanged.
The token, process incarnation, and host survive deletion for release proof.
Sessions delete before the account cascade deletes snapshots. Account operations delete through the existing cascade.
The trigger creates no terminal notification.

Cleanup skips deleting users through KEY SHARE SKIP LOCKED.
It calls search_finish_session for overdue Paused sessions and starts their fresh 30-day retention.
It expires operation rows before deleting terminal sessions and retains their immutable metadata.
It detaches and quarantines held permits before ledger deletion.
Snapshot deletion requires NOT EXISTS of every session reference.
Artifact collection follows snapshot deletion, retains referenced artifacts, and excludes the registered current digest.
A null protected digest skips artifact collection.

The scheduler uses batches of 100 and an hourly interval of 3600000 milliseconds.
It starts after artifact registration, shares an active sweep promise, and drains batches until fewer than 100 delete.
Shutdown awaits cleanup before closing the Worker pool.
Worker logs use SEARCH_CLEANUP_COMPLETE and SEARCH_CLEANUP_FAILED without raw database errors.
PostgreSQL logs SEARCH_CLEANUP_OVERDUE with oldest_expired_age_ms before deletion.
The observed test log includes oldest_expired_age_ms=86400004 for a fixture overdue by one day.

## Red evidence and retries

| Run | Exit | Evidence |
| --- | --- | --- |
| Initial API cleanup file | 1 | Five tests reach the absent search_cleanup_expired function. This does not prove their later assertions. |
| Initial Worker account file | 1 | Quarantine remains held, account links remain, and later tests expose fixture leakage. |
| Worker after fixture isolation | 1 | Three failures: missing quarantine, released-link detachment, and absent cleanup function. One capacity test passes. |
| Initial scheduler file | 1 | Two tests fail on the absent scheduler module. |

Each Worker test resets permits, schedule, and capacity in its disposable database before creating its own account.
The first edit hook rejects an unsafe pg assignment. A typed query resolves it.
The scheduler draft uses Promise.withResolvers, which the workspace TypeScript library does not expose.
A local deferred helper replaces that unsupported method.
The final scoped lint first rejects expect.any assignment, void helper arguments, and two blank lines.
A boolean quarantine-time query, undefined helper arguments, and ESLint autofix resolve those errors.
No assertion or rule weakens to accept a failure.

The first mutation command uses unsupported --setupFiles and exits 1 before tests.
The next temporary configuration fails dependency lookup from the root cache and exits 1.
Per-workspace ignored configurations resolve imports and execute the mutations.
The first startup command cannot find python. The uv run python -I command succeeds.

## Mutation evidence

Each mutation runs alone. The relevant complete test file passes after restoration before the next mutation.
SQL mutants replace functions only in a disposable test database through an ignored Vitest setup file.
The committed migration bytes never change after the first migration test.
The capacity and scheduler faults temporarily change source, then restore its exact saved bytes.

| Fault | Exit | Failing assertion | Restored result |
| --- | --- | --- | --- |
| Required snapshot NOT EXISTS removal | 1 | The cleanup promise rejects instead of resolving, with FK 23503 protecting the retained Retry snapshot. | API 5 pass, exit 0. |
| Required trigger quarantine removal | 1 | The permit state is held instead of quarantined. | Worker 4 pass, exit 0. |
| Artifact protection removal | 1 | Null-digest artifact count is 0 instead of 2. | API 5 pass, exit 0. |
| Paused terminal-call removal | 1 | The row remains paused with no fresh retention instead of failed with PAUSED_EXPIRED. | API 5 pass, exit 0. |
| Tombstone deletion | 1 | Operation metadata is empty instead of the retained original row. | API 5 pass, exit 0. |
| Snapshot deletion removal | 1 | The unreferenced snapshot count is 1 instead of 0. | API 5 pass, exit 0. |
| Cleanup quarantine removal | 1 | The expired-session permit is held instead of quarantined. | Worker 4 pass, exit 0. |
| Quarantine excluded from capacity | 1 | The next permit is granted instead of wait while the original process is alive. | Worker 4 pass, exit 0. |
| Scheduler overlap protection removal | 1 | Limits are [100,100] instead of [100] while the first batch remains pending. | Scheduler 2 pass, exit 0. |
| Scheduler safe code replacement | 1 | The error log lacks SEARCH_CLEANUP_FAILED. | Scheduler 2 pass, exit 0. |

The required snapshot SQL mutant SHA-256 is `a49bb9e466f673695411b03277e39cdae9900eeda4a350ef95532c4c4b915119`.
The required quarantine SQL mutant SHA-256 is `89397d06b7d315da28a998892a98fa53eba3d363f5220fbce01fd775851fae92`.
The first full snapshot-mutant run fails five tests because the retained source rolls back each later global sweep.
A focused rerun isolates the retained-Retry assertion and records its FK rejection directly.

## Verification gate

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | Existing PostgreSQL container is Running. The group does not stop it. |
| `pnpm --filter @crypto-force/api test -- test/search/search-cleanup-race.test.ts` | 0 | 5 tests after the final mutation restoration. |
| `pnpm --filter @crypto-force/worker test -- test/search/search-account-deletion.test.ts` | 0 | 4 tests after restoration and the scoped lint correction. |
| `pnpm --filter @crypto-force/worker test -- test/search/search-cleanup.test.ts` | 0 | 2 tests after scheduler restoration and the scoped lint correction. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API checked separately. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Worker checked separately, including the final test correction. |
| `pnpm --filter @crypto-force/worker build` | 0 | All three Worker runtime entries build. |
| `uv run python -I node_modules/.cache/discovery-group-5/run-startup.py` | 0 | Built Worker registers, completes startup cleanup, starts Search, and shuts down with exit 0. |
| Scoped ESLint with --fix after correction | 0 | Six changed TypeScript files. |

The database files run separately and sequentially.
The final count is 5 API tests plus 4 Worker database tests plus 2 scheduler tests, or 11 distinct tests.
Repeated runs do not increase that count.
Artifact checks cover referenced, non-current unreferenced, protected current, and null-digest behavior.
Expiry checks cover reads, candles, candidate detail, audit, attempts, Save, Re-test, and Retry before cleanup.
The cleanup test retains the Library copy and the operation digests, owner, and resource ID.
Worker checks cover process-death proof, live quarantine capacity, wrong-process denial, and original-process detached release.
Late completion returns fenced and creates no attempt row. Account deletion creates no terminal notification.
The race waits for PostgreSQL blocking state, then commits expiry. It uses no fixed sleep.

## Source attribution and limits

Migration SHA-256: `424db565ecc44b66bbba5cccc4a2abbb3b8af3cc62ff12706e66cfffb19ebe05`.
Bootstrap SHA-256: `90bf7ec7c292ab42d7b7092d5b8b1f8f0b7aaf445fac6cddbb8292ceace5dd75`.
Scheduler SHA-256: `81648610994956b1898e96cd10e3e2d96b871bf5c40804270681d6993afd98cb`.
Cleanup repository SHA-256: `07c8475a80009e4aa8231ed9480cfdffa7924e7d1440f27e4dcb354f809a67df`.
Ignored startup evidence resides in node_modules/.cache/discovery-group-5/.
The startup driver points only to the Worker test database and stops only its own process.
It emits SIGTERM after both Search startup and cleanup completion logs. The 60-second bound guards a hung process.
Exit is 0, forced cleanup is false, and PID 10324 no longer exists after exit.
Windows process.emit exercises the signal handler. It does not prove operating-system signal delivery.

Lock ordering, account deletion during a sweep, and concurrent artifact registration also receive source review.
The two Retry cases do not prove every account-delete or artifact-registration interleaving.
The tests do not measure cleanup throughput or a production 24-hour deletion bound.
No browser, Playwright, full-repository check, or development migration runs.
Public package exports and dependency boundaries do not change, so check:exports does not run.

## Review and closure

One fresh reviewer inspected the complete diff, generated metadata, conventions, lessons, and verification evidence.
The reviewer had no inherited implementation conversation. No file changed during review.
The review found no blocking issue under the accepted Task 34 contract.
All review checklist items and the SQL and Worker lifecycle boundaries have no finding.

Deployment requires one current build digest across API and Worker processes.
With simultaneous builds, cleanup can delete another build's registered artifact before a snapshot references it.
The fixed single-digest interface does not track other live builds.
Rolling deployment between builds needs a separate design decision.
`graphify update .` exits 0 after the final code edits. The graph contains 9244 nodes.
Scoped ESLint exits 0 on all six changed TypeScript files.
Scoped Prettier exits 0 on the changed code, task, report, indexes, and CHANGELOG.
`pnpm check:docs` exits 1 with 28 findings in the accepted knowledge subtree.
The final comparison matches all 28 diagnostics against the saved Group 4 baseline, with no addition or removal.
English STE exits 0 on this report, the new messages, and the proposed commit message.
Three passive-state advisories remain. No hard violation remains.
Vietnamese STE exits 0 on the new CHANGELOG entry.
The project skill lacks ste-lint-vi.py. The shared global skill supplies that script.
CHANGELOG contains 43 lines. `git diff --check` exits 0.
Proposed commit: `feat: add Search cleanup and account deletion fencing`.

## References

1. <a id="ref-1"></a>[Task 34: Cleanup and Account Deletion](../plan/task-34-cleanup-and-account-deletion.md)
