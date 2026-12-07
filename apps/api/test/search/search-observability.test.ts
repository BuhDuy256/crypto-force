// These tests use real Express, Better Auth, PostgreSQL, and the built engine artifact.
// The event bus is in memory. Session progress rows are seeded in PostgreSQL to assert QA-08 reads.
// Fault check: mutating failedCount to '0' in apps/api/src/repositories/search-read.repository.ts fails the failed-count assertion ('0' vs '2').
// Expected results: docs/UCs/quality-attributes.md (QA-08) and docs/architecture/22-api-endpoints.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-observability.test.ts.
import { searchActiveResponseSchema, searchDetailResponseSchema } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';

let h: SearchHttpHarness;

beforeAll(async () => {
  h = await createSearchHttpHarness();
});
afterAll(async () => {
  await h.close();
  await h.pool.end();
});

it('returns all five QA-08 loop observability metrics and read-time asOf for active and stopped sessions', async () => {
  const account = await h.account();
  const sessionStartedAt = Date.now();
  const started = await h.start(account.cookie);
  const seeded = await h.seedAccepted(started.id);
  const updateAt = Date.now();

  await h.pool.query(
    'UPDATE search_sessions SET emitted_count=3, accepted_sequence=3, failed_count=2, active_ms=4200, event_revision=event_revision+1 WHERE id=$1',
    [started.id],
  );

  const activeResponse = await h.request('/sessions/active', { cookie: account.cookie });
  const activeResponseAt = Date.now();

  expect(activeResponse.status).toBe(200);
  const active = searchActiveResponseSchema.parse(await activeResponse.json());

  expect(active.session).not.toBeNull();
  const runningSession = active.session;

  if (runningSession === null) throw new Error('Expected active Search session.');
  expect(runningSession.status).toBe('running');
  expect(runningSession.activity).toBeNull();
  expect(runningSession.progress.evaluated).toBe('1');
  expect(runningSession.progress.failed).toBe('2');
  expect(BigInt(runningSession.progress.activeMs)).toBeGreaterThanOrEqual(4200n);
  expect(runningSession.best).toMatchObject({
    id: seeded.candidateId,
    name: 'RSI 14',
    score: 1,
  });
  expect(Date.parse(runningSession.createdAt)).toBeGreaterThanOrEqual(sessionStartedAt);
  expect(Date.parse(runningSession.createdAt)).toBeLessThanOrEqual(updateAt);
  expect(Date.parse(runningSession.progress.asOf)).toBeGreaterThanOrEqual(updateAt);
  expect(Date.parse(runningSession.progress.asOf)).toBeLessThanOrEqual(activeResponseAt);
  expect(Date.parse(active.asOf)).toBeGreaterThanOrEqual(updateAt);
  expect(Date.parse(active.asOf)).toBeLessThanOrEqual(Date.now());

  const stopResponse = await h.request(`/sessions/${started.id}/stop`, {
    cookie: account.cookie,
    method: 'POST',
    body: { expectedCommandRevision: runningSession.commandRevision },
  });

  expect(stopResponse.status).toBe(200);

  const detailResponse = await h.request(`/sessions/${started.id}`, { cookie: account.cookie });

  expect(detailResponse.status).toBe(200);
  const detail = searchDetailResponseSchema.parse(await detailResponse.json());

  expect(detail.session.status).toBe('stopped');
  expect(detail.session.activity).toBeNull();
  expect(detail.session.endedAt).not.toBeNull();
  expect(detail.session.progress.evaluated).toBe('1');
  expect(detail.session.progress.failed).toBe('2');
  expect(BigInt(detail.session.progress.activeMs)).toBeGreaterThanOrEqual(4200n);
  expect(detail.session.best?.id).toBe(seeded.candidateId);
  expect(detail.leaderboard.items[0]?.id).toBe(seeded.candidateId);
  expect(Date.parse(detail.session.progress.asOf)).toBeGreaterThanOrEqual(updateAt);
  expect(Date.parse(detail.session.progress.asOf)).toBeLessThanOrEqual(Date.now());
});
