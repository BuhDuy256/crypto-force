# Task 26: Dispatcher and Queue

Read this file to learn the steps of Task 26, which sends committed Search dispatch rows to `pg-boss` and to the event bus.

**Type:** Code

**Execution status:** Done after the approved scope extension and grouped verification gate. See the [report](../reports/task-26-dispatcher-and-queue.md).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Terminal function`, `Worker test fixtures`)
- `docs/architecture/22-api-endpoints.md` (the heading `Port queue và bus Search dự kiến`)
- `packages/shared/src/types/search-ports.ts`, `packages/shared/src/schemas/search-wire.schema.ts` (the schemas `searchJobPayloadSchema` and `searchBusEventSchema`)
- `apps/api/src/providers/backtest/pg-boss-queue.ts`, `apps/worker/src/services/worker-progress-bus.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/repositories/worker-search-dispatch.repository.ts`, `apps/worker/src/search/search-dispatcher.ts`
- Create: `apps/worker/src/search/pg-boss-search-queue.ts`, `apps/worker/src/search/worker-search-bus.ts`
- Test: `apps/worker/test/search/search-dispatcher.test.ts`

**Interfaces:**

- Uses: `SEARCH_COORDINATE_QUEUE_NAME`, `SEARCH_EVALUATE_QUEUE_NAME`, `SEARCH_EVENTS_CHANNEL`, `SearchJobQueue`, `SearchEventBus`, `SearchJobPayload`, `SearchBusEvent`, `searchJobPayloadSchema` from `@crypto-force/shared`. `createWorkerSearchRepository` from `apps/worker/src/repositories/worker-search.repository.ts`. Fixtures from `apps/worker/test/support/search-database.ts`.
- Produces:

```ts
// apps/worker/src/search/search-dispatcher.ts
const SEARCH_DISPATCH_POLL_MS = 250;
const SEARCH_DISPATCH_BATCH = 50;
export interface SearchDispatcher { dispatchOnce(): Promise<number>; start(): void; stop(): Promise<void>; }
export function createSearchDispatcher(options: { pool: Pool; queue: Pick<SearchJobQueue, 'enqueue'>; bus: Pick<SearchEventBus, 'publish'>; logger: Logger }): SearchDispatcher;
// apps/worker/src/repositories/worker-search-dispatch.repository.ts
export function createWorkerSearchDispatchRepository(pool: Pool): {
  deferEvaluate(input: { dispatchId: string; delayMs: number }): Promise<void>;
};
// apps/worker/src/search/pg-boss-search-queue.ts
export function createPgBossSearchJobQueue(options: { boss: PgBoss }): SearchJobQueue;
// apps/worker/src/search/worker-search-bus.ts
export function createWorkerSearchBus(options: { connectionString: string; logger: Logger }): Pick<SearchEventBus, 'publish' | 'close'>;
```

**Rules:**

- The dispatch repository also holds the private SQL of the dispatcher. Claim, in one transaction: select rows with (`state = 'pending'` and `available_at <= statement_timestamp()`) or (`state = 'claimed'` and `claim_until < statement_timestamp()`), ordered by `available_at, id`, `FOR UPDATE SKIP LOCKED`, `LIMIT 50`. Set `state` `claimed`, a new `claim_token`, `claim_until = statement_timestamp() + interval '30 seconds'`, `send_count + 1`.
- For each claimed row, by `kind`:
  - `evaluate`: read the attempt by `(candidate_id, attempt_no)`. An attempt that is not `pending` sets the row `cancelled` and sends nothing. Else enqueue `{ kind: 'evaluate', dispatchId, sessionId, userId, coordinatorEpoch: <attempt epoch>, enqueuedAt, candidateId, attemptNo, attemptToken }`.
  - `coordinate`: enqueue `{ kind: 'coordinate', dispatchId, sessionId, userId, coordinatorEpoch: <session epoch>, enqueuedAt }`.
  - `notify`: publish `{ kind: 'terminal', userId, sessionId, eventRevision: <notification event_revision>, commandRevision: <session command_revision>, eventId: <notification event_id> }`. Then set `delivered_at = statement_timestamp()` and `delivery_count + 1` on the notification.
  - Success: set `sent` where `claim_token` matches. Error: set `pending`, `available_at = statement_timestamp() + interval '1 second'`, `last_error = 'ENQUEUE_FAILED'` (or `PUBLISH_FAILED` for `notify`), `claim_token` and `claim_until` NULL. Log the dispatch ID and the code only.
- Bigint values go to the payload as decimal strings. `enqueuedAt` is `new Date().toISOString()`.
- `deferEvaluate` sets the row `pending` with `available_at = statement_timestamp() + delay`, and clears the claim fields.
- `start` calls `dispatchOnce` each `SEARCH_DISPATCH_POLL_MS`, one call at a time. `stop` waits for the running call.
- Queue adapter: `start` creates `search.coordinate` with `{ retryLimit: 0 }` and `search.evaluate` with `{ retryLimit: 0, expireInSeconds: 900 }`. `enqueue` parses the payload with `searchJobPayloadSchema`, sends it to the queue of its `kind` with the same options, and returns `{ jobId }`. A null job ID throws `Error('The Search job was not queued.')`. `stop` does nothing: the bootstrap owns `boss`.
- Bus: `publish` parses with `searchBusEventSchema` and runs `SELECT pg_notify($1, $2)` with `SEARCH_EVENTS_CHANNEL` and the JSON text.

**STOP when:** The `pg-boss` API in `node_modules` does not have `createQueue`, `send`, or `getQueue` with the names that this task uses.

**Forbidden:** Put candles, definitions, or metrics in a job payload. Use `pg-boss` retries for Search.

- [x] **Step 1: Write the failing test**

Create the test with a Testware header and this code:

```ts
import { searchJobPayloadSchema, type SearchBusEvent, type SearchJobPayload } from '@crypto-force/shared';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createPgBossSearchJobQueue } from '../../src/search/pg-boss-search-queue';
import { createSearchDispatcher } from '../../src/search/search-dispatcher';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;
beforeAll(async () => { pool = await createSearchTestDatabase(); }, 60_000);
afterAll(async () => { await pool.end(); });
const logger = pino({ level: 'silent' });
function harness(enqueue = vi.fn((_: SearchJobPayload) => Promise.resolve({ jobId: 'job-1' }))) {
  const publish = vi.fn((_: SearchBusEvent) => Promise.resolve());
  return { enqueue, publish, dispatcher: createSearchDispatcher({ pool, queue: { enqueue }, bus: { publish }, logger }) };
}
async function admitted() {
  const repo = createWorkerSearchRepository(pool); const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const a = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence: 1, identity: 'id-1', definition: { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null } } });
  if (a.kind !== 'admitted') throw new Error(a.kind);
  return { ...s, ...a, epoch: lease.coordinatorEpoch };
}
const dispatch = async (id: string) => (await pool.query('SELECT * FROM search_dispatch WHERE id = $1', [id])).rows[0];
const clearDue = () => pool.query("UPDATE search_dispatch SET state = 'cancelled' WHERE state IN ('pending', 'claimed')");

