# Task 27: Evaluate Handler

Read this file to learn the steps of Task 27, which runs one Search candidate attempt from a `search.evaluate` job.

**Type:** Code

**Execution status:** Done after the approved scope extension and grouped verification gate. See the [report](../reports/task-27-evaluate-handler.md).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Worker repository interface`, `Worker test fixtures`)
- `docs/architecture/23-security.md` (the heading `Worker và xóa account`)
- `apps/worker/src/search/search-thread-pool.ts`, `apps/worker/src/repositories/worker-search-permit.repository.ts`
- `apps/worker/src/jobs/backtest.handler.ts` (the handler shape and the logger fields)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/snapshot-candles.ts`, `apps/worker/src/jobs/search-evaluate.handler.ts`
- Test: `apps/worker/test/search/search-evaluate-handler.test.ts`

**Interfaces:**

- Uses: `searchJobPayloadSchema` from `@crypto-force/shared`. `WorkerSearchRepository` (`startAttempt`, `recordCompletion`), `createWorkerSearchPermitRepository`, `createWorkerSearchDispatchRepository` (`deferEvaluate`), `SearchArtifactLoader`, `SearchThreadPool`, `SearchThreadOutcome`, `packSearchCandles`, `decodeCandleSnapshot`. Fixtures from `apps/worker/test/support/search-database.ts`.
- Produces:

```ts
// apps/worker/src/search/snapshot-candles.ts
export function createSnapshotCandleCache(options: { pool: Pool; capacity?: number }): { load(snapshotId: string, candleDigest: string): Promise<Float64Array> };
// apps/worker/src/jobs/search-evaluate.handler.ts
const SEARCH_PERMIT_WAIT_MS = 1_000;
export type SearchEvaluateResult = 'completed' | 'waiting' | 'fenced' | 'ignored';
export interface SearchEvaluateHandlerDependencies {
  repository: Pick<WorkerSearchRepository, 'startAttempt' | 'recordCompletion'>;
  permits: Pick<WorkerSearchPermitRepository, 'acquirePermit' | 'releasePermit'>;
  dispatch: { deferEvaluate(input: { dispatchId: string; delayMs: number }): Promise<void> };
  artifactLoader: Pick<SearchArtifactLoader, 'load'>;
  threadPool: Pick<SearchThreadPool, 'run'>;
  snapshotCandles: { load(snapshotId: string, candleDigest: string): Promise<Float64Array> };
  liveness: { processIncarnation: string; hostId: string; isFenced(): boolean };
  wake(sessionId: string): void;
  now?: () => number;
  logger: Logger;
}
export function createSearchEvaluateHandler(dependencies: SearchEvaluateHandlerDependencies): (payload: unknown) => Promise<SearchEvaluateResult>;
```

**Rules:**

- `snapshotCandles.load` reads `search_candle_chunks` of the snapshot ordered by `chunk_index`, calls `decodeCandleSnapshot(chunks, candleDigest)`, and returns `packSearchCandles`. It keeps the last `capacity` (default 2) snapshots by snapshot ID.
- The handler does these steps in order:
  1. Parse with `searchJobPayloadSchema`. A failure or `kind` other than `evaluate` gives `ignored`.
  2. `liveness.isFenced()` gives `fenced`. No permit and no thread.
  3. `acquirePermit`. `wait`: `deferEvaluate({ dispatchId, delayMs: SEARCH_PERMIT_WAIT_MS })`, give `waiting`. `fenced`: give `fenced`.
  4. `startAttempt({ attemptToken, coordinatorEpoch: BigInt(payload.coordinatorEpoch) })`. `fenced`: release the permit with `thread_idle`, give `fenced`.
  5. `artifactLoader.load(started.buildDigest)`. An error records a final failure `ARTIFACT_UNAVAILABLE`.
  6. `snapshotCandles.load(started.snapshotId, started.candleDigest)`. An error records a final failure `SNAPSHOT_INVALID`.
  7. Recheck `isFenced` after each awaited load and immediately before `threadPool.run`, with no intervening await. If fenced, release with `thread_idle`, start nothing, and return `fenced`. Else `threadPool.run({ artifactPath, definition, config, candles, timeoutMs: max(0, deadlineAt - now()) })`. `config` is `{ pair, timeframe, capitalUsd, feePercent, slippageBps }` of `started.evaluation`, `warmupCount: started.warmupCount`, `maxCandles: 500000`, `maxMissingRatio: 0.05`.
  8. Map the outcome with the table below, then `recordCompletion`.
  9. Always release the permit after steps 4 to 8, also when step 8 throws. Use the stop proof of the run, or `thread_idle` when no thread ran.
  10. `wake(sessionId)`, give `completed`. A `cancelled` outcome records nothing and gives `fenced`.

