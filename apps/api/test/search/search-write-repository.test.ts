// Tests Search search-write-repository behavior with PostgreSQL and separate accounts.
// Run pnpm db:up, then pnpm --filter @crypto-force/api test -- test/search/search-write-repository.test.ts.
// Expected results: docs/build/feat/discovery/implementation/plan/task-29-api-write-repository.md.
// The API global setup rebuilds the test database. No external service uses a test double.
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import {
  createSearchWriteRepository,
  type SearchPreflightManifest,
} from '../../src/repositories/search-write.repository';
import { getTestDatabaseUrl } from '../test-database';

const database = createDatabase(getTestDatabaseUrl().testUrl);
const db = database.db;
const pool = new Pool({ connectionString: getTestDatabaseUrl().testUrl });
const repo = createSearchWriteRepository(db);
const digest = 'e'.repeat(64);

beforeAll(async () => {
  await pool.query(
    "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING",
    [digest],
  );
});
afterAll(async () => {
  await pool.end();
  await database.pool.end();
});
const configuration = createDefaultSearchConfiguration(7);
const preflight: SearchPreflightManifest = {
  configuration,
  evaluation: {
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-02',
    capitalUsd: 10000,
    feePercent: 0.1,
    slippageBps: 5,
  },
  domainSize: '1000',
  excludedCount: '0',
  requiredWarmupBars: 30,
  versions: {
    generatorId: configuration.method,
    generatorVersion: '1.0.0',
    strategyVersions: { rsi: `sha256:${digest}` },
    engineVersion: '1.1.0',
    scoreVersion: `sha256:${digest}`,
    buildDigest: digest,
  },
  buildManifest: {
    abiVersion: 1,
    artifactDigest: digest,
    nodeMajor: 22,
    engineVersion: '1.1.0',
    generatorVersions: { random: '1.0.0', domain_guided: '1.0.0' },
  },
};

async function user() {
  const id = randomUUID();

  await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)', [
    id,
    `${id}@example.test`,
  ]);

  return id;
}

const start = (userId: string, key = randomUUID(), requestDigest = 'r1') =>
  repo.reserveStart({ userId, operationKeyDigest: key, requestDigest, preflight });

async function started(userId: string) {
  const r = await start(userId);

  if (!r.ok) throw new Error(r.failure.code);

  return r.sessionId;
}

async function session(id: string) {
  const { rows } = await pool.query<{
    id: string;
    command_revision: string;
    snapshot_id: string;
    status: string;
    failure_code: string | null;
    input_mode: string;
    evaluated_count: string;
  }>('SELECT * FROM search_sessions WHERE id=$1', [id]);
  const row = rows[0];

  if (!row) throw new Error('Search fixture has no session.');

  return row;
}

async function failedSource(inputState: 'ready' | 'failed') {
  const userId = await user();
  const id = await started(userId);

  await pool.query("SELECT search_finish_session($1, 'failed', '[]'::jsonb, 'INPUT_LOAD_FAILED')", [
    id,
  ]);

  if (inputState === 'ready')
    await pool.query(
      "UPDATE search_snapshots SET input_state = 'ready', ready_at = statement_timestamp(), candle_digest = 'f', candle_format = 'cf-search-candles-v1', candle_count = 2, warmup_count = 1, first_open_time_ms = 1, last_open_time_ms = 2 WHERE id = (SELECT snapshot_id FROM search_sessions WHERE id = $1)",
      [id],
    );

  return { userId, id, revision: BigInt((await session(id)).command_revision) };
}

const retry = (
  s: { userId: string; id: string; revision: bigint },
  inputMode: 'retained_snapshot' | 'reload_input',
  currentNodeMajor = 22,
) =>
  repo.reserveRetry({
    userId: s.userId,
    sourceSessionId: s.id,
    operationKeyDigest: randomUUID(),
    requestDigest: 'r',
    expectedCommandRevision: s.revision,
    inputMode,
    currentNodeMajor,
  });

