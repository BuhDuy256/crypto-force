// Search contracts use real Auth, PostgreSQL, HTTP, and the built artifact.
// Only the event bus is injected. Expected results: Discovery API and Security contracts.
// Run this file separately with the API test command in its task report.
import { createHash, randomUUID } from 'node:crypto';
import { searchRetestResponseSchema } from '@crypto-force/shared';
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
it('saves and matches without a manual run', async () => {
  const a = await h.account();
  const s = await h.start(a.cookie);
  const c = await h.seedAccepted(s.id);
  const path = `/sessions/${s.id}/candidates/${c.candidateId}`;
  const before = await h.pool.query('SELECT id FROM backtest_runs WHERE user_id=$1', [a.userId]);
  const first = searchRetestResponseSchema.parse(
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
  const result = await saved.json();
  const next = searchRetestResponseSchema.parse(
    await (
      await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} })
    ).json(),
  );
  expect(next.libraryMatch).toEqual({
    strategyId: result.strategy.id,
    version: result.strategy.version,
  });
  expect(
    (await h.pool.query('SELECT id FROM backtest_runs WHERE user_id=$1', [a.userId])).rows,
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
  const detail = await (await h.request(`/sessions/${s.id}`, { cookie: a.cookie })).json();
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
it('marks read once and isolates events', async () => {
  const a = await h.account();
  const b = await h.account();
  const s = await h.start(a.cookie);
  await h.fail(s.id);
  const page = await (
    await h.request('/notifications?unreadOnly=true', { cookie: a.cookie })
  ).json();
  expect(page.items).toHaveLength(1);
  const eventId = page.items[0].eventId;
  const read = () =>
    h.request(`/notifications/${eventId}/read`, { cookie: a.cookie, method: 'POST', body: {} });
  const first = await (await read()).json();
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
