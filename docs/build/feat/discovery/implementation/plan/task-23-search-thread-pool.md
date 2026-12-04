# Task 23: Search Thread Pool

Read this file to learn the steps of Task 23, which adds the Search thread pool that gives a stop proof for each candidate run.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-design.md` (the rows `Search thread pool`, `Self-fence`)
- `apps/worker/src/services/backtest-thread-runner.ts` (the functions `defaultWorkerEntryUrl`, `createBacktestThreadPool`, and `finish`), `apps/worker/src/services/backtest-worker-thread.ts`
- `packages/shared/src/types/search-ports.ts` (the interface `SearchEngineArtifactModule`)
- `docs/conventions/testware.md`, `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/search-thread-pool.ts`, `apps/worker/src/search/search-worker-thread.ts`
- Create: `apps/worker/test/search/fixtures/stuck-search-thread.mjs`, `apps/worker/test/search/fixtures/crash-search-thread.mjs`, `apps/worker/test/search/fixtures/error-search-thread.mjs`
- Change: `apps/worker/tsup.config.ts` (add the entry `'search/search-worker-thread': 'src/search/search-worker-thread.ts'`)
- Test: `apps/worker/test/search/search-thread-pool.test.ts`

**Interfaces:**

- Uses: `SearchEngineArtifactModule` from `@crypto-force/shared`. `defaultSearchEngineArtifactPath` from `apps/worker/src/search/artifact-loader.ts`.
- Produces:

```ts
export type SearchThreadOutcome =
  | { kind: 'success'; metrics: { score: number; netReturnPercent: number; maxDrawdownPercent: number; winRatePercent: number; totalTrades: number; profitFactor: number | null; sharpeRatio: number | null } }
  | { kind: 'failure'; code: string; message: string }
  | { kind: 'timeout' } | { kind: 'cancelled' };
export type SearchThreadStopProof = 'thread_idle' | 'thread_terminated';
export interface SearchThreadTask { artifactPath: string; definition: unknown; config: unknown; candles: Float64Array; timeoutMs: number; }
export interface SearchThreadRun { result: Promise<{ outcome: SearchThreadOutcome; stopProof: SearchThreadStopProof }>; cancel(): void; }
export interface SearchThreadTimers { set(ms: number, callback: () => void): () => void; }
export interface SearchThreadPool { run(task: SearchThreadTask): SearchThreadRun; stopAll(): Promise<void>; close(): Promise<void>; busyCount(): number; }
export const SEARCH_FORCE_TERMINATE_MS = 5_000;
export function packSearchCandles(candles: readonly EngineCandle[]): Float64Array;
export function createSearchThreadPool(options: { size: number; workerEntryUrl?: URL; timers?: SearchThreadTimers }): SearchThreadPool;
```

**Rules:**

- Message protocol. Pool to thread: `{ taskId: number, artifactPath, definition, config, candles, cancelBuffer: SharedArrayBuffer }`. Thread to pool: `{ taskId, result }`, where `result` is the return value of `evaluateSearchCandidate`. The thread imports the artifact with `import(pathToFileURL(artifactPath).href)` and keeps one module for each path. It passes `new Int32Array(cancelBuffer)` as `cancelFlag`.
- `packSearchCandles` writes `openTime, open, high, low, close, volume` for each candle into a `Float64Array` on a `SharedArrayBuffer`.
- `run` uses an idle thread or creates one while threads are fewer than `size`. Else it queues the task in FIFO order.
- Result message: the thread becomes idle. The run resolves with the result and `thread_idle`.
- Timeout: at `timeoutMs` the pool stores 1 in the cancel flag. When no result arrives in `SEARCH_FORCE_TERMINATE_MS` more, the pool calls `await worker.terminate()` and resolves `{ kind: 'timeout' }` with `thread_terminated`. A result that arrives in that window resolves as a timeout with `thread_idle`.
- `cancel()` does the same steps as a timeout, with `{ kind: 'cancelled' }`.
- Error/exit without a result starts one teardown promise. Await `worker.terminate()` before resolving THREAD_CRASHED with thread_terminated proof. Error alone is not proof. Exit cannot bypass an outstanding teardown promise. Delete the thread only after teardown.
- `stopAll()` sets the cancel flag of each busy run, then awaits `terminate()` of each busy thread. Each busy run resolves `cancelled` with `thread_terminated`. Queued tasks resolve `cancelled` with `thread_idle`. `stopAll` resolves after all of this.
- `close()` calls `stopAll()` and stops idle threads.
- A run never resolves before its stop proof. Timers come from `options.timers`. The default uses `setTimeout` and `clearTimeout`.

**STOP when:** The thread entry cannot import the artifact under `tsx` in the test.

**Forbidden:** Resolve a run before the result message or before `terminate()` resolves. Reuse `createBacktestThreadPool`.

- [x] **Step 1: Write the failing test**

Write the two fixtures. `stuck-search-thread.mjs` handles each message with `for (;;) {}`. `crash-search-thread.mjs` handles each message with `process.exit(3)`. The error fixture throws `Error('The thread failed.')` on a message. All import parentPort from node:worker_threads. Run `pnpm --filter @crypto-force/engine build`. Create the test with a Testware header and this code:

```ts
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { EngineCandle, SearchEngineArtifactModule } from '@crypto-force/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultSearchEngineArtifactPath } from '../../src/search/artifact-loader';
import { createSearchThreadPool, packSearchCandles, type SearchThreadPool, type SearchThreadTimers } from '../../src/search/search-thread-pool';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const artifactPath = defaultSearchEngineArtifactPath();
const candles: EngineCandle[] = Array.from({ length: 240 }, (_, i) => {
  const close = 100 + 10 * Math.sin(i / 5); const open = 100 + 10 * Math.sin((i - 1) / 5);
  return { openTime: 1767225600000 + i * 3_600_000, open, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1, close, volume: 10, isClosed: true };
});
const definition = { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null };
const config = { pair: 'BTCUSDT', timeframe: '1h', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5, warmupCount: 20, maxCandles: 500000, maxMissingRatio: 0.05 };
function manualTimers() {
  const pending: Array<() => void> = [];
  const timers: SearchThreadTimers = { set: (_ms, callback) => { pending.push(callback); return () => { const i = pending.indexOf(callback); if (i >= 0) pending.splice(i, 1); }; } };
  return { timers, fire: () => { pending.splice(0).forEach((callback) => callback()); } };
}
const task = (timeoutMs = 600_000) => ({ artifactPath, definition, config, candles: packSearchCandles(candles), timeoutMs });
let pool: SearchThreadPool | undefined;
afterEach(async () => { await pool?.close(); pool = undefined; });

