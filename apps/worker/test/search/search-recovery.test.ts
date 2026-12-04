// Tests lease scans and durable retry transactions with PostgreSQL.
// Tests change database timestamps instead of waiting for real time.
// Fault evidence: retaining an old token fails the token-rotation assertion.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-recovery.test.ts
// Expected results: Discovery Task 24 and the Wave 2 design.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;
let repo: ReturnType<typeof createWorkerSearchRepository>;
let permits: ReturnType<typeof createWorkerSearchPermitRepository>;
let recovery: ReturnType<typeof createWorkerSearchRecoveryRepository>;
let processIncarnation: string;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  repo = createWorkerSearchRepository(pool);
  permits = createWorkerSearchPermitRepository(pool);
  recovery = createWorkerSearchRecoveryRepository(pool);
  await pool.query('UPDATE search_capacity SET limit_count = 100');
}, 60_000);
beforeEach(async () => {
  processIncarnation = randomUUID();
  await pool.query(
    "INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')",
    [processIncarnation],
  );
});
afterAll(async () => {
  await pool.end();
});
const rsi = {
  kind: 'rsi' as const,
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};

async function admitted(start: boolean) {
  const s = await insertSearchSession(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const a = await repo.admitCandidate({
    sessionId: s.sessionId,
    coordinatorEpoch: lease.coordinatorEpoch,
    candidate: { sequence: 1, identity: 'id-1', definition: rsi },
  });

  if (a.kind !== 'admitted') throw new Error(a.kind);

  if (start) {
    await permits.acquirePermit({
      attemptToken: a.attemptToken,
      processIncarnation,
      hostId: 'host-a',
    });
    await repo.startAttempt({
      attemptToken: a.attemptToken,
      coordinatorEpoch: lease.coordinatorEpoch,
    });
  }

  return { ...s, epoch: lease.coordinatorEpoch, token: a.attemptToken, candidateId: a.candidateId };
}

async function takeOver(sessionId: string) {
  await pool.query(
    "UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1",
    [sessionId],
  );
  const lease = await repo.acquireLease({ sessionId, coordinatorId: 'c2' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);

  return lease.coordinatorEpoch;
}

const one = async (sql: string, params: unknown[]) =>
  (await pool.query<Record<string, unknown>>(sql, params)).rows[0] ?? {};
const release = (token: string) =>
  permits.releasePermit({ attemptToken: token, processIncarnation, proof: 'thread_terminated' });

it('lists running sessions with a free lease only', async () => {
  const held = await admitted(false);
  const free = await insertSearchSession(pool);
  const ids = await recovery.listCoordinatorCandidates(1000);

  expect(ids).toContain(free.sessionId);
  expect(ids).not.toContain(held.sessionId);
});
it('moves a pending attempt to the new epoch with a new token and a pending dispatch', async () => {
  const s = await admitted(false);

  await pool.query("UPDATE search_dispatch SET state = 'sent' WHERE candidate_id = $1", [
    s.candidateId,
  ]);
  const epoch = await takeOver(s.sessionId);

  expect(
    await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch }),
  ).toEqual({ kind: 'done', moved: 1, superseded: 0, failed: false });
  const attempt = await one(
    'SELECT coordinator_epoch, attempt_token FROM search_attempts WHERE candidate_id = $1',
    [s.candidateId],
  );

  expect(attempt.coordinator_epoch).toBe(String(epoch));
  expect(attempt.attempt_token).not.toBe(s.token);
  expect(
    (await one('SELECT state FROM search_dispatch WHERE candidate_id = $1', [s.candidateId])).state,
  ).toBe('pending');
});
it('waits for the permit proof, then schedules an infrastructure retry after 5 seconds', async () => {
  const s = await admitted(true);
  const epoch = await takeOver(s.sessionId);

  expect(
    await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch }),
  ).toEqual({ kind: 'done', moved: 0, superseded: 0, failed: false });
  await release(s.token);
  expect(
    await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch }),
  ).toEqual({ kind: 'done', moved: 0, superseded: 1, failed: false });
  const retry = await one(
    `SELECT a.retry_kind, a.retry_at - a.created_at = interval '5 seconds' AS delayed,
       a.retry_at = s.infra_retry_at AND a.retry_at = d.available_at AS same_schedule
     FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
     JOIN search_sessions s ON s.id = c.session_id
     JOIN search_dispatch d ON d.candidate_id = a.candidate_id AND d.attempt_no = a.attempt_no
     WHERE a.candidate_id = $1 AND a.attempt_no = 2`,
    [s.candidateId],
  );

  expect(retry).toEqual({ retry_kind: 'infrastructure', delayed: true, same_schedule: true });
  expect(
    await one('SELECT infra_retry_count, activity FROM search_sessions WHERE id = $1', [
      s.sessionId,
    ]),
  ).toEqual({ infra_retry_count: '1', activity: 'recovering' });
});
it('fails the session after three infrastructure recoveries', async () => {
  const s = await admitted(true);
  const epoch = await takeOver(s.sessionId);

  await pool.query('UPDATE search_sessions SET infra_retry_count = 3 WHERE id = $1', [s.sessionId]);
  await release(s.token);
  expect(
    await recovery.recoverAttempts({ sessionId: s.sessionId, coordinatorEpoch: epoch }),
  ).toMatchObject({ failed: true });
  expect(
    await one('SELECT status, failure_code FROM search_sessions WHERE id = $1', [s.sessionId]),
  ).toEqual({ status: 'failed', failure_code: 'INFRASTRUCTURE_RETRY_EXHAUSTED' });
});
it('schedules a candidate retry only after its delay and its permit release', async () => {
  const s = await admitted(true);

  await repo.recordCompletion({
    attemptToken: s.token,
    coordinatorEpoch: s.epoch,
    outcome: {
      kind: 'failure',
      failure: 'transient',
      code: 'THREAD_CRASHED',
      message: 'The Search thread stopped without a result.',
    },
  });
  const due = () =>
    recovery.scheduleDueRetries({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });

  expect(await due()).toEqual({ kind: 'done', scheduled: 0 });
  await pool.query(
    "UPDATE search_attempts SET retry_at = statement_timestamp() - interval '1 millisecond' WHERE attempt_token = $1",
    [s.token],
  );
  expect(await due()).toEqual({ kind: 'done', scheduled: 0 });
  await release(s.token);
  expect(await due()).toEqual({ kind: 'done', scheduled: 1 });
  expect(
    (
      await one(
        'SELECT retry_kind FROM search_attempts WHERE candidate_id = $1 AND attempt_no = 2',
        [s.candidateId],
      )
    ).retry_kind,
  ).toBe('candidate');
  expect(
    await one('SELECT kind FROM search_dispatch WHERE dedup_key = $1', [
      `evaluate:${s.candidateId}:2`,
    ]),
  ).toEqual({ kind: 'evaluate' });
});
