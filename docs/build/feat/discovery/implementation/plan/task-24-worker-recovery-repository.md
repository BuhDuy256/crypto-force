# Task 24: Worker Recovery Repository

Read this file to learn the steps of Task 24, which adds the worker transactions for candidate retries, infrastructure recovery, and the lease scan.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Terminal function`, `Worker repository interface`, `Worker test fixtures`)
- `docs/architecture/20-state-machine.md` (the headings `Đồng hồ, retry và phân phối tài nguyên` and `Ngân sách phục hồi và lệnh đồng thời`)
- `docs/architecture/21-database.md` (the rows `Retry attempt` and `Control và takeover` of the table under `Các đơn vị ghi nguyên tử`)
- `packages/engine/src/search/lifecycle-rules.ts` (the function `decideInfrastructureRetry`)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/repositories/worker-search-recovery.repository.ts`
- Test: `apps/worker/test/search/search-recovery.test.ts`

**Interfaces:**

- Uses: `createWorkerSearchRepository` (`acquireLease`, `admitCandidate`, `startAttempt`, `recordCompletion`) from `apps/worker/src/repositories/worker-search.repository.ts`. `createWorkerSearchPermitRepository` (`acquirePermit`, `releasePermit`) from `apps/worker/src/repositories/worker-search-permit.repository.ts`. `decideInfrastructureRetry` from `@crypto-force/engine`. Fixtures from `apps/worker/test/support/search-database.ts`.
- Produces:

```ts
export interface WorkerSearchRecoveryRepository {
  listCoordinatorCandidates(limit: number): Promise<string[]>;
  recoverAttempts(input: { sessionId: string; coordinatorEpoch: bigint }): Promise<{ kind: 'fenced' } | { kind: 'done'; moved: number; superseded: number; failed: boolean }>;
  scheduleDueRetries(input: { sessionId: string; coordinatorEpoch: bigint }): Promise<{ kind: 'fenced' } | { kind: 'done'; scheduled: number }>;
}
export function createWorkerSearchRecoveryRepository(pool: Pool): WorkerSearchRecoveryRepository;
```

**Rules:**

- `listCoordinatorCandidates` returns IDs of `running` and `pausing` sessions with `lease_until` null or before `statement_timestamp()`, ordered by `lease_until NULLS FIRST, id`, at most `limit`.
- `recoverAttempts` and `scheduleDueRetries` are each one transaction. They lock the session `FOR UPDATE`, then candidates and attempts. A session epoch different from the input, or a session not in `running, pausing`, gives `fenced`.
- `recoverAttempts`, part 1: each `pending` attempt with `coordinator_epoch` below the session epoch receives the session epoch and a new `attempt_token = gen_random_uuid()`. Its dispatch row `evaluate:<candidateId>:<attemptNo>` returns to `pending` with `available_at = statement_timestamp()`, `claim_token` and `claim_until` NULL. Count these as `moved`.
- `recoverAttempts`, part 2: A recoverable attempt is `running` and has no `held` or `quarantined` permit. It also has an older epoch or a `released` permit. When one or more attempts are recoverable, call `decideInfrastructureRetry(infra_retry_count)` one time for the batch:
  - Retry: set each recoverable attempt to `superseded`. Insert attempt `n + 1` for each one (`pending`, session epoch, new token, `retry_kind` `infrastructure`, `retry_at = statement_timestamp() + delay`). Set `current_attempt_no` of the candidate. Insert dispatch `evaluate:<candidateId>:<n + 1>` with `available_at = retry_at`. Add 1 to `infra_retry_count`, set `infra_retry_at = retry_at`, set `activity` to `recovering`, add 1 to `event_revision`.
  - No retry: call `search_finish_session(<id>, 'failed', '[]', 'INFRASTRUCTURE_RETRY_EXHAUSTED')`. Return `failed: true`.
- `scheduleDueRetries` selects due `completed` attempts with outcome `transient_failure`. Require a pending candidate, matching `current_attempt_no`, and no held/quarantined permit. For each match, insert attempt `n + 1` (`pending`, session epoch, new token, `retry_kind` `candidate`), set `current_attempt_no`, and insert dispatch `evaluate:<candidateId>:<n + 1>`. Return the count.

**STOP when:** Task protocol only.

**Forbidden:** Release a permit in this module. Change `infra_retry_count` in `scheduleDueRetries`.

- [ ] **Step 1: Write the failing test**

Create the test with a Testware header and this code:

