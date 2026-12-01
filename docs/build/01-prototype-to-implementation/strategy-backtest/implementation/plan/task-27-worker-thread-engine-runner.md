# Task 27: Worker-thread engine runner

Read this file to build the `worker_threads` execution harness for `@crypto-force/engine` with `SharedArrayBuffer` cooperative cancellation, 25-second forced stop safety net, and 10-minute run timeout.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`.
- `docs/architecture/20-state-machine.md` (section `Vòng đời Backtest Run`).
- `docs/architecture/30-decisions.md` (`ADR-018`).
- `packages/engine/src/index.ts`.
- `packages/engine/src/backtesting/run-backtest.ts`.
- `apps/worker/package.json` and `apps/worker/tsup.config.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `apps/worker/package.json` (ensure `pg` and `@types/pg` are installed for upcoming worker DB/bus tasks).
- Change: `apps/worker/tsup.config.ts` (add worker thread entry `src/services/backtest-worker-thread.ts`).
- Create: `apps/worker/src/services/backtest-worker-thread.ts`.
- Create: `apps/worker/src/services/backtest-thread-runner.ts`.
- Create: `apps/worker/src/services/backtest-thread-runner.test.ts`.

**Interfaces:**

- `apps/worker/src/services/backtest-worker-thread.ts`:
  - Receives `workerData: { definition: ExecutableStrategyDefinition; config: EngineBacktestConfig; candles: EngineCandle[]; cancelBuffer: SharedArrayBuffer }`.
  - Runs `runBacktest` from `@crypto-force/engine` with `shouldCancel: () => Atomics.load(cancelFlag, 0) === 1` and `onProgress` posting `{ type: 'progress', progressPercent }` messages.
  - Posts `{ type: 'completed', output: EngineBacktestOutput }`, `{ type: 'cancelled' }`, or `{ type: 'failed', code: string, message: string }` to `parentPort`.
- `apps/worker/src/services/backtest-thread-runner.ts`:
  - Export `DEFAULT_RUN_TIMEOUT_MS = 600_000` (10 minutes, `BT-81`) and `DEFAULT_FORCE_TERMINATE_MS = 25_000` (`ADR-018`).
  - Export `startBacktestThread(params: { definition; config; candles; onProgress: (percent: number) => void; timeoutMs?: number; forceTerminateMs?: number; workerEntryUrl?: URL }): BacktestThreadHandle`.
  - `BacktestThreadHandle`:
    - `result: Promise<BacktestThreadOutcome>` where outcome is `{ status: 'completed'; output: EngineBacktestOutput; workerThreadMs: number } | { status: 'cancelled'; forced: boolean; workerThreadMs: number } | { status: 'failed'; code: string; message: string; workerThreadMs: number }`.
    - `requestCancel(): void` (sets `Atomics.store(cancelFlag, 0, 1)` and arms `forceTerminateMs` timer calling `worker.terminate()`).
  - Resolve worker entry path cleanly for both `tsx`/Vitest (`.ts`) and built `dist/` (`.js`).

**STOP when:**

- `worker_threads` cannot load the TypeScript entry under Vitest without a clear loader strategy. Document and resolve cleanly inside `backtest-thread-runner.ts` or STOP if the toolchain blocks it.
- The same step fails twice.

**Forbidden:**

- Put database queries, `pg-boss`, or HTTP logic inside `backtest-worker-thread.ts` or `packages/engine`.
- Use fixed `setTimeout` sleeps in tests to guess completion. Use deterministic message hooks or short injected timeout options.
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing runner tests**

Create `apps/worker/src/services/backtest-thread-runner.test.ts` testing:
1. Valid MA crossover definition and synthetic candles complete in `worker_threads`, emit monotonic progress, and return `status: 'completed'` with `output.engineVersion`.
2. Calling `requestCancel()` stops a large candle run cooperatively and resolves `status: 'cancelled'` with `forced: false`.
3. Passing a short `timeoutMs` against a slow test worker entry triggers `worker.terminate()` and resolves `status: 'failed'` with `code: 'BACKTEST_TIMEOUT'`.

Run: `pnpm --filter @crypto-force/worker test -- src/services/backtest-thread-runner.test.ts`.
Expected: FAIL with exit 1 on missing runner module.

- [x] **Step 2: Implement worker thread entry and runner**

Create `apps/worker/src/services/backtest-worker-thread.ts` and `apps/worker/src/services/backtest-thread-runner.ts`.
Update `apps/worker/tsup.config.ts` so `pnpm --filter @crypto-force/worker build` emits both `dist/index.js` and `dist/services/backtest-worker-thread.js`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/worker test -- src/services/backtest-thread-runner.test.ts`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/worker typecheck` and `pnpm --filter @crypto-force/worker build`.
Expected: exit 0.

Run: `pnpm exec eslint apps/worker/src/services/backtest-worker-thread.ts apps/worker/src/services/backtest-thread-runner.ts apps/worker/src/services/backtest-thread-runner.test.ts apps/worker/tsup.config.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5 completion step in `README.md`.
