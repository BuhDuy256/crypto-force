# Task 27 Report: Worker-thread engine runner

Adds the `worker_threads` harness that runs `@crypto-force/engine` with `SharedArrayBuffer` cooperative cancellation, a 25-second force-terminate safety net, and a 10-minute run timeout.

## Scope

- `apps/worker/src/services/backtest-worker-thread.ts` (new).
- `apps/worker/src/services/backtest-thread-runner.ts` (new).
- `apps/worker/src/services/backtest-thread-runner.test.ts` (new).
- `apps/worker/tsup.config.ts` (adds the worker-thread entry).
- `apps/worker/package.json` and `pnpm-lock.yaml` (`pg` and `@types/pg`, for the upcoming worker DB and bus tasks).
- `CHANGELOG.md`, this report, the task file, and the two tracking tables.

No service or job handler calls the runner yet. Task 32 wires it into the `pg-boss` consumer.

## Changes

- `backtest-worker-thread.ts` receives `{ definition, config, candles, cancelBuffer }`, calls `runBacktest` with `shouldCancel: () => Atomics.load(cancelFlag, 0) === 1`, posts monotonic `progress` messages, and posts `completed`, `cancelled`, or `failed` before it exits.
- A `CANCELLED` `BacktestEngineError` becomes the `cancelled` message. Another engine error keeps its `code` and message. A non-engine error becomes `ENGINE_ERROR`.
- `backtest-thread-runner.ts` exports `DEFAULT_RUN_TIMEOUT_MS = 600_000` (BT-81) and `DEFAULT_FORCE_TERMINATE_MS = 25_000` (ADR-018).
- `startBacktestThread` returns `{ result, requestCancel }`. The result resolves only from the worker `exit` event, so `workerThreadMs` includes worker startup and teardown.
- `requestCancel()` sets the flag with `Atomics.store` and arms a force timer that calls `worker.terminate()`. A worker that stops cooperatively reports `forced: false`; a terminated worker reports `forced: true`.
- The run timeout sets the cancel flag, calls `worker.terminate()`, and reports `failed` with `code: 'BACKTEST_TIMEOUT'`.
- A result that is already recorded wins over a pending cancel request (BT-85). A worker failure or crash wins over a pending cancel request.
- The default worker entry is resolved from the `src` or `dist` build root, not from the bundler chunk that contains the runner. In source mode the runner starts the `.ts` entry with `--import tsx`, because the workspace packages export TypeScript source. In built mode it starts `dist/services/backtest-worker-thread.js`.
- `tsup` uses one entry per output path, so the build emits `dist/index.js` and `dist/services/backtest-worker-thread.js`.

`.gitkeep` in `apps/worker/src/services/` stays in place; the change does not delete it.

## Pre-implementation failure evidence

- `pnpm --filter @crypto-force/worker test -- src/services/backtest-thread-runner.test.ts` exited 1 with `Cannot find module './backtest-thread-runner'`.

That run proves only that the runner module was absent. The mutation table below proves that the assertions can fail.

## Mutation evidence

I applied each mutation to the product file, ran the named test, and restored the file. Each mutation made the test exit 1.

| Mutation | Failing test | Failure |
| --- | --- | --- |
| Drop `Atomics.store(cancelFlag, 0, 1)` from `requestCancel`. | `stops a large run cooperatively after the first progress message` | `expected 100 to be less than 100` |
| Make the worker `onProgress` callback a no-op. | `completes the engine run in a worker thread and reports monotonic progress` | `expected 0 to be greater than 1` |
| Set `runTimedOut = false` in the run timeout callback. | `terminates a worker that ignores cancellation and reports BACKTEST_TIMEOUT` | `expected 'WORKER_EXITED' to be 'BACKTEST_TIMEOUT'` |
| Set `forcedTermination = false` in the force-terminate timer. | `force-terminates a worker that ignores the cancellation flag and reports forced true` | `expected false to be true` |
| Skip the completed result when `cancellationRequested` is true. | `keeps a completed result when the cancel request arrives after the last progress` | `expected 'cancelled' to be 'completed'` |
| Remove the `workerError` branch from the exit handler. | `reports a worker crash that happens after a cancel request as failed` | `expected 'cancelled' to be 'failed'` |
| Ignore the post-message failure code in the exit handler. | `reports the engine failure code when the strategy rules are invalid` | `expected 'WORKER_EXITED' to be 'INVALID_STRATEGY_RULES'` |

