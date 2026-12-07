// Fault evidence: Missing lease renewal and fencing checks fail the ownership assertions.
// Tests Search search-coordinator-manager with PostgreSQL and injected boundary drivers.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-coordinator-manager.test.ts
// Expected results come from the Discovery task contract and literal fixture data.
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchPermitRepository } from '../../src/repositories/worker-search-permit.repository';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import {
  createChangedPublisher,
  createSearchCoordinatorManager,
} from '../../src/search/search-coordinator-manager';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60_000);
afterAll(async () => {
  await pool.end();
});

function manager(steps: Array<'continue' | 'ended'>, fenced = { value: false }) {
  let now = 0;
  const coordinator = {
    step: vi.fn(() => Promise.resolve(steps.shift() ?? 'continue')),
    forget: vi.fn(),
    drainInputLoads: vi.fn(() => Promise.resolve()),
  };
  const permits = {
    releasePermitsOfDeadProcesses: vi.fn(() =>
      createWorkerSearchPermitRepository(pool).releasePermitsOfDeadProcesses(),
    ),
  };
  const m = createSearchCoordinatorManager({
    repository: createWorkerSearchRepository(pool),
    recovery: createWorkerSearchRecoveryRepository(pool),
    permits,
    coordinator,
    liveness: { processIncarnation: 'process-a', isFenced: () => fenced.value },
    monotonicNow: () => now,
    logger: pino({ level: 'silent' }),
  });

  return {
    m,
    coordinator,
    permits,
    at: (ms: number) => {
      now = ms;
    },
  };
}

const clearLeases = () =>
  pool.query(
    "UPDATE search_sessions SET status = 'stopped', activity = NULL, active_since = NULL, ended_at = statement_timestamp(), expires_at = statement_timestamp() + interval '30 days' WHERE status IN ('running', 'pausing')",
  );

it('leases a free session, steps it, and drops it when the step ends', async () => {
  await clearLeases();
  const s = await insertSearchSession(pool);
  const h = manager(['continue', 'ended']);

  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([s.sessionId]);
  expect(h.coordinator.step).toHaveBeenCalledWith({ sessionId: s.sessionId, coordinatorEpoch: 1n });
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]);
  expect(h.coordinator.forget).toHaveBeenCalledWith(s.sessionId);
}, 60_000);
it('renews the lease after five seconds and drops a lost lease', async () => {
  await clearLeases();
  const s = await insertSearchSession(pool);
  const h = manager([]);

  await h.m.tick();
  h.at(5_000);
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([s.sessionId]);
  await pool.query("UPDATE search_sessions SET coordinator_id = 'process-b' WHERE id = $1", [
    s.sessionId,
  ]);
  h.at(10_000);
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]);
}, 60_000);
it('forgets all sessions and steps nothing while the process is fenced', async () => {
  await clearLeases();
  await insertSearchSession(pool);
  const fenced = { value: false };
  const h = manager([], fenced);

  await h.m.tick();
  fenced.value = true;
  h.coordinator.step.mockClear();
  await h.m.tick();
  expect(h.m.ownedSessions()).toEqual([]);
  expect(h.coordinator.step).not.toHaveBeenCalled();
}, 60_000);
it('releases the permits of dead processes on each tick', async () => {
  await clearLeases();
  const h = manager([]);

  await h.m.tick();
  await h.m.tick();
  expect(h.permits.releasePermitsOfDeadProcesses).toHaveBeenCalledTimes(2);
}, 60_000);
it('publishes a changed hint with the current revisions', async () => {
  const s = await insertSearchSession(pool);
  const publish = vi.fn(() => Promise.resolve());

  await createChangedPublisher({
    repository: createWorkerSearchRepository(pool),
    bus: { publish },
  })(s.sessionId);
  expect(publish).toHaveBeenCalledWith({
    kind: 'changed',
    userId: s.userId,
    sessionId: s.sessionId,
    eventRevision: '1',
    commandRevision: '1',
    eventId: null,
  });
}, 60_000);
