# Task 22: Process Liveness and Permits

Read this file to add heartbeat, self-fence, and permits.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Worker repository interface`, `Worker test fixtures`)
- `docs/architecture/20-state-machine.md` (the heading `Đồng hồ, retry và phân phối tài nguyên`)
- `apps/api/src/database/schema/search-coordination.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/process-liveness.ts`, `apps/worker/src/repositories/worker-search-permit.repository.ts`
- Test: `apps/worker/test/search/process-liveness.test.ts`, `apps/worker/test/search/search-permits.test.ts`

**Interfaces:**

- Uses: `createWorkerSearchRepository` and the fixtures in `apps/worker/test/support/search-database.ts`.
- Produces:

```ts
// apps/worker/src/search/process-liveness.ts
export const SEARCH_HEARTBEAT_INTERVAL_MS = 5_000;
export const SEARCH_PROCESS_STALE_MS = 30_000;
export const SEARCH_SELF_FENCE_MS = 15_000;
export const SEARCH_FENCE_STOP_TIMEOUT_MS = 10_000;
export interface ProcessLiveness {
  readonly processIncarnation: string;
  register(): Promise<void>;
  tick(): Promise<'renewed' | 'failed' | 'fenced'>;
  start(): void;
  stop(): Promise<void>;
  isFenced(): boolean;
}
export function createProcessLiveness(options: {
  pool: Pick<Pool, 'query'>; hostId: string; logger: Logger;
  stopSearchThreads: () => Promise<void>; exit: (code: number) => void;
  monotonicNow?: () => number; wait?: (ms: number) => Promise<void>;
}): ProcessLiveness;
// apps/worker/src/repositories/worker-search-permit.repository.ts
export interface WorkerSearchPermitRepository {
  acquirePermit(input: { attemptToken: string; processIncarnation: string; hostId: string }): Promise<{ kind: 'granted'; permitId: string } | { kind: 'wait' } | { kind: 'fenced' }>;
  releasePermit(input: { attemptToken: string; processIncarnation: string; proof: 'thread_idle' | 'thread_terminated' }): Promise<'released' | 'already_released' | 'not_found'>;
  releasePermitsOfDeadProcesses(): Promise<number>;
}
export function createWorkerSearchPermitRepository(pool: Pool): WorkerSearchPermitRepository;
```

**Rules:**

- At creation set incarnation to randomUUID() and lastRenewal to monotonicNow(). Register inserts the process row. Defaults: performance.now and timers/promises setTimeout.
- Fenced tick sends no query. Else update heartbeat_at with statement_timestamp() where incarnation matches and stopped_at IS NULL. One row stores lastRenewal and returns renewed. Zero rows fences immediately. Query errors return failed before 15 s, else fence.
- Fence once: set the flag, then race thread stop against the 10 s exit deadline. No renewal after fencing. Serialize heartbeat queries only, not the watchdog.
- `start` uses separate heartbeat and watchdog timers. The watchdog runs each 100 ms even when a query hangs. At 15 s without renewal, it fences. Tick races its query against the fence signal. Ignore a query result after fencing. `stop` clears both timers. Never wait for a hung query before stopping threads.
- `acquirePermit` is one transaction with the Wave 2 lock order. It upserts the account schedule row first. `fenced`: attempt not `pending`, session not `running` or `pausing`, or attempt epoch different from session epoch. A held token repeats its grant. A released/quarantined token is fenced. Wait when system/account capacity is full or fairness selects another account. Count held and quarantined permits. Wait sets ready_since and activity waiting_for_capacity, adding one event revision when activity was null. Grant inserts the held permit with owner, attempt, process, and host.
- Release matches token/incarnation without a session lock. Dead-process cleanup atomically marks processes stopped after 30 s without heartbeat and releases held/quarantined permits with process_dead proof.

**STOP when:** Task protocol only.

**Forbidden:** Release a permit when a lease ends. Use `Date.now()` for the self-fence clock.

- [ ] **Step 1: Write the failing tests**

Create both test files with a Testware header. Liveness test:

```ts
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createProcessLiveness } from '../../src/search/process-liveness';
import { createSearchTestDatabase } from '../support/search-database';