The timeout, forced-termination, and crash tests replace the worker entry with a data URL that never posts a result. The mutations above change the outcome of that double: when the runner does not mark the run as timed out, the timeout test reports `WORKER_EXITED`; when the force timer does not record a forced termination, the forced test reports `forced: false`.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/worker test -- src/services/backtest-thread-runner.test.ts` | Exit 0. 7 tests passed. |
| `pnpm --filter @crypto-force/worker typecheck` | Exit 0. |
| `pnpm --filter @crypto-force/worker build` | Exit 0. Emitted `dist/index.js` and `dist/services/backtest-worker-thread.js`. |
| `node C:/Users/Duy/AppData/Local/Temp/opencode/built-worker-probe.mjs` | Printed `completed 1.0.0 60` from the built worker entry. |
| `pnpm exec eslint apps/worker/src/services/backtest-worker-thread.ts apps/worker/src/services/backtest-thread-runner.ts apps/worker/src/services/backtest-thread-runner.test.ts apps/worker/tsup.config.ts` | Exit 0. |
| `pnpm exec prettier --check` on the ten changed files (code, manifests, CHANGELOG, and the four documents) | Exit 0. |
| `pnpm check:exports` | Exit 1. The only finding is the pre-existing unused `formatRunTitle` in `apps/web/app/utils/strategy-draft.ts:129`. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. |

## Review findings

An independent `review-change` subagent reported seven findings. All are closed. A follow-up review of the fixes found three more low findings, and all are closed.

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | The test header said only the third test uses the injected worker entry, and it did not name the fault that made the double fail. | The header now names the three tests that use the injected entry and points to the mutation table for the fault evidence. |
| 2 | The cooperative-cancel test called `requestCancel()` before the worker started, so it did not prove cancellation during a run. | The test now waits for the first progress message, calls `requestCancel()`, and asserts that progress stopped below 100 percent. |
| 3 | The exit handler checked a pending cancel request before a worker error, so a crash after a cancel request reported `cancelled`. | The `workerError` branch now runs before the cancel branch. The new crash test fails when the branch is removed. |
| 4 | Expected values came from engine constants and schema text. | `engineVersion` is checked as a semantic version, `candleCount` is tied to the warm-up rule (BT-98) in the header, and the failure message is checked against the prefix from BT-97. |
| 5 | The invalid-rules test had no mutation that made it fail. | A mutation that ignores the post-message failure code makes it fail. The case is in the mutation table. |
| 6 | The header cited BT-85 but no test checked its completed-or-failed behavior, and the header omitted other cited rules. | Added the completed-after-last-progress test and the crash-after-cancel test. The header now cites BT-81, BT-83, BT-84, BT-85, BT-86, BT-97, and BT-98. |
| 7 | The working tree showed `apps/worker/src/services/.gitkeep` deleted, outside the task `Files`. | Restored the file. The final diff does not delete it. |
| 8 | The `workerError` branch ran before `runTimedOut`, so a worker error near the timeout could report `WORKER_EXITED` instead of `BACKTEST_TIMEOUT`. | The `runTimedOut` branch now runs before `workerError`. The crash branch still runs before a pending cancel request. |
| 9 | The report claimed Prettier ran on five changed files, but nine files changed. | The verification table now names the ten changed files after the CHANGELOG entry. |
| 10 | The report's sentence about the injected double did not match the timeout and force mutations, which still call `worker.terminate()`. | Reworded the sentence to describe the outcome and `forced` flag that each mutation changes. |

## What the checks do not prove

- The default `.js` worker entry resolution is not executed as an automated test, because this task does not bundle the runner into `dist/` yet. The built worker entry itself was started once by the probe command, and the resolution code was checked by reading it.
- The timeout tests use a 50 ms injected timeout and a 50 ms force window. They do not prove behavior at the production 10-minute and 25-second values.
- The injected data URL worker never runs the engine. The tests prove the runner's timeout, force-terminate, and crash paths, not an engine run that overruns the timeout while computing.
- No test covers a worker that exits with code 0 without any message and without an error. That path resolves as `WORKER_EXITED`; only the error variant is tested.
- No test covers several worker threads at once, memory use for large candle arrays, or `postMessage` cost near the engine candle limit.
- `pg` and `@types/pg` are installed but no worker database or bus code uses them yet.
- The built worker probe is a one-off command, not part of the test suite.
- `pnpm check:exports` still exits 1 on the pre-existing `formatRunTitle` finding. `pnpm check:docs` still exits 1 only on the pre-existing knowledge deep-dive findings.
