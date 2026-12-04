# Task 27: Evaluate Handler Report

Read this file for the implementation, test evidence, review status, and verification limits.

Status: **Done**. The group is ready for orchestrator acceptance.
One executor implemented Tasks 25 through 28 under the user's grouped execution override.
The implementation follows the task contract and group gate [[1]](#ref-1) [[2]](#ref-2).

## Scope and source revisions

Base commit: `6e020c69458614444d00e3eca37f2722eea7f7b7`.
The initial worktree was clean.
R0 contains the tests and no-op module stubs. R1 contains the first implementation.
R2 stopped at the exports contradiction.
The product owner then approved changes to unused public exports and their owning files.
R3 makes unused Search details internal. It retains real public factories and runtime behavior.
The artifact-loader and candle-codec tests now inspect errors through public calls.
The plan index records the approved scope extension.
No later-group execution protocol changed. Task 29 did not start.

Pre-review source digest: `0ba28c68d39204f52a760b9c5a3bbc8ab6e54ac4528f793b54fb226e2fccf8af`.
The digest covers 21 changed TypeScript files, including tests.
Sort repository paths lexically. Hash each UTF-8 path, NUL, file bytes, and NUL with SHA-256.
Mutation hashes below identify the restored product bytes before final formatting.
Local command logs and hash metadata are in `node_modules/.cache/discovery-group-2/`.
Git ignores those cache files. This report retains the evidence needed for review.

## Commands and results

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts` on R0 | 1 | Expected completed, received ignored. Six tests failed and one passed on the no-op handler. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts` before mutations | 0 | 7 tests passed. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts` for every required mutation | 1 | Assertions below failed. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts` after each restoration | 0 | 7 tests passed before the next mutation. |
| `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts` after the last restoration | 0 | 7 tests passed. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | Shared types passed. Only Worker consumes workerEnvSchema. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Worker types passed after the scope correction. |
| `pnpm --filter @crypto-force/worker build` | 0 | Build passed after final implementation edits. |
| Scoped `pnpm exec eslint` | 0 | All 21 changed TypeScript files passed. |
| `pnpm check:exports` before correction | 1 | 32 unused exports and 22 types. |
| `pnpm check:exports` after correction | 1 | Exactly the accepted baseline: 16 exports and 16 types. No Search finding remains. |

The executor ran `pnpm db:up` once, exit 0.
The engine build ran once before tests needed the artifact, exit 0.
Artifact digest: `bce1a03f36844dc18b0fa65e72b1d9d2adf54e5b662452eec7255b2da559ddc5`.
No engine input changed afterward, so the executor did not rebuild it.
The executor applied existing local migrations with `pnpm db:migrate`, exit 0.
The local startup database lacked Search tables before that command.

The four group files ran separately and sequentially after restoration on R3.
They passed 24 tests: coordinator 6, dispatcher 6, handler 7, manager 5.
Affected regression files passed 104 distinct tests:

- Search ledger 8, artifact loader 6, liveness 5, permits 6, thread pool 10, recovery 5.
- Candle codec 33.
- Backtest worker 9, Backtest thread runner 9, candle loader 13.

The sum is 8 + 6 + 5 + 6 + 10 + 5 + 33 + 9 + 9 + 13 = 104.
Repeated loader, liveness, and pool runs do not add to that total.
Each file used `pnpm --filter @crypto-force/worker exec vitest run test/<path>.test.ts`.
No database test files ran concurrently. No API or Web process started.
No full repository check ran.

## Red and mutation evidence

Expected completed, received ignored. Six tests failed and one passed on the no-op handler.
Missing-module collection failures do not count as behavioral evidence.
The handler's initial barrier timeout also does not count as assertion evidence.
The repeated fencing mutation failed assertions after that barrier completed.

| Mutation | Failing assertion |
| --- | --- |
| Always release with thread_idle | Expected thread_terminated, received thread_idle. |
| Map THREAD_CRASHED to deterministic | Expected transient_failure, received final_failure. |
| Remove the fencing checks | Expected fenced, received completed. |

- `27-proof`: source `b1e2dcfda006fc199f1b5a3af7346296b4d359da95b1278b0995726f6cc3f0ca`, mutant exit 1, restored exit 0.
- `27-crash`: source `b1e2dcfda006fc199f1b5a3af7346296b4d359da95b1278b0995726f6cc3f0ca`, mutant exit 1, restored exit 0.
- `27-fence`: source `b1e2dcfda006fc199f1b5a3af7346296b4d359da95b1278b0995726f6cc3f0ca`, mutant exit 1, restored exit 0.
- `27-strict`: source `b1e2dcfda006fc199f1b5a3af7346296b4d359da95b1278b0995726f6cc3f0ca`, mutant exit 1, restored exit 0.

An extra permissive-envelope mutation made the strict-payload test fail.
Expected ignored, received completed. The restored handler passed seven tests.

The required mutations changed product code one at a time.
Each restored test file passed before the next mutation.
The executor repeated the mutations after the approved scope correction and retained source hashes.

## Review correction evidence

The extra regression has one new assertion failure before the correction.
Expected `{ state: 'held', release_proof: null }` while the thread barrier remained closed.
The broken handler returned `{ state: 'released', release_proof: 'thread_idle' }`.
The ownership guard now rejects a concurrent duplicate before any permit operation.
Its finally block removes the guard after the first execution finishes.
The production bootstrap creates one handler for all evaluate jobs.

The source digest for all repeated handler mutations is `c78dbe40588f86ea98ac598e7a1bed42ef853f98687303c92934eaa08f288da8`.
Each of proof, crash, fence, strict, defer, and duplicate mutants exited 1.
Each restored handler file exited 0 with eight tests.
Local details are in v4-mutation-results.json and its matching logs.
The duplicate mutation again produced the premature-release assertion failure.
The defer mutation used zero milliseconds and failed the one-second schedule assertion.
The latest handler test command passed all eight tests after restoration.

A scoped lint retry replaced an assertion on a tainted mock with a thread-boundary observation counter.
The test still asserts one thread and the held permit before releasing the thread barrier.
One final Prettier check required formatting this test. The final gate checks it again.

## Retries and limitations

Initial task and skill path reads failed. The documented plan paths and global TDD path resolved them.
One patch request failed validation before any file write.
The first Worker typecheck exited 1. The final typecheck exited 0.
The executor corrected a malformed Backtest call and payload union narrowing.
Backtest queue options and the Backtest handler remain unchanged in the final diff.
Initial scoped ESLint invocations exited 1. The final invocation exited 0.
Corrections cover PowerShell argument expansion, typed database reads, fixture guards, and assertion forms.
One coordinator test exceeded the default five-second timeout.
Database tests now permit sixty seconds. They do not wait for wall-clock time.
One log wrapper could not print Unicode. Its retry uses UTF-8.
A database probe had a shell-quoting error. The corrected stdin probe read the actual schema state.

The exports contradiction caused the only unresolved STOP at R2.
The product owner approved its scope correction. The corrected check retains the accepted baseline.
No new exports exception applies.
The tests do not measure concurrent coordinator throughput or recovery latency.
The startup check uses a shutdown event on Windows. It does not test external Unix signal delivery.

## Final source and verification

Final source digest: `3eec05151e665a0f39ca17d571cbfd75f75bbfad8a7c51a7b71cb276e2d2dac4`.
This digest uses the same twenty-one-file algorithm as the pre-review digest.
Latest per-file group results total 25 tests: coordinator 6, dispatcher 6, handler 8, manager 5.
Only the handler changed after review, so only its affected checks repeated.
The three other group files retain their passed R3 results.
The 104 distinct regression results above remain applicable.

Final Worker typecheck and the affected scoped ESLint passed with exit 0.
The Worker build repeated after the handler correction and passed with exit 0.
The engine artifact did not change, so no engine rebuild ran.
The exports result remains exactly the accepted sixteen values and sixteen types.
No public export changed after that check.
Graphify updated after final code edits. It reports unsupported-file warnings without a fatal error.
The final documentation gate compares check:docs with the accepted twenty-eight-problem baseline.
The final response records its exit result and the scoped Prettier and STE results.
No whole-repository check ran.

## Independent review and closure

One fresh reviewer inspected the complete group diff, including untracked files.
The reviewer had no inherited implementation conversation.
The first review found a duplicate-delivery permit race and a scheduling-dependent defer assertion.
The executor added a per-handler ownership guard before the first await.
The executor added a PostgreSQL regression with controlled acquisition and thread barriers.
Before the correction, the regression expected held and received released while the thread remained active.
After the correction, the handler file passed eight tests.
The defer assertion now uses database timestamps before and after the operation.
The executor repeated the affected mutations, typecheck, build, lint, and startup check.
The same reviewer checked both corrections and reported no remaining finding.
The executor made no file edits during either review pass.

The correct workflow enforces the permit correction at its state owner and through a regression test.
No Lesson Learned, global instruction, or lint rule changed.
The approved scope extension resolves the exports STOP.
No unresolved issue blocks this group. Phase 5 remains Active, and Task 29 remains Pending.
The user authorized commit and push after completion.
The final response records the actual commit and push result.

## References

1. <a id="ref-1"></a>[Task 27: Evaluate Handler](../plan/task-27-evaluate-handler.md)
2. <a id="ref-2"></a>[Discovery, Leaderboard, and Continuous Loop Implementation Plan](../README.md)