it('packs six numbers for each candle in a shared buffer', () => {
  const packed = packSearchCandles(candles.slice(0, 2));
  expect(packed.buffer).toBeInstanceOf(SharedArrayBuffer);
  expect(Array.from(packed.slice(6, 12))).toEqual([candles[1]!.openTime, candles[1]!.open, candles[1]!.high, candles[1]!.low, candles[1]!.close, 10]);
});
it('gives the artifact result with an idle-thread proof', async () => {
  pool = createSearchThreadPool({ size: 1 });
  const direct = ((await import(pathToFileURL(artifactPath).href)) as SearchEngineArtifactModule).evaluateSearchCandidate({ definition, config, candles: packSearchCandles(candles) });
  expect(await pool.run(task()).result).toEqual({ outcome: direct, stopProof: 'thread_idle' });
  expect(pool.busyCount()).toBe(0);
});
it('queues a second task until the only thread is idle', async () => {
  pool = createSearchThreadPool({ size: 1 });
  const results = await Promise.all([pool.run(task()).result, pool.run(task()).result]);
  expect(results.map((r) => r.stopProof)).toEqual(['thread_idle', 'thread_idle']);
});
it('terminates a stuck thread after the timeout and the force window', async () => {
  const clock = manualTimers();
  pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('stuck-search-thread.mjs'), timers: clock.timers });
  const run = pool.run(task());
  clock.fire(); clock.fire();
  expect(await run.result).toEqual({ outcome: { kind: 'timeout' }, stopProof: 'thread_terminated' });
});
it('reports a crashed thread with a terminated-thread proof', async () => {
  pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('crash-search-thread.mjs') });
  expect(await pool.run(task()).result).toEqual({ outcome: { kind: 'failure', code: 'THREAD_CRASHED', message: 'The Search thread stopped without a result.' }, stopProof: 'thread_terminated' });
});
it('does not resolve an error before termination proof', async () => {
  let allow!: () => void; let stopped!: () => void;
  const gate = new Promise<void>(r => {allow=r;}); const proof = new Promise<void>(r => {stopped=r;});
  const original = Worker.prototype.terminate;
  const spy = vi.spyOn(Worker.prototype, 'terminate').mockImplementation(async function(this: Worker) { const code=await original.call(this); stopped(); await gate; return code; });
  try {
    pool=createSearchThreadPool({size:1,workerEntryUrl:fixture('error-search-thread.mjs')});
    let settled=false; const done=pool.run(task()).result; void done.then(()=>{settled=true;});
    await proof; await Promise.resolve(); expect(settled).toBe(false);
    allow(); expect((await done).stopProof).toBe('thread_terminated');
  } finally {allow();spy.mockRestore();}
});
it('stops all busy threads before stopAll resolves', async () => {
  pool = createSearchThreadPool({ size: 2, workerEntryUrl: fixture('stuck-search-thread.mjs') });
  const runs = [pool.run(task()), pool.run(task())];
  await pool.stopAll();
  expect(pool.busyCount()).toBe(0);
  expect(await Promise.all(runs.map((r) => r.result))).toEqual([
    { outcome: { kind: 'cancelled' }, stopProof: 'thread_terminated' },
    { outcome: { kind: 'cancelled' }, stopProof: 'thread_terminated' },
  ]);
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/worker exec vitest run test/search/search-thread-pool.test.ts`
Expected: FAIL on the missing module.

- [x] **Step 3: Implement the pool and the thread entry**

Use the `Rules`. The default `workerEntryUrl` copies the rule of `defaultWorkerEntryUrl` in `backtest-thread-runner.ts`, with the folder `search/` and the file `search-worker-thread`. It works under `tsx` and after `tsup`.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck` and `pnpm --filter @crypto-force/worker build`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the changed files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the pool exports that Task 27 or Task 28 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) resolve the timeout before `await worker.terminate()`. (2) in `stopAll`, do not await `terminate()`. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-23-search-thread-pool.md`.