it('reserves a loading session with a coordinate dispatch and replays the same key', async () => {
  const userId = await user();
  const key = randomUUID();
  const first = await start(userId, key);

  if (!first.ok) throw new Error(first.failure.code);
  expect(await session(first.sessionId)).toMatchObject({
    status: 'running',
    activity: 'loading_input',
    input_mode: 'initial',
  });
  expect(
    (
      await pool.query('SELECT 1 FROM search_dispatch WHERE dedup_key = $1', [
        `coordinate:${first.sessionId}:1`,
      ])
    ).rowCount,
  ).toBe(1);
  const persisted = await pool.query<{ id: string }>(
    'SELECT id FROM search_sessions WHERE user_id=$1',
    [userId],
  );
  const persistedId = persisted.rows[0]?.id;

  expect(await start(userId, key)).toEqual({
    ok: true,
    sessionId: persistedId,
    replayed: true,
    changed: false,
  });
  expect(await start(userId, key, 'r2')).toEqual({
    ok: false,
    failure: { code: 'OPERATION_KEY_REUSED' },
  });
});
it('allows one active session when two starts race', async () => {
  const userId = await user();
  const results = await Promise.all([start(userId), start(userId)]);

  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)).toMatchObject({
    ok: false,
    failure: { code: 'ACTIVE_SESSION_EXISTS' },
  });
});
it('applies pause, rejects a stale command, and stops one time', async () => {
  const userId = await user();
  const id = await started(userId);
  const control = (action: 'pause' | 'resume' | 'stop', revision: bigint) =>
    repo.control({ userId, sessionId: id, action, expectedCommandRevision: revision });

  expect(await control('pause', 9n)).toMatchObject({
    ok: false,
    failure: { code: 'STALE_COMMAND', currentSessionId: id },
  });
  expect(await control('pause', 1n)).toMatchObject({ ok: true, changed: true });
  expect(await control('resume', 2n)).toMatchObject({
    ok: false,
    failure: { code: 'STALE_COMMAND' },
  });
  expect(await control('stop', 2n)).toMatchObject({ ok: true, changed: true });
  expect((await session(id)).command_revision).toBe('3');
  expect(await control('stop', 1n)).toMatchObject({ ok: true, changed: false });
  expect((await session(id)).command_revision).toBe('3');
});
it('fails an expired paused session before a resume', async () => {
  const userId = await user();
  const id = await started(userId);

  await pool.query(
    "UPDATE search_sessions SET status = 'paused', activity = NULL, active_since = NULL, paused_at = statement_timestamp() - interval '8 days', paused_expires_at = statement_timestamp() - interval '1 day' WHERE id = $1",
    [id],
  );
  expect(
    await repo.control({ userId, sessionId: id, action: 'resume', expectedCommandRevision: 1n }),
  ).toMatchObject({ ok: false, failure: { code: 'STALE_COMMAND' } });
  expect(await session(id)).toMatchObject({ status: 'failed', failure_code: 'PAUSED_EXPIRED' });
});
it('retries a ready input with the same snapshot and rejects the wrong mode', async () => {
  const s = await failedSource('ready');

  expect(await retry(s, 'reload_input')).toMatchObject({
    ok: false,
    failure: { code: 'RETRY_INPUT_MODE_MISMATCH', retryInputMode: 'retained_snapshot' },
  });
  const r = await retry(s, 'retained_snapshot');

  if (!r.ok) throw new Error(r.failure.code);
  const [source, next] = [await session(s.id), await session(r.sessionId)];

  expect(next).toMatchObject({
    snapshot_id: source.snapshot_id,
    retry_of_session_id: s.id,
    input_mode: 'retained_snapshot',
    evaluated_count: '0',
  });
});
it('retries a failed input with a new loading snapshot', async () => {
  const s = await failedSource('failed');
  const r = await retry(s, 'reload_input');

  if (!r.ok) throw new Error(r.failure.code);
  const rows = (
    await pool.query<{ input_state: string; configuration_json: unknown }>(
      'SELECT x.input_state, x.configuration_json FROM search_sessions s JOIN search_snapshots x ON x.id = s.snapshot_id WHERE s.id = ANY($1) ORDER BY s.created_at',
      [[s.id, r.sessionId]],
    )
  ).rows;

  expect(rows[1]?.input_state).toBe('loading');
  expect(rows[1]?.configuration_json).toEqual(rows[0]?.configuration_json);
});
it('rejects a retry on another Node major or of an expired source', async () => {
  const s = await failedSource('ready');

  expect(await retry(s, 'retained_snapshot', 23)).toEqual({
    ok: false,
    failure: { code: 'REPLAY_UNAVAILABLE' },
  });
  await pool.query(
    "UPDATE search_sessions SET expires_at = statement_timestamp() - interval '1 second', ended_at = statement_timestamp() - interval '2 seconds' WHERE id = $1",
    [s.id],
  );
  expect(await retry(s, 'retained_snapshot')).toEqual({
    ok: false,
    failure: { code: 'SEARCH_UNAVAILABLE' },
  });
});