| Thread outcome | `SearchAttemptOutcomeInput` |
| --- | --- |
| `success` | `{ kind: 'success', metrics }` |
| `failure` with code `THREAD_CRASHED` | `{ kind: 'failure', failure: 'transient', code, message }` |
| `failure` with another code | `{ kind: 'failure', failure: 'deterministic', code, message }` |
| `timeout` | `{ kind: 'failure', failure: 'timeout', code: 'CANDIDATE_TIMEOUT', message: 'The candidate evaluation reached the time limit.' }` |
| `cancelled` | No completion |

- Logs contain the job IDs, the result, and failure codes only. No definition, candle, or metric value.

**STOP when:** Task protocol only.

**Forbidden:** Trust `userId` or the epoch of the payload without the database checks of `acquirePermit` and `startAttempt`. Release a permit before the run resolves.

- [x] **Step 1: Write the failing test**

Create the test with a Testware header and this code:

```ts
import { randomUUID } from 'node:crypto';
import type { SearchJobPayload } from '@crypto-force/shared';
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createSearchEvaluateHandler } from '../../src/jobs/search-evaluate.handler';
import { createWorkerSearchDispatchRepository } from '../../src/repositories/worker-search-dispatch.repository';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import type { SearchThreadOutcome, SearchThreadStopProof, SearchThreadTask } from '../../src/search/search-thread-pool';
import { createSnapshotCandleCache } from '../../src/search/snapshot-candles';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool; const processIncarnation = randomUUID();
beforeAll(async () => {
  pool = await createSearchTestDatabase();
  await pool.query("INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')", [processIncarnation]);
}, 60_000);
beforeEach(async () => { await pool.query("UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'thread_idle' WHERE state <> 'released'"); });
afterAll(async () => { await pool.end(); });
const metrics = { score: 1.5, netReturnPercent: 2, maxDrawdownPercent: -1, winRatePercent: 60, totalTrades: 4, profitFactor: 1.2, sharpeRatio: null };
function handler(outcome: SearchThreadOutcome, stopProof: SearchThreadStopProof = 'thread_idle', fenced = false, load?: () => Promise<{path: string; module: never}>, isFenced = () => fenced) {
  const run = vi.fn((_: SearchThreadTask) => ({ result: Promise.resolve({ outcome, stopProof }), cancel: () => undefined }));
  const wake = vi.fn();
  const handle = createSearchEvaluateHandler({
    repository: createWorkerSearchRepository(pool), permits: createWorkerSearchPermitRepository(pool), dispatch: createWorkerSearchDispatchRepository(pool),
    artifactLoader: { load: load ?? (() => Promise.resolve({ path: '/artifact.mjs', module: {} as never })) }, threadPool: { run },
    snapshotCandles: createSnapshotCandleCache({ pool }), liveness: { processIncarnation, hostId: 'host-a', isFenced },
    wake, logger: pino({ level: 'silent' }),
  });
  return { handle, run, wake };
}
async function job(count = 1): Promise<SearchJobPayload[]> {
  const repo = createWorkerSearchRepository(pool); const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const jobs: SearchJobPayload[] = [];
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const a = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence, identity: `id-${sequence}`, definition: { kind: 'rsi', period: 13 + sequence, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null } } });
    if (a.kind !== 'admitted') throw new Error(a.kind);
    jobs.push({ kind: 'evaluate', dispatchId: a.dispatchId, sessionId: s.sessionId, userId: s.userId, coordinatorEpoch: String(lease.coordinatorEpoch), enqueuedAt: new Date().toISOString(), candidateId: a.candidateId, attemptNo: 1, attemptToken: a.attemptToken });
  }
  return jobs;
}
const token = (p: SearchJobPayload) => (p.kind === 'evaluate' ? p.attemptToken : '');
const attempt = async (p: SearchJobPayload) => (await pool.query('SELECT * FROM search_attempts WHERE attempt_token = $1', [token(p)])).rows[0];
const permit = async (p: SearchJobPayload) => (await pool.query('SELECT * FROM search_permits WHERE attempt_token = $1', [token(p)])).rows[0];

it('runs the attempt, records success, and releases the permit with the thread proof', async () => {
  const [p] = await job(); const h = handler({ kind: 'success', metrics });
  expect(await h.handle(p!)).toBe('completed');
  expect(h.run.mock.calls[0]![0]).toMatchObject({ artifactPath: '/artifact.mjs', config: { pair: 'BTCUSDT', timeframe: '1h', warmupCount: 1, maxCandles: 500000, maxMissingRatio: 0.05 } });
  expect(h.run.mock.calls[0]![0].candles.length).toBe(30);
  expect(await attempt(p!)).toMatchObject({ state: 'completed', outcome: 'success' });
  expect(await permit(p!)).toMatchObject({ state: 'released', release_proof: 'thread_idle' });
  expect(h.wake).toHaveBeenCalledWith(p!.sessionId);
});
it('defers the dispatch by one second when the permit must wait', async () => {
  const [first, second] = await job(2);
  await pool.query('INSERT INTO search_account_schedule (user_id, limit_count) VALUES ($1, 1) ON CONFLICT (user_id) DO UPDATE SET limit_count = 1', [first!.userId]);
  const h = handler({ kind: 'success', metrics });
  await createWorkerSearchPermitRepository(pool).acquirePermit({ attemptToken: token(first!), processIncarnation, hostId: 'host-a' });
  expect(await h.handle(second!)).toBe('waiting');
  expect(h.run).not.toHaveBeenCalled();
  const row = (await pool.query("SELECT state, available_at > statement_timestamp() + interval '900 milliseconds' AS later FROM search_dispatch WHERE id = $1", [second!.dispatchId])).rows[0];
  expect(row).toEqual({ state: 'pending', later: true });
});
it('records a thread crash as a transient failure and releases with the terminate proof', async () => {
  const [p] = await job(); await handler({ kind: 'failure', code: 'THREAD_CRASHED', message: 'The Search thread stopped without a result.' }, 'thread_terminated').handle(p!);
  expect(await attempt(p!)).toMatchObject({ outcome: 'transient_failure', retry_kind: 'candidate' });
  expect((await permit(p!)).release_proof).toBe('thread_terminated');
});
it('records a timeout as a final failure', async () => {
  const [p] = await job(); await handler({ kind: 'timeout' }, 'thread_terminated').handle(p!);
  expect(await attempt(p!)).toMatchObject({ outcome: 'final_failure', failure_code: 'CANDIDATE_TIMEOUT' });
});
it('starts no thread and takes no permit when the process is fenced', async () => {
  const [p] = await job(); const h = handler({ kind: 'success', metrics }, 'thread_idle', true);
  expect(await h.handle(p!)).toBe('fenced'); expect(h.run).not.toHaveBeenCalled(); expect(await permit(p!)).toBeUndefined();
});
it('starts no thread when fencing occurs during artifact load', async () => {
  const [p] = await job(); let fenced = false; let loaded!: (v: {path:string;module:never}) => void; let entered!: () => void;
  const waiting = new Promise<void>(r => { entered = r; });
  const pending = new Promise<{path:string;module:never}>(r => { loaded = r; });
  const h = handler({kind:'success',metrics}, 'thread_idle', false, () => {entered();return pending;}, () => fenced);
  const done = h.handle(p!); await waiting; fenced=true; loaded({path:'/artifact.mjs',module:{} as never});
  expect(await done).toBe('fenced'); expect(h.run).not.toHaveBeenCalled();
  expect((await permit(p!)).state).toBe('released');
});
it('ignores a payload that is not a strict evaluate job', async () => {
  const [p] = await job(); expect(await handler({ kind: 'success', metrics }).handle({ ...p!, extra: 1 })).toBe('ignored');
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/search-evaluate-handler.test.ts`.
Expected: FAIL on the missing modules.

- [x] **Step 3: Implement the two modules**

Use the `Rules` and the table.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the three files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 28 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) release the permit with `thread_idle` for every outcome. (2) map `THREAD_CRASHED` to `deterministic`. (3) skip the `isFenced` check. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-27-evaluate-handler.md`.