it('sends a due evaluate dispatch one time and marks it sent', async () => {
  await clearDue(); const a = await admitted(); const h = harness();
  expect(await h.dispatcher.dispatchOnce()).toBe(1);
  const payload = searchJobPayloadSchema.parse(h.enqueue.mock.calls[0]![0]);
  expect(payload).toMatchObject({ kind: 'evaluate', dispatchId: a.dispatchId, sessionId: a.sessionId, userId: a.userId, candidateId: a.candidateId, attemptNo: 1, attemptToken: a.attemptToken, coordinatorEpoch: String(a.epoch) });
  expect((await dispatch(a.dispatchId)).state).toBe('sent');
  expect(await h.dispatcher.dispatchOnce()).toBe(0);
});
it('returns a dispatch to pending with a delay after an enqueue failure', async () => {
  await clearDue(); const a = await admitted(); const h = harness(vi.fn(() => Promise.reject(new Error('queue down'))));
  await h.dispatcher.dispatchOnce();
  expect(await dispatch(a.dispatchId)).toMatchObject({ state: 'pending', last_error: 'ENQUEUE_FAILED', send_count: '1' });
  expect(await h.dispatcher.dispatchOnce()).toBe(0);
});
it('sends a claimed dispatch again after its claim time ends', async () => {
  await clearDue(); const a = await admitted();
  await pool.query("UPDATE search_dispatch SET state = 'claimed', claim_token = gen_random_uuid(), claim_until = statement_timestamp() - interval '1 second' WHERE id = $1", [a.dispatchId]);
  expect(await harness().dispatcher.dispatchOnce()).toBe(1);
});
it('cancels an evaluate dispatch whose attempt is not pending', async () => {
  await clearDue(); const a = await admitted(); const h = harness();
  await pool.query("UPDATE search_attempts SET state = 'cancelled' WHERE attempt_token = $1", [a.attemptToken]);
  await h.dispatcher.dispatchOnce();
  expect(h.enqueue).not.toHaveBeenCalled(); expect((await dispatch(a.dispatchId)).state).toBe('cancelled');
});
it('publishes one terminal hint for a notify dispatch and records the delivery', async () => {
  await clearDue(); const a = await admitted(); const h = harness();
  await pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [a.sessionId]);
  await h.dispatcher.dispatchOnce();
  const n = (await pool.query('SELECT n.*, s.command_revision FROM search_notifications n JOIN search_sessions s ON s.id = n.session_id WHERE n.session_id = $1', [a.sessionId])).rows[0];
  expect(h.publish.mock.calls).toEqual([[{ kind: 'terminal', userId: a.userId, sessionId: a.sessionId, eventRevision: n.event_revision, commandRevision: n.command_revision, eventId: n.event_id }]]);
  expect(n.delivery_count).toBe('1'); expect(n.delivered_at).not.toBeNull();
});
it('creates both queues without pg-boss retries and sends a strict payload', async () => {
  const boss = new PgBoss(pool.options.connectionString!); await boss.start();
  try {
    const queue = createPgBossSearchJobQueue({ boss }); await queue.start();
    expect(await boss.getQueue('search.evaluate')).toMatchObject({ retryLimit: 0, expireInSeconds: 900 });
    expect(await boss.getQueue('search.coordinate')).toMatchObject({ retryLimit: 0 });
    const a = await admitted();
    const { jobId } = await queue.enqueue({ kind: 'coordinate', dispatchId: a.dispatchId, sessionId: a.sessionId, userId: a.userId, coordinatorEpoch: '1', enqueuedAt: new Date().toISOString() });
    expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
  } finally { await boss.stop({ graceful: false }); }
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/search-dispatcher.test.ts`.
Expected: FAIL on the missing modules.

- [x] **Step 3: Implement the four modules**

Use the `Rules`.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the five files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 27 or Task 28 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) delete `SKIP LOCKED` and the claim-time condition. (2) mark the row `sent` before `enqueue`. (3) skip the attempt state check. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-26-dispatcher-and-queue.md`.
