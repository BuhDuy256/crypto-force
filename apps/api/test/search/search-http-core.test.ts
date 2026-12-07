// These tests use real Express, Better Auth, PostgreSQL, and the built engine artifact.
// The event bus is in memory. The rate clock and preflight fault are injected at their ports.
// The operation fault makes replay recompute preflight and fail.
// Expected results: docs/architecture/22-api-endpoints.md and docs/architecture/23-security.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-http-core.test.ts.
import { randomUUID } from 'node:crypto';
import {
  createDefaultSearchConfiguration,
  searchPreflightResponseSchema,
  searchStartResponseSchema,
  searchDetailResponseSchema,
} from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';

function parsePreflight(input: unknown) {
  return searchPreflightResponseSchema.parse(input);
}

function parseStart(input: unknown) {
  return searchStartResponseSchema.parse(input);
}

function parseDetail(input: unknown) {
  return searchDetailResponseSchema.parse(input);
}

let h: SearchHttpHarness;

beforeAll(async () => {
  h = await createSearchHttpHarness();
});
afterAll(async () => {
  await h.close();
  await h.pool.end();
});

function body() {
  return {
    configuration: createDefaultSearchConfiguration(7),
    evaluation: {
      pair: 'BTCUSDT',
      timeframe: '1h',
      from: '2026-01-01',
      to: '2026-01-02',
      capitalUsd: 10000,
      feePercent: 0.1,
      slippageBps: 5,
    },
  };
}

it('authenticates before parsing invalid JSON', async () => {
  const r = await h.request('/sessions', { method: 'POST', rawBody: '{' });

  expect(r.status).toBe(401);
  expect(await r.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
});
it('preflights without a reservation, replays Start, and rejects key reuse', async () => {
  const a = await h.account();
  const input = body();
  const p = parsePreflight(
    await (await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: input })).json(),
  );

  expect(p.configuration.seed).toBe(7);
  expect(BigInt(p.domainSize)).toBeGreaterThan(0n);
  expect(
    (await h.pool.query('SELECT 1 FROM search_sessions WHERE user_id=$1', [a.userId])).rowCount,
  ).toBe(0);
  const options = {
    cookie: a.cookie,
    method: 'POST',
    body: { ...input, preflightDigest: p.preflightDigest },
    headers: { 'Idempotency-Key': randomUUID() },
  };
  const first = await h.request('/sessions', options);

  expect(first.status).toBe(201);
  const s = parseStart(await first.json());

  expect(s.session.activity).toBe('loading_input');
  h.preflightFault = true;
  const replay = await h.request('/sessions', options);

  h.preflightFault = false;
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ replayed: true, session: { id: s.session.id } });
  const reused = await h.request('/sessions', {
    ...options,
    body: { ...options.body, preflightDigest: 'different' },
  });

  expect(reused.status).toBe(409);
  expect(await reused.json()).toMatchObject({ error: { code: 'OPERATION_KEY_REUSED' } });
});
it('rejects a changed preflight without reserving', async () => {
  const a = await h.account();
  const r = await h.request('/sessions', {
    cookie: a.cookie,
    method: 'POST',
    headers: { 'Idempotency-Key': randomUUID() },
    body: { ...body(), preflightDigest: 'old' },
  });

  expect(r.status).toBe(409);
  expect(await r.json()).toMatchObject({
    error: { code: 'PREFLIGHT_CHANGED', preflight: { configuration: { seed: 7 } } },
  });
  expect(
    (await h.pool.query('SELECT 1 FROM search_operations WHERE user_id=$1', [a.userId])).rowCount,
  ).toBe(0);
});
it('rejects wrong Origin and Content-Type and limits bodies', async () => {
  const a = await h.account();

  for (const headers of [
    { origin: 'https://foreign.test' },
    { origin: 'null' },
    { 'content-type': 'text/plain' },
  ]) {
    const r = await h.request('/preflight', {
      cookie: a.cookie,
      method: 'POST',
      body: body(),
      headers,
    });

    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: { code: 'INVALID_REQUEST' } });
  }
  const r = await h.request('/sessions', {
    cookie: a.cookie,
    method: 'POST',
    rawBody: JSON.stringify({ x: 'x'.repeat(65536) }),
  });

  expect(r.status).toBe(413);
  expect(await r.json()).toMatchObject({ error: { code: 'REQUEST_TOO_LARGE' } });
});
it('isolates owners and rejects stale control', async () => {
  const a = await h.account();
  const b = await h.account();
  const s = await h.start(a.cookie);
  const foreign = await h.request(`/sessions/${s.id}`, { cookie: b.cookie });
  const missing = await h.request(`/sessions/${randomUUID()}`, { cookie: b.cookie });

  expect(foreign.status).toBe(404);
  expect(await foreign.json()).toEqual(await missing.json());
  expect(foreign.headers.get('cache-control')).toBe('private, no-store');
  const r = await h.request(`/sessions/${s.id}/pause`, {
    cookie: a.cookie,
    method: 'POST',
    body: { expectedCommandRevision: '9' },
  });

  expect(r.status).toBe(409);
  expect(await r.json()).toMatchObject({
    error: { code: 'STALE_COMMAND', currentSession: { id: s.id } },
  });
});
it('applies the preflight rate bucket per account', async () => {
  const a = await h.account();

  for (let i = 0; i < 10; i++)
    expect(
      (await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() })).status,
    ).toBe(200);
  const r = await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() });

  expect(r.status).toBe(429);
  expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await r.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
  h.advanceRateClock(60001);
  expect(
    (await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() })).status,
  ).toBe(200);
});

it('replays Retry before checking the source expiry', async () => {
  const a = await h.account();
  const source = await h.start(a.cookie);

  await h.fail(source.id);
  const response = await h.request(`/sessions/${source.id}`, { cookie: a.cookie });

  expect(response.status).toBe(200);
  const detail = parseDetail(await response.json());
  const options = {
    cookie: a.cookie,
    method: 'POST',
    headers: { 'Idempotency-Key': randomUUID() },
    body: { expectedCommandRevision: detail.session.commandRevision, inputMode: 'reload_input' },
  };
  const created = await h.request(`/sessions/${source.id}/retry`, options);

  expect(created.status).toBe(201);
  const child = parseStart(await created.json());

  await h.pool.query(
    "UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days',expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [source.id],
  );
  const replay = await h.request(`/sessions/${source.id}/retry`, options);

  expect(replay.status).toBe(200);
  expect(parseStart(await replay.json())).toMatchObject({
    replayed: true,
    session: { id: child.session.id },
  });
});