let pool: pg.Pool;
beforeAll(async () => { pool = await createSearchTestDatabase(); }, 60_000);
afterAll(async () => { await pool.end(); });
const logger = pino({ level: 'silent' });
const failing = { query: vi.fn(() => Promise.reject(new Error('database down'))) };
function make(options: { pool?: Pick<pg.Pool, 'query'>; stop?: () => Promise<void> } = {}) {
  let now = 0;
  const stopSearchThreads = vi.fn(options.stop ?? (() => Promise.resolve()));
  const exit = vi.fn();
  const liveness = createProcessLiveness({ pool: options.pool ?? pool, hostId: 'host-a', logger, stopSearchThreads, exit, monotonicNow: () => now, wait: () => Promise.resolve() });
  return { liveness, stopSearchThreads, exit, at: (ms: number) => { now = ms; } };
}

it('renews the heartbeat of a registered process', async () => {
  const { liveness } = make(); await liveness.register();
  await pool.query("UPDATE search_worker_processes SET heartbeat_at = started_at - interval '20 seconds', started_at = started_at - interval '20 seconds' WHERE process_incarnation = $1", [liveness.processIncarnation]);
  expect(await liveness.tick()).toBe('renewed');
  const row = (await pool.query("SELECT heartbeat_at > statement_timestamp() - interval '5 seconds' AS fresh FROM search_worker_processes WHERE process_incarnation = $1", [liveness.processIncarnation])).rows[0];
  expect(row.fresh).toBe(true);
});
it('fences after 15 seconds without a renewal and stops the Search threads', async () => {
  const { liveness, stopSearchThreads, exit, at } = make({ pool: failing, stop: () => Promise.resolve() });
  at(14_999); expect(await liveness.tick()).toBe('failed'); expect(stopSearchThreads).not.toHaveBeenCalled();
  at(15_000); expect(await liveness.tick()).toBe('fenced');
  const queries = failing.query.mock.calls.length;
  expect(await liveness.tick()).toBe('fenced');
  expect(failing.query.mock.calls.length).toBe(queries);
  expect(stopSearchThreads).toHaveBeenCalledTimes(1); expect(exit).not.toHaveBeenCalled();
});
it('fences a hung heartbeat and ignores its late success', async () => {
  vi.useFakeTimers(); let now = 0; let resolve!: (row: {rowCount: number}) => void;
  const pending = new Promise<{rowCount: number}>(r => { resolve = r; });
  const query = vi.fn().mockResolvedValueOnce({rowCount:1}).mockReturnValue(pending);
  const stop = vi.fn(() => Promise.resolve());
  const l = createProcessLiveness({pool:{query},hostId:'hung',logger,stopSearchThreads:stop,exit:vi.fn(),monotonicNow:()=>now,wait:()=>new Promise(()=>undefined)});
  try {
    await l.register(); l.start(); now=14999; await vi.advanceTimersByTimeAsync(14999); expect(l.isFenced()).toBe(false);
    now=15000; await vi.advanceTimersByTimeAsync(1); expect(l.isFenced()).toBe(true); expect(stop).toHaveBeenCalledTimes(1);
    const n=query.mock.calls.length; resolve({rowCount:1}); await Promise.resolve();
    expect(await l.tick()).toBe('fenced'); expect(query.mock.calls.length).toBe(n);
  } finally { query.mockResolvedValue({rowCount:1}); await l.stop(); vi.useRealTimers(); }
});
it('exits with code 1 when the thread stop does not finish in 10 seconds', async () => {
  const { liveness, exit, at } = make({ pool: failing, stop: () => new Promise(() => undefined) });
  at(15_000); await liveness.tick();
  expect(exit).toHaveBeenCalledWith(1);
});
it('fences at once when another process marked this incarnation stopped', async () => {
  const { liveness, stopSearchThreads } = make(); await liveness.register();
  await pool.query('UPDATE search_worker_processes SET stopped_at = heartbeat_at WHERE process_incarnation = $1', [liveness.processIncarnation]);
  expect(await liveness.tick()).toBe('fenced'); expect(stopSearchThreads).toHaveBeenCalledTimes(1);
});
```

Permit test:

```ts
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchTestDatabase, insertSearchSession, insertSearchUser } from '../support/search-database';

let pool: pg.Pool; let permits: ReturnType<typeof createWorkerSearchPermitRepository>;
const host = 'host-a'; let processIncarnation: string;
beforeAll(async () => {
  pool = await createSearchTestDatabase(); permits = createWorkerSearchPermitRepository(pool);
}, 60_000);
beforeEach(async () => { processIncarnation = randomUUID(); await pool.query('INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, $2)', [processIncarnation, host]); await pool.query("UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'thread_idle' WHERE state <> 'released'"); await pool.query('UPDATE search_capacity SET limit_count = 8'); await pool.query('DELETE FROM search_account_schedule'); });
afterAll(async () => { await pool.end(); });
async function attempts(count: number, userId?: string) {
  const repo = createWorkerSearchRepository(pool);
  const s = await insertSearchSession(pool, userId ? { userId } : {});
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const tokens: string[] = [];
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const admitted = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence, identity: `id-${sequence}`, definition: { kind: 'rsi', period: sequence + 1, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null } } });
    if (admitted.kind !== 'admitted') throw new Error(admitted.kind);
    tokens.push(admitted.attemptToken);
  }
  return { ...s, tokens };
}
const acquire = (attemptToken: string) => permits.acquirePermit({ attemptToken, processIncarnation, hostId: host });

