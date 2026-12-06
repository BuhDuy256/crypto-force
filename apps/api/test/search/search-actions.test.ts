import { z } from 'zod';
// These tests use real Express, Better Auth, PostgreSQL, and the built engine artifact.
// The event bus is in memory. The rate clock and preflight fault are injected at their ports.
// The expiry, notification-owner, and byte faults make the action assertions fail.
// Expected results: docs/architecture/22-api-endpoints.md and docs/architecture/23-security.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-actions.test.ts.
import { createHash, randomUUID } from 'node:crypto';
import {
  searchRetestResponseSchema,
  searchNotificationPageSchema,
  searchNotificationSchema,
  searchDetailResponseSchema,
  strategyLibraryItemSchema,
} from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';

function parseRetest(input: unknown) {
  return searchRetestResponseSchema.parse(input);
}

function parseDetail(input: unknown) {
  return searchDetailResponseSchema.parse(input);
}

function parseNotifications(input: unknown) {
  return searchNotificationPageSchema.parse(input);
}

function parseSaved(input: unknown) {
  return z.strictObject({ strategy: strategyLibraryItemSchema }).parse(input);
}

function parseRead(input: unknown) {
  return z.strictObject({ notification: searchNotificationSchema }).parse(input);
}

let h: SearchHttpHarness;

