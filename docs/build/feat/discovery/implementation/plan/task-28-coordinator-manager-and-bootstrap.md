# Task 28: Coordinator Manager and Worker Bootstrap

Read this file to lease Search sessions and connect the Search worker modules at boot.

**Type:** Code

**Execution status:** Done after the approved scope extension and grouped verification gate. See the [report](../reports/task-28-coordinator-manager-and-bootstrap.md).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Worker repository interface`, `Worker test fixtures`)
- `apps/worker/src/index.ts`, `packages/shared/src/schemas/env.schema.ts` (the schema `workerEnvSchema`)
- `apps/worker/src/search/search-session-coordinator.ts`, `apps/worker/src/search/process-liveness.ts`
- `apps/worker/src/services/candle-loader.ts` (the function `loadHistoricalCandles`)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/search-coordinator-manager.ts`
- Change: `apps/worker/src/index.ts`, `packages/shared/src/schemas/env.schema.ts` (`workerEnvSchema`)
- Test: `apps/worker/test/search/search-coordinator-manager.test.ts`

**Interfaces:**

- Uses: every Search worker module of Tasks 20 to 27: `createWorkerSearchRepository`, `createWorkerSearchRecoveryRepository`, `createWorkerSearchPermitRepository`, `createWorkerSearchDispatchRepository`, `createProcessLiveness`, `createSearchThreadPool`, `registerWorkerSearchArtifact`, `createSearchArtifactLoader`, `defaultSearchEngineArtifactPath`, `createSearchSessionCoordinator`, `createSearchDispatcher`, `createPgBossSearchJobQueue`, `createWorkerSearchBus`, `createSnapshotCandleCache`, `createSearchEvaluateHandler`. `SEARCH_COORDINATE_QUEUE_NAME`, `SEARCH_EVALUATE_QUEUE_NAME`, `searchJobPayloadSchema` from `@crypto-force/shared`.
- Produces:

```ts
const SEARCH_COORDINATOR_TICK_MS = 1_000;
const SEARCH_LEASE_RENEW_MS = 5_000;
const SEARCH_LEASE_SCAN_LIMIT = 10;
export interface SearchCoordinatorManager { tick(): Promise<void>; wake(sessionId: string): void; start(): void; stop(): Promise<void>; ownedSessions(): string[]; }
export function createSearchCoordinatorManager(options: {
  repository: Pick<WorkerSearchRepository, 'acquireLease' | 'renewLease'>;
  recovery: Pick<WorkerSearchRecoveryRepository, 'listCoordinatorCandidates'>;
  permits: Pick<WorkerSearchPermitRepository, 'releasePermitsOfDeadProcesses'>;
  coordinator: Pick<SearchSessionCoordinator, 'step' | 'forget' | 'drainInputLoads'>;
  liveness: { processIncarnation: string; isFenced(): boolean };
  monotonicNow?: () => number;
  logger: Logger;
}): SearchCoordinatorManager;
export function createChangedPublisher(options: { repository: Pick<WorkerSearchRepository, 'loadCoordinatorView'>; bus: Pick<SearchEventBus, 'publish'> }): (sessionId: string) => Promise<void>;
```

**Rules:**

- `coordinatorId` is `liveness.processIncarnation`.
- `tick`, one at a time: (1) When `isFenced()`, call `forget` for each owned session, clear the owned map, and return. (2) `releasePermitsOfDeadProcesses()`. (3) Try `acquireLease` for each ID of `listCoordinatorCandidates(SEARCH_LEASE_SCAN_LIMIT)` and each woken ID that is not owned. Store each `acquired` epoch with its renewal time. (4) For each owned session: when `monotonicNow() - renewedAt >= SEARCH_LEASE_RENEW_MS`, call `renewLease`. `lost` drops the session with `forget`. Then `step`. `ended` drops the session with `forget`. An error in one session is logged with the session ID and does not stop the other sessions.
- `wake(sessionId)` adds the ID to the woken set and starts a tick on the next macrotask when no tick runs.
- `start` runs `tick` each `SEARCH_COORDINATOR_TICK_MS`. `stop` clears the timer, waits for the running tick, calls `drainInputLoads`, and forgets all sessions.
- `createChangedPublisher` reads `loadCoordinatorView(sessionId)` and publishes `{ kind: 'changed', userId, sessionId, eventRevision, commandRevision, eventId: null }` with decimal strings. A null view publishes nothing.
- `workerEnvSchema` adds `SEARCH_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(8)`.
- After Backtest setup in `apps/worker/src/index.ts`, create the Search thread pool (`size: env.SEARCH_WORKER_CONCURRENCY`). create liveness (`hostId: os.hostname()`, `stopSearchThreads: () => searchThreads.stopAll()`, `exit: (code) => process.exit(code)`), `register()`, `start()`. `registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())`. create the loader, repositories, bus, queue (`await queue.start()`), snapshot cache, coordinator, handler, dispatcher, and manager. `loadCandles` calls `loadHistoricalCandles` with the existing `candleSource`, `fromDate: evaluation.from`, `toDate: evaluation.to`, `maxCandles: 500000`. Then `boss.work(SEARCH_EVALUATE_QUEUE_NAME, { localConcurrency: env.SEARCH_WORKER_CONCURRENCY, pollingIntervalSeconds: 0.5 }, ...)` calls the handler for each job. `boss.work(SEARCH_COORDINATE_QUEUE_NAME, { localConcurrency: 1, pollingIntervalSeconds: 0.5 }, ...)` parses each job and calls `manager.wake(sessionId)`. Then `dispatcher.start()`, `manager.start()`, and log `The Search worker started.` with `processIncarnation`.
- Shutdown order: `manager.stop`, `dispatcher.stop`, the existing sweeper and `boss.stop`, `searchThreads.close`, the Backtest pool `close`, `liveness.stop`, `searchBus.close`, the progress bus `close`, `pool.end`.