```ts
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;
let repo: ReturnType<typeof createWorkerSearchRepository>;
let permits: ReturnType<typeof createWorkerSearchPermitRepository>;
let recovery: ReturnType<typeof createWorkerSearchRecoveryRepository>;
const processIncarnation = randomUUID();
beforeAll(async () => {
  pool = await createSearchTestDatabase();
  repo = createWorkerSearchRepository(pool); permits = createWorkerSearchPermitRepository(pool); recovery = createWorkerSearchRecoveryRepository(pool);
  await pool.query("INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')", [processIncarnation]);
  await pool.query('UPDATE search_capacity SET limit_count = 100');
}, 60_000);
afterAll(async () => { await pool.end(); });
const rsi = { kind: 'rsi' as const, period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null };
async function admitted(start: boolean) {
  const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const a = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence: 1, identity: 'id-1', definition: rsi } });
  if (a.kind !== 'admitted') throw new Error(a.kind);
  if (start) {
    await permits.acquirePermit({ attemptToken: a.attemptToken, processIncarnation, hostId: 'host-a' });
    await repo.startAttempt({ attemptToken: a.attemptToken, coordinatorEpoch: lease.coordinatorEpoch });
  }
  return { ...s, epoch: lease.coordinatorEpoch, token: a.attemptToken, candidateId: a.candidateId };
}
async function takeOver(sessionId: string) {
  await pool.query("UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1", [sessionId]);
  const lease = await repo.acquireLease({ sessionId, coordinatorId: 'c2' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  return lease.coordinatorEpoch;
}
const one = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0];
const release = (token: string) => permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_terminated' });

it('lists running sessions with a free lease only', async () => {
  const held = await admitted(false); const free = await insertSearchSession(pool);
  const ids = await recovery.listCoordinatorCandidates(1000);
  expect(ids).toContain(free.sessionId); expect(ids).not.toContain(held.sessionId);
});
it('moves a pending attempt to the new epoch with a new token and a pending dispatch', async () => {
  const s = await admitted(false);
  await pool.query("UPDATE search_dispatch SET state = 'sent' WHERE candidate_id = $1", [s.candidateId]);
  const epoch = await takeOver(s.sessionId);
  expect(await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch })).toEqual({ kind: 'done', moved: 1, superseded: 0, failed: false });
  const attempt = await one('SELECT coordinator_epoch, attempt_token FROM search_attempts WHERE candidate_id = $1', [s.candidateId]);
  expect(attempt.coordinator_epoch).toBe(String(epoch)); expect(attempt.attempt_token).not.toBe(s.token);
  expect((await one('SELECT state FROM search_dispatch WHERE candidate_id = $1', [s.candidateId])).state).toBe('pending');
});
it('waits for the permit proof, then schedules an infrastructure retry after 5 seconds', async () => {
  const s = await admitted(true); const epoch = await takeOver(s.sessionId);
  expect(await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch })).toEqual({ kind: 'done', moved: 0, superseded: 0, failed: false });
  await release(s.token);
  expect(await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch })).toEqual({ kind: 'done', moved: 0, superseded: 1, failed: false });
  const retry = await one("SELECT retry_kind, retry_at - statement_timestamp() BETWEEN interval '4 seconds' AND interval '5 seconds' AS delayed FROM search_attempts WHERE candidate_id = $1 AND attempt_no = 2", [s.candidateId]);
  expect(retry).toEqual({ retry_kind: 'infrastructure', delayed: true });
  expect(await one('SELECT infra_retry_count, activity FROM search_sessions WHERE id = $1', [s.sessionId])).toEqual({ infra_retry_count: '1', activity: 'recovering' });
});
it('fails the session after three infrastructure recoveries', async () => {
  const s = await admitted(true); const epoch = await takeOver(s.sessionId);
  await pool.query('UPDATE search_sessions SET infra_retry_count = 3 WHERE id = $1', [s.sessionId]);
  await release(s.token);
  expect(await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch })).toMatchObject({ failed: true });
  expect(await one('SELECT status, failure_code FROM search_sessions WHERE id = $1', [s.sessionId])).toEqual({ status: 'failed', failure_code: 'INFRASTRUCTURE_RETRY_EXHAUSTED' });
});
it('schedules a candidate retry only after its delay and its permit release', async () => {
  const s = await admitted(true);
  await repo.recordCompletion({ attemptToken: s.token, coordinatorEpoch: s.epoch, outcome: { kind: 'failure', failure: 'transient', code: 'THREAD_CRASHED', message: 'The Search thread stopped without a result.' } });
  const due = () => recovery.scheduleDueRetries({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect(await due()).toEqual({ kind: 'done', scheduled: 0 });
  await pool.query("UPDATE search_attempts SET retry_at = statement_timestamp() - interval '1 millisecond' WHERE attempt_token = $1", [s.token]);
  expect(await due()).toEqual({ kind: 'done', scheduled: 0 });
  await release(s.token);
  expect(await due()).toEqual({ kind: 'done', scheduled: 1 });
  expect((await one('SELECT retry_kind FROM search_attempts WHERE candidate_id = $1 AND attempt_no = 2', [s.candidateId])).retry_kind).toBe('candidate');
  expect(await one('SELECT kind FROM search_dispatch WHERE dedup_key = $1', [`evaluate:${s.candidateId}:2`])).toEqual({ kind: 'evaluate' });
});
```

- [ ] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/search-recovery.test.ts`.
Expected: FAIL on the missing module.

- [ ] **Step 3: Implement the repository**

Use the `Rules`.

- [ ] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the two files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 25 or Task 28 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [ ] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) delete the `held` or `quarantined` permit condition of part 2. (2) keep the old token in part 1. (3) call `decideInfrastructureRetry` with `infra_retry_count + 1`. Run the test after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-24-worker-recovery-repository.md`.