beforeAll(async () => {
  h = await createSearchHttpHarness();
});
afterAll(async () => {
  await h.close();
  await h.pool.end();
});
it('saves and matches without a manual run', async () => {
  const a = await h.account();
  const s = await h.start(a.cookie);
  const c = await h.seedAccepted(s.id);
  const path = `/sessions/${s.id}/candidates/${c.candidateId}`;
  const before = await h.pool.query<{ id: string }>(
    'SELECT id FROM backtest_runs WHERE user_id=$1',
    [a.userId],
  );
  const first = parseRetest(
    await (
      await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} })
    ).json(),
  );

  expect(first).toMatchObject({
    libraryMatch: null,
    definition: c.definition,
    warningCode: 'SEARCH_RANGE_OVERLAP',
  });
  expect(first.rules.length).toBeGreaterThan(1);
  const saved = await h.request(`${path}/save`, {
    cookie: a.cookie,
    method: 'POST',
    body: { name: first.strategyName },
  });

  expect(saved.status).toBe(201);
  const result = parseSaved(await saved.json());
  const next = parseRetest(
    await (
      await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} })
    ).json(),
  );

  expect(next.libraryMatch).toEqual({
    strategyId: result.strategy.id,
    version: result.strategy.version,
  });
  expect(
    (
      await h.pool.query<{ id: string }>('SELECT id FROM backtest_runs WHERE user_id=$1', [
        a.userId,
      ])
    ).rows,
  ).toEqual(before.rows);
  await h.fail(s.id);
  await h.pool.query(
    "UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days',expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [s.id],
  );
  expect(
    (
      await h.request(path + '/save', {
        cookie: a.cookie,
        method: 'POST',
        body: { name: 'Expired' },
      })
    ).status,
  ).toBe(404);
});
it('rejects a pending candidate and a forged definition', async () => {
  const a = await h.account();
  const s = await h.start(a.cookie);
  const c = await h.seedAccepted(s.id, { state: 'pending' });
  const path = `/sessions/${s.id}/candidates/${c.candidateId}`;
  const r = await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} });

  expect(r.status).toBe(409);
  expect(await r.json()).toMatchObject({ error: { code: 'CANDIDATE_NOT_READY' } });
  expect(
    (
      await h.request(`${path}/save`, {
        cookie: a.cookie,
        method: 'POST',
        body: { name: 'forged', definition: {} },
      })
    ).status,
  ).toBe(400);
});
it('downloads bytes and isolates audit', async () => {
  const a = await h.account();
  const b = await h.account();
  const s = await h.start(a.cookie);
  const c = await h.seedAccepted(s.id);
  const detail = parseDetail(
    await (await h.request(`/sessions/${s.id}`, { cookie: a.cookie })).json(),
  );
  const rev = detail.session.eventRevision;
  const audit = await h.request(`/sessions/${s.id}/audit?atEventRevision=${rev}&limit=1`, {
    cookie: a.cookie,
  });

  expect(audit.status).toBe(200);
  expect(await audit.json()).toMatchObject({
    candidates: { items: [{ id: c.candidateId, attempts: { items: [{ attemptNo: 1 }] } }] },
  });
  const download = await h.request(`/sessions/${s.id}/candles`, { cookie: a.cookie });
  const bytes = new Uint8Array(await download.arrayBuffer());

  expect(bytes).toEqual(c.candleBytes);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    download.headers.get('x-candle-digest'),
  );

  for (const suffix of [
    '/audit?atEventRevision=1',
    '/candles',
    `/candidates/${c.candidateId}/attempts?atEventRevision=1`,
  ]) {
    const r = await h.request(`/sessions/${s.id}${suffix}`, { cookie: b.cookie });

    expect(r.status).toBe(404);
  }
});
it('ends an expired paused session as Failed before an action and keeps its retention', async () => {
  const a = await h.account();
  const s = await h.start(a.cookie);
  const c = await h.seedAccepted(s.id);

  await h.pool.query(
    "UPDATE search_sessions SET status='paused',activity=NULL,active_since=NULL,paused_at=statement_timestamp()-interval '8 days',paused_expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [s.id],
  );
  const retest = await h.request(`/sessions/${s.id}/candidates/${c.candidateId}/retest`, {
    cookie: a.cookie,
    method: 'POST',
    body: {},
  });
  const { rows } = await h.pool.query<{ status: string; failure_code: string; retained: boolean }>(
    "SELECT status,failure_code,expires_at - ended_at = interval '30 days' AS retained FROM search_sessions WHERE id=$1",
    [s.id],
  );

  expect(rows).toEqual([{ status: 'failed', failure_code: 'PAUSED_EXPIRED', retained: true }]);
  expect(retest.status).toBe(200);
});
it('marks read once and isolates events', async () => {
  const a = await h.account();
  const b = await h.account();
  const s = await h.start(a.cookie);

  await h.fail(s.id);
  const page = parseNotifications(
    await (await h.request('/notifications?unreadOnly=true', { cookie: a.cookie })).json(),
  );

  expect(page.items).toHaveLength(1);
  const item = page.items[0];

  if (!item) throw new Error('Missing notification.');
  const eventId = item.eventId;
  const read = () =>
    h.request(`/notifications/${eventId}/read`, { cookie: a.cookie, method: 'POST', body: {} });
  const first = parseRead(await (await read()).json());

  expect(first.notification.readAt).not.toBeNull();
  expect(await (await read()).json()).toEqual(first);
  expect(
    (
      await h.request(`/notifications/${eventId}/read`, {
        cookie: b.cookie,
        method: 'POST',
        body: {},
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await h.request(`/notifications/${randomUUID()}/read`, {
        cookie: a.cookie,
        method: 'POST',
        body: {},
      })
    ).status,
  ).toBe(404);
});

it('keeps zero-trade metrics in detail and audit while excluding the candidate from Leaderboard', async () => {
  const a = await h.account();
  const session = await h.start(a.cookie);
  const c = await h.seedAccepted(session.id, { totalTrades: 0 });
  const detail = await h.request(`/sessions/${session.id}?candidateId=${c.candidateId}`, {
    cookie: a.cookie,
  });

  expect(detail.status).toBe(200);
  const body = parseDetail(await detail.json());

  expect(body.candidate).toMatchObject({
    state: 'accepted_success',
    metrics: { totalTrades: 0, score: 1, netReturnPercent: 1 },
  });
  expect(body.leaderboard.items).toEqual([]);
  const audit = await h.request(
    `/sessions/${session.id}/audit?atEventRevision=${body.session.eventRevision}`,
    { cookie: a.cookie },
  );

  expect(audit.status).toBe(200);
  expect(await audit.json()).toMatchObject({
    candidates: { items: [{ id: c.candidateId, metrics: { totalTrades: 0, score: 1 } }] },
  });
  expect(
    (
      await h.request(`/sessions/${session.id}/candidates/${c.candidateId}/retest`, {
        cookie: a.cookie,
        method: 'POST',
        body: {},
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await h.request(`/sessions/${session.id}/candidates/${c.candidateId}/save`, {
        cookie: a.cookie,
        method: 'POST',
        body: { name: 'Zero trade' },
      })
    ).status,
  ).toBe(201);
});

it('paginates notifications without losing rows in the same millisecond', async () => {
  const a = await h.account();
  const ids: string[] = [];

  for (let i = 0; i < 3; i++) {
    const session = await h.start(a.cookie);

    await h.fail(session.id);
    ids.push(session.id);
    await h.pool.query(
      'UPDATE search_notifications SET created_at=$2::timestamptz WHERE session_id=$1',
      [session.id, `2026-01-01T00:00:00.00000${i + 1}Z`],
    );
  }
  const seen: string[] = [];
  let cursor: string | null = null;

  for (let i = 0; i < 3; i++) {
    const response = await h.request(
      '/notifications?limit=1' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { cookie: a.cookie },
    );

    expect(response.status).toBe(200);
    const page = parseNotifications(await response.json());

    expect(page.items).toHaveLength(1);
    const item = page.items[0];

    if (!item) throw new Error('Missing notification.');
    seen.push(item.sessionId);
    cursor = page.nextCursor;
  }
  expect(seen).toEqual([ids[2], ids[1], ids[0]]);
  expect(cursor).toBeNull();
});