**STOP when:** The worker does not start in Step 4.

**Forbidden:** Change Backtest queue options or the Backtest handler.

- [x] **Step 1: Write the failing test**

Create the test with a Testware header and this code:

```ts
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createChangedPublisher, createSearchCoordinatorManager } from '../../src/search/search-coordinator-manager';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;
beforeAll(async () => { pool = await createSearchTestDatabase(); }, 60_000);
afterAll(async () => { await pool.end(); });
function manager(steps: Array<'continue' | 'ended'>, fenced = { value: false }) {
  let now = 0;
  const coordinator = { step: vi.fn(() => Promise.resolve(steps.shift() ?? 'continue')), forget: vi.fn(), drainInputLoads: vi.fn(() => Promise.resolve()) };
  const permits = { releasePermitsOfDeadProcesses: vi.fn(() => createWorkerSearchPermitRepository(pool).releasePermitsOfDeadProcesses()) };
  const m = createSearchCoordinatorManager({ repository: createWorkerSearchRepository(pool), recovery: createWorkerSearchRecoveryRepository(pool), permits, coordinator, liveness: { processIncarnation: 'process-a', isFenced: () => fenced.value }, monotonicNow: () => now, logger: pino({ level: 'silent' }) });
  return { m, coordinator, permits, at: (ms: number) => { now = ms; } };
}
const clearLeases = () => pool.query("UPDATE search_sessions SET status = 'stopped', activity = NULL, active_since = NULL, ended_at = statement_timestamp(), expires_at = statement_timestamp() + interval '30 days' WHERE status IN ('running', 'pausing')");

it('leases a free session, steps it, and drops it when the step ends', async () => {
  await clearLeases(); const s = await insertSearchSession(pool); const h = manager(['continue', 'ended']);
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([s.sessionId]);
  expect(h.coordinator.step).toHaveBeenCalledWith({ sessionId: s.sessionId, coordinatorEpoch: 1n });
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]); expect(h.coordinator.forget).toHaveBeenCalledWith(s.sessionId);
});
it('renews the lease after five seconds and drops a lost lease', async () => {
  await clearLeases(); const s = await insertSearchSession(pool); const h = manager([]);
  await h.m.tick(); h.at(5_000); await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([s.sessionId]);
  await pool.query("UPDATE search_sessions SET coordinator_id = 'process-b' WHERE id = $1", [s.sessionId]);
  h.at(10_000); await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]);
});
it('forgets all sessions and steps nothing while the process is fenced', async () => {
  await clearLeases(); await insertSearchSession(pool); const fenced = { value: false }; const h = manager([], fenced);
  await h.m.tick(); fenced.value = true; h.coordinator.step.mockClear(); await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]); expect(h.coordinator.step).not.toHaveBeenCalled();
});
it('releases the permits of dead processes on each tick', async () => {
  await clearLeases(); const h = manager([]); await h.m.tick(); await h.m.tick();
  expect(h.permits.releasePermitsOfDeadProcesses).toHaveBeenCalledTimes(2);
});
it('publishes a changed hint with the current revisions', async () => {
  const s = await insertSearchSession(pool); const publish = vi.fn(() => Promise.resolve());
  await createChangedPublisher({ repository: createWorkerSearchRepository(pool), bus: { publish } })(s.sessionId);
  expect(publish).toHaveBeenCalledWith({ kind: 'changed', userId: s.userId, sessionId: s.sessionId, eventRevision: '1', commandRevision: '1', eventId: null });
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/search-coordinator-manager.test.ts`.
Expected: FAIL on the missing module.

- [x] **Step 3: Implement the manager and the bootstrap**

Use the `Rules`.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/shared typecheck` and `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm --filter @crypto-force/engine build`, then `pnpm --filter @crypto-force/worker build`. Expected: exit code 0.
Run `timeout 25 pnpm --filter @crypto-force/worker exec tsx --env-file-if-exists=../../.env src/index.ts`. Expected: exit code 124 and one output line that contains `The Search worker started.`.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the changed files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline. No finding names a file in `apps/worker/src/search/`, `apps/worker/src/jobs/`, or `apps/worker/src/repositories/`.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) skip `renewLease`. (2) delete the `isFenced` check. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-28-coordinator-manager-and-bootstrap.md`. Record the start log line.