it('grants one permit for each attempt and repeats it for the same token', async () => {
  const { tokens } = await attempts(1); const first = await acquire(tokens[0]!);
  expect(first.kind).toBe('granted'); expect(await acquire(tokens[0]!)).toEqual(first);
});
it('waits at the account limit of two permits and shows waiting for capacity', async () => {
  const s = await attempts(3);
  expect((await acquire(s.tokens[0]!)).kind).toBe('granted'); expect((await acquire(s.tokens[1]!)).kind).toBe('granted');
  expect(await acquire(s.tokens[2]!)).toEqual({ kind: 'wait' });
  expect((await pool.query('SELECT activity FROM search_sessions WHERE id = $1', [s.sessionId])).rows[0].activity).toBe('waiting_for_capacity');
});
it('waits at the system capacity', async () => {
  await pool.query('UPDATE search_capacity SET limit_count = 1');
  expect((await acquire((await attempts(1)).tokens[0]!)).kind).toBe('granted');
  expect(await acquire((await attempts(1)).tokens[0]!)).toEqual({ kind: 'wait' });
});
it('selects a waiting account with an older grant first', async () => {
  const a = await attempts(2); const b = await insertSearchUser(pool);
  expect((await acquire(a.tokens[0]!)).kind).toBe('granted');
  await pool.query('INSERT INTO search_account_schedule (user_id, ready_since, last_granted_at) VALUES ($1, statement_timestamp(), NULL)', [b]);
  expect(await acquire(a.tokens[1]!)).toEqual({ kind: 'wait' });
  await pool.query("UPDATE search_account_schedule SET ready_since = statement_timestamp() - interval '6 seconds' WHERE user_id = $1", [b]);
  expect((await acquire(a.tokens[1]!)).kind).toBe('granted');
});
it('releases a permit only with the matching process and token, one time', async () => {
  const token = (await attempts(1)).tokens[0]!; await acquire(token);
  expect(await permits.releasePermit({ attemptToken: token, processIncarnation: randomUUID(), proof: 'thread_idle' })).toBe('not_found');
  expect(await permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_idle' })).toBe('released');
  expect(await permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_idle' })).toBe('already_released');
});
it('releases the permits of a process only after 30 seconds without a heartbeat', async () => {
  const token = (await attempts(1)).tokens[0]!; await acquire(token);
  await pool.query("UPDATE search_worker_processes SET started_at = statement_timestamp() - interval '40 seconds', heartbeat_at = statement_timestamp() - interval '29 seconds' WHERE process_incarnation = $1", [processIncarnation]);
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(0);
  await pool.query("UPDATE search_worker_processes SET heartbeat_at = statement_timestamp() - interval '31 seconds' WHERE process_incarnation = $1", [processIncarnation]);
  expect(await permits.releasePermitsOfDeadProcesses()).toBe(1);
  expect((await pool.query('SELECT release_proof FROM search_permits WHERE attempt_token = $1', [token])).rows[0].release_proof).toBe('process_dead');
});
```

Each test owns its process incarnation.

- [ ] **Step 2: Run the tests and make sure that they fail**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/process-liveness.test.ts` and the same command with `test/search/search-permits.test.ts`.
Expected: FAIL on the missing modules.

- [ ] **Step 3: Implement the two modules**

Use the `Rules`.

- [ ] **Step 4: Run the checks**

Run the two Step 2 commands. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the four files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: baseline plus exports for Pending tasks only. Record them.
Run `graphify update .`. Expected: exit code 0.

- [ ] **Step 5: Display that the tests can fail**

Mutate one item at a time. Run the related test, record the failure, then restore. Mutations: (1) compare with `SEARCH_SELF_FENCE_MS * 2`. (2) delete the fairness condition. (3) use `interval '20 seconds'` in `releasePermitsOfDeadProcesses`. Run both tests after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-22-liveness-and-permits.md`. Tests use fake time. They do not measure real exit latency.