it('rejects a missing account and an expired operation key', async () => {
  expect(await start(randomUUID())).toEqual({ ok: false, failure: { code: 'SEARCH_UNAVAILABLE' } });
  const userId = await user();
  const key = randomUUID();

  await start(userId, key);
  await pool.query(
    "UPDATE search_operations SET state='expired' WHERE user_id=$1 AND operation_key_digest=$2",
    [userId, key],
  );
  expect(await start(userId, key)).toEqual({ ok: false, failure: { code: 'SEARCH_UNAVAILABLE' } });
});
it('keeps one reservation for concurrent requests with the same key', async () => {
  const userId = await user();
  const key = randomUUID();
  const results = await Promise.all([start(userId, key), start(userId, key)]);

  expect(results.every((r) => r.ok)).toBe(true);
  expect(results.filter((r) => r.ok && r.replayed)).toHaveLength(1);
  const rows = await pool.query<{ id: string }>('SELECT id FROM search_sessions WHERE user_id=$1', [
    userId,
  ]);

  expect(rows.rows).toHaveLength(1);
});
it('resumes an unexpired paused session and makes repeated pause stale', async () => {
  const userId = await user();
  const id = await started(userId);

  await pool.query(
    "UPDATE search_sessions SET status='paused',activity=NULL,active_since=NULL,paused_at=statement_timestamp(),paused_expires_at=statement_timestamp()+interval '7 days' WHERE id=$1",
    [id],
  );
  expect(
    await repo.control({ userId, sessionId: id, action: 'resume', expectedCommandRevision: 1n }),
  ).toMatchObject({ ok: true, changed: true });
  expect(await session(id)).toMatchObject({
    status: 'running',
    paused_at: null,
    paused_expires_at: null,
    command_revision: '2',
    event_revision: '2',
  });
  expect(
    await repo.control({ userId, sessionId: id, action: 'pause', expectedCommandRevision: 2n }),
  ).toMatchObject({ ok: true });
  expect(
    await repo.control({ userId, sessionId: id, action: 'pause', expectedCommandRevision: 2n }),
  ).toMatchObject({ ok: false, failure: { code: 'STALE_COMMAND' } });
  expect(
    await repo.control({
      userId: await user(),
      sessionId: id,
      action: 'stop',
      expectedCommandRevision: 3n,
    }),
  ).toEqual({ ok: false, failure: { code: 'SEARCH_UNAVAILABLE' } });
});
it('expires paused sessions through the terminal function before a fresh Start', async () => {
  const userId = await user();
  const id = await started(userId);

  await pool.query(
    "UPDATE search_sessions SET status='paused',activity=NULL,active_since=NULL,paused_at=statement_timestamp()-interval '8 days',paused_expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [id],
  );
  await expect(start(userId)).resolves.toMatchObject({ ok: true, replayed: false });
  expect(await session(id)).toMatchObject({ status: 'failed', failure_code: 'PAUSED_EXPIRED' });
  expect(
    (await pool.query('SELECT session_id FROM search_notifications WHERE session_id=$1', [id]))
      .rows,
  ).toHaveLength(1);
  expect(await repo.expirePausedSessions(userId)).toBe(0);
});
it('replays Retry before source revision and active-session checks', async () => {
  const source = await failedSource('ready');
  const key = randomUUID();
  const input = {
    userId: source.userId,
    sourceSessionId: source.id,
    operationKeyDigest: key,
    requestDigest: 'retry',
    expectedCommandRevision: source.revision,
    inputMode: 'retained_snapshot' as const,
    currentNodeMajor: 22,
  };
  const first = await repo.reserveRetry(input);

  if (!first.ok) throw new Error(first.failure.code);
  const persisted = await pool.query<{ session_id: string }>(
    'SELECT session_id FROM search_operations WHERE user_id=$1 AND operation_key_digest=$2',
    [source.userId, key],
  );

  expect(await repo.reserveRetry({ ...input, expectedCommandRevision: 0n })).toEqual({
    ok: true,
    sessionId: persisted.rows[0]?.session_id,
    replayed: true,
    changed: false,
  });
});
it('reads the paused expiry without a session lock when no paused session is due', async () => {
  const userId = await user();
  const id = await started(userId);
  const url = new URL(getTestDatabaseUrl().testUrl);

  url.searchParams.set('options', '-c lock_timeout=500');
  const guarded = createDatabase(url.toString(), { max: 1 });
  const holder = await pool.connect();

  try {
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM search_sessions WHERE id = $1 FOR UPDATE', [id]);
    expect(await createSearchWriteRepository(guarded.db).expirePausedSessions(userId)).toBe(0);
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
    await guarded.pool.end();
  }
});
