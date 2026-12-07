// Tests cleanup, Retry serialization, expiry denial, and artifact retention.
// Uses real Express, Auth, PostgreSQL, and the built artifact through the HTTP harness.
// SQL timestamp fixtures avoid real-time waits. PostgreSQL lock state synchronizes the race.
// Fault evidence: snapshot guard and artifact protection mutations must fail these assertions.
// Expected results: Discovery Task 34 and docs/architecture/21-database.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-cleanup-race.test.ts
import { randomUUID } from 'node:crypto';
import { searchDetailResponseSchema, searchStartResponseSchema } from '@crypto-force/shared';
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

async function expire(id: string) {
  await h.pool.query(
    "UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days', expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [id],
  );
}

async function failed() {
  const account = await h.account();
  const session = await h.start(account.cookie);
  const candidate = await h.seedAccepted(session.id);

  await h.fail(session.id);
  const detail = searchDetailResponseSchema.parse(
    await (await h.request(`/sessions/${session.id}`, { cookie: account.cookie })).json(),
  );

  return { account, session, candidate, detail };
}

it('keeps a snapshot when Retry commits before cleanup', async () => {
  const { account, session, detail } = await failed();
  const retry = await h.request(`/sessions/${session.id}/retry`, {
    cookie: account.cookie,
    method: 'POST',
    headers: { 'Idempotency-Key': randomUUID() },
    body: {
      expectedCommandRevision: detail.session.commandRevision,
      inputMode: 'retained_snapshot',
    },
  });

  expect(retry.status).toBe(201);
  const next = searchStartResponseSchema.parse(await retry.json()).session;

  await expire(session.id);
  await expect(h.pool.query('SELECT search_cleanup_expired(100)')).resolves.toMatchObject({
    rowCount: 1,
  });
  expect(
    (await h.pool.query('SELECT id FROM search_sessions WHERE id=$1', [session.id])).rowCount,
  ).toBe(0);
  expect(
    (await h.pool.query('SELECT id FROM search_snapshots WHERE id=$1', [next.input.snapshotId]))
      .rowCount,
  ).toBe(1);
  expect((await h.request(`/sessions/${next.id}`, { cookie: account.cookie })).status).toBe(200);
});

it('denies expired actions before cleanup and retains an operation tombstone and Library copy', async () => {
  const { account, session, candidate, detail } = await failed();
  const path = `/sessions/${session.id}/candidates/${candidate.candidateId}`;
  const saved = await h.request(path + '/save', {
    cookie: account.cookie,
    method: 'POST',
    body: { name: 'Retained Library strategy' },
  });

  expect(saved.status).toBe(201);
  const operations = await h.pool.query(
    'SELECT operation_key_digest,request_digest,resource_id,user_id FROM search_operations WHERE user_id=$1',
    [account.userId],
  );

  await expire(session.id);

  for (const suffix of [
    '',
    '/candles',
    `/candidates/${candidate.candidateId}?atEventRevision=1`,
    '/audit',
    `/candidates/${candidate.candidateId}/attempts`,
  ]) {
    expect(
      (await h.request(`/sessions/${session.id}${suffix}`, { cookie: account.cookie })).status,
    ).toBe(404);
  }

  for (const action of ['save', 'retest']) {
    expect(
      (
        await h.request(path + '/' + action, {
          cookie: account.cookie,
          method: 'POST',
          body: action === 'save' ? { name: 'Expired strategy' } : {},
        })
      ).status,
    ).toBe(404);
  }
  expect(
    (
      await h.request(`/sessions/${session.id}/retry`, {
        cookie: account.cookie,
        method: 'POST',
        headers: { 'Idempotency-Key': randomUUID() },
        body: {
          expectedCommandRevision: detail.session.commandRevision,
          inputMode: 'retained_snapshot',
        },
      })
    ).status,
  ).toBe(404);
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect(
    (
      await h.pool.query(
        'SELECT operation_key_digest,request_digest,resource_id,user_id FROM search_operations WHERE user_id=$1',
        [account.userId],
      )
    ).rows,
  ).toEqual(operations.rows);
  expect(
    (
      await h.pool.query('SELECT state,session_id FROM search_operations WHERE user_id=$1', [
        account.userId,
      ])
    ).rows,
  ).toEqual([{ state: 'expired', session_id: null }]);
  expect(
    (await h.pool.query('SELECT id FROM strategies WHERE user_id=$1', [account.userId])).rowCount,
  ).toBe(1);
});

it('denies Retry after its blocked reservation observes expiry', async () => {
  const { account, session, detail } = await failed();
  const conn = await h.pool.connect();
  let pending: Promise<Response> | undefined;

  try {
    await conn.query('BEGIN');
    await conn.query('SELECT id FROM search_sessions WHERE id=$1 FOR UPDATE', [session.id]);
    const pid = (await conn.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid;

    pending = h.request(`/sessions/${session.id}/retry`, {
      cookie: account.cookie,
      method: 'POST',
      headers: { 'Idempotency-Key': randomUUID() },
      body: {
        expectedCommandRevision: detail.session.commandRevision,
        inputMode: 'retained_snapshot',
      },
    });
    await expect
      .poll(
        async () =>
          (
            await h.pool.query(
              'SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',
              [pid],
            )
          ).rowCount,
        { timeout: 15000 },
      )
      .toBeGreaterThan(0);
    await conn.query(
      "UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days', expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
      [session.id],
    );
    await conn.query('COMMIT');
    expect((await pending).status).toBe(404);
  } finally {
    await conn.query('ROLLBACK');
    conn.release();
    await pending;
  }
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect(
    (await h.pool.query('SELECT id FROM search_snapshots WHERE id=$1', [session.input.snapshotId]))
      .rowCount,
  ).toBe(0);
});

it('retains referenced and protected artifacts and skips garbage collection with no protected digest', async () => {
  const { session } = await failed();
  const referenced = (
    await h.pool.query<{ build_digest: string }>(
      'SELECT build_digest FROM search_snapshots WHERE id=$1',
      [session.input.snapshotId],
    )
  ).rows[0]?.build_digest;
  const garbage = 'd'.repeat(64);
  const current = 'e'.repeat(64);

  for (const digest of [garbage, current])
    await h.pool.query(
      "INSERT INTO search_engine_artifacts(digest,abi_version,engine_version,byte_size,bytes) VALUES($1,1,'test',3,$2)",
      [digest, Buffer.from('abc')],
    );
  await h.pool.query('SELECT search_cleanup_expired(100,NULL)');
  expect(
    (
      await h.pool.query('SELECT digest FROM search_engine_artifacts WHERE digest=ANY($1)', [
        [garbage, current],
      ])
    ).rowCount,
  ).toBe(2);
  await h.pool.query('SELECT search_cleanup_expired(100,$1)', [current]);
  expect(
    (await h.pool.query('SELECT digest FROM search_engine_artifacts WHERE digest=$1', [garbage]))
      .rowCount,
  ).toBe(0);
  expect(
    (
      await h.pool.query('SELECT digest FROM search_engine_artifacts WHERE digest=ANY($1)', [
        [referenced, current],
      ])
    ).rowCount,
  ).toBe(2);
});

it('finishes overdue Paused sessions with a fresh retention period', async () => {
  const account = await h.account();
  const session = await h.start(account.cookie);

  await h.pool.query(
    "UPDATE search_sessions SET status='paused',activity=NULL,active_since=NULL,paused_at=statement_timestamp()-interval '8 days',paused_expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [session.id],
  );
  await h.pool.query('SELECT search_cleanup_expired(100)');
  expect(
    (
      await h.pool.query(
        "SELECT status,failure_code,expires_at-ended_at=interval '30 days' AS fresh,ended_at>statement_timestamp()-interval '1 minute' AS recent FROM search_sessions WHERE id=$1",
        [session.id],
      )
    ).rows,
  ).toEqual([{ status: 'failed', failure_code: 'PAUSED_EXPIRED', fresh: true, recent: true }]);
  expect(
    (
      await h.pool.query('SELECT terminal_status FROM search_notifications WHERE session_id=$1', [
        session.id,
      ])
    ).rows,
  ).toEqual([{ terminal_status: 'failed' }]);
});
