// Tests Search search-read-repository behavior with PostgreSQL and separate accounts.
// Run pnpm db:up, then pnpm --filter @crypto-force/api test -- test/search/search-read-repository.test.ts.
// Expected results: docs/build/feat/discovery/implementation/plan/task-30-api-read-repository-and-cursor.md.
// The API global setup rebuilds the test database. No external service uses a test double.
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { createSearchReadRepository } from '../../src/repositories/search-read.repository';
import { createSearchWriteRepository } from '../../src/repositories/search-write.repository';
import { getTestDatabaseUrl } from '../test-database';

const database = createDatabase(getTestDatabaseUrl().testUrl);
const db = database.db;
const pool = new Pool({ connectionString: getTestDatabaseUrl().testUrl });
const read = createSearchReadRepository(db);
const write = createSearchWriteRepository(db);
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

async function started(existing?: string) {
  const userId = existing ?? randomUUID();

  if (!existing)
    await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)', [
      userId,
      `${userId}@example.test`,
    ]);
  const r = await write.reserveStart({
    userId,
    operationKeyDigest: randomUUID(),
    requestDigest: 'r',
    preflight: {
      configuration: { ...configuration, topK: 3 },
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
    },
  });

  if (!r.ok) throw new Error(r.failure.code);

  return { userId, sessionId: r.sessionId };
}

const definition = JSON.stringify({
  kind: 'rsi',
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
});

async function accepted(
  s: { userId: string; sessionId: string },
  sequence: number,
  score: number,
  netReturn: number,
  maxDd = -1,
  trades = 60,
) {
  const client = await pool.connect();

  await client.query('BEGIN');

  try {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO search_candidates (user_id, session_id, sequence, identity, identity_digest, definition_json, name_snapshot, state, budget_reserved, score, net_return_percent, max_drawdown_percent, win_rate_percent, total_trades, accepted_attempt_no, accepted_at)
    VALUES ($1, $2, $3, $4, $4, $5::jsonb, $4, 'accepted_success', false, $6, $7, $8, 50, $9, 1, statement_timestamp()) RETURNING id`,
        [
          s.userId,
          s.sessionId,
          sequence,
          `c${sequence}`,
          definition,
          score,
          netReturn,
          maxDd,
          trades,
        ],
      )
    ).rows[0]?.id;

    if (!id) throw new Error('Search fixture has no candidate.');
    await client.query(
      "INSERT INTO search_attempts(candidate_id,attempt_no,coordinator_epoch,attempt_token,state,outcome,completed_at) VALUES($1,1,0,$2,'completed','success',statement_timestamp())",
      [id, randomUUID()],
    );
    await client.query('COMMIT');

    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const page = (
  s: { userId: string; sessionId: string },
  sort: 'score' | 'netReturnPercent',
  atEventRevision = '1',
) => read.leaderboard({ ...s, sort, limit: 25, offset: 0, atEventRevision });
const sequences = (r: Awaited<ReturnType<typeof page>>) =>
  r.kind === 'page' ? r.items.map((i) => i.sequence) : r.kind;

it('selects Top-K by score before the display sort and excludes zero trades', async () => {
  const s = await started();

  for (const [seq, score, ret] of [
    [1, 5, 1],
    [2, 4, 9],
    [3, 3, 2],
    [4, 2, 8],
    [5, 1, 3],
  ] as const)
    await accepted(s, seq, score, ret);
  await accepted(s, 6, 10, 10, -1, 0);
  await expect(page(s, 'score').then(sequences)).resolves.toEqual([1, 2, 3]);
  expect(sequences(await page(s, 'netReturnPercent'))).toEqual([2, 3, 1]);
});
it('breaks a score tie by drawdown, then return, then sequence', async () => {
  const s = await started();

  await accepted(s, 1, 2, 1, -5);
  await accepted(s, 2, 2, 1, -1);
  await accepted(s, 3, 2, 4, -5);
  await accepted(s, 4, 2, 4, -5);
  expect(sequences(await page(s, 'score'))).toEqual([2, 3, 4]);
});
it('answers changed for another revision, and unavailable for another owner', async () => {
  const s = await started();

  await accepted(s, 1, 1, 1);
  expect((await page(s, 'score', '0')).kind).toBe('changed');
  expect((await page({ ...s, userId: randomUUID() }, 'score')).kind).toBe('unavailable');
});
it('returns a detail bundle with one revision, the few-trades flag, and inTopK', async () => {
  const s = await started();
  const ids = [
    await accepted(s, 1, 3, 1, -1, 10),
    await accepted(s, 2, 2, 1),
    await accepted(s, 3, 1, 1),
    await accepted(s, 4, 0.5, 1),
  ];
  const firstId = ids[0];
  const fourthId = ids[3];

  if (!firstId || !fourthId) throw new Error('Search fixture has no candidate.');
  await expect(
    read.detail({ ...s, sort: 'score', limit: 25, candidateId: fourthId }),
  ).resolves.toMatchObject({
    leaderboard: { items: [{ sequence: 1, fewTrades: true }, { sequence: 2 }, { sequence: 3 }] },
    session: { best: { sequence: 1 } },
    candidate: { sequence: 4, inTopK: false, eventRevision: '1' },
    eventRevision: '1',
  });
  expect(
    await read.detail({ ...(await started()), sort: 'score', limit: 25, candidateId: firstId }),
  ).toBeNull();
});
it('hides an expired session from detail and active', async () => {
  const s = await started();

  await pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [s.sessionId]);
  await pool.query(
    "UPDATE search_sessions SET expires_at = statement_timestamp() - interval '1 second', ended_at = statement_timestamp() - interval '2 seconds' WHERE id = $1",
    [s.sessionId],
  );
  expect(await read.detail({ ...s, sort: 'score', limit: 25, candidateId: null })).toBeNull();
  expect((await read.active(s.userId)).session).toBeNull();
});
const finish = (id: string) =>
  pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [id]);

it('pages history newest first and hides a session made after the first-page watermark', async () => {
  const a = await started();

  await finish(a.sessionId);
  const b = await started(a.userId);

  await finish(b.sessionId);
  const first = await read.history({ userId: a.userId, limit: 1, after: null, watermark: null });

  expect(first.items.map((i) => i.id)).toEqual([b.sessionId]);
  await expect(
    read.history({ userId: a.userId, limit: 1, after: null, watermark: null }),
  ).resolves.toMatchObject({ hasMore: true });
  const firstItem = first.items[0];

  if (!firstItem) throw new Error('Search history has no item.');
  await started(a.userId);
  await expect(
    read.history({
      userId: a.userId,
      limit: 1,
      after: { createdAt: firstItem.createdAt, id: b.sessionId },
      watermark: first.asOf,
    }),
  ).resolves.toMatchObject({ items: [{ id: a.sessionId }], hasMore: false });
});

it('scopes every read by owner and expiry', async () => {
  const s = await started();
  const candidateId = await accepted(s, 1, 1, 1);

  expect((await read.active(s.userId)).session?.id).toBe(s.sessionId);
  expect((await read.sessionById(s.userId, s.sessionId))?.id).toBe(s.sessionId);
  expect(await read.candidate({ ...s, candidateId, atEventRevision: '1' })).toMatchObject({
    kind: 'candidate',
    candidate: { sequence: 1, inTopK: true },
  });
  const foreign = randomUUID();

  expect(await read.sessionById(foreign, s.sessionId)).toBeNull();
  expect(
    (await read.history({ userId: foreign, limit: 25, after: null, watermark: null })).items,
  ).toEqual([]);
  expect(
    await read.candidate({ ...s, userId: foreign, candidateId, atEventRevision: '1' }),
  ).toEqual({ kind: 'unavailable' });
  expect(await read.candidate({ ...s, candidateId, atEventRevision: '0' })).toMatchObject({
    kind: 'changed',
  });
  await finish(s.sessionId);
  await pool.query(
    "UPDATE search_sessions SET expires_at=statement_timestamp()-interval '1 second',ended_at=statement_timestamp()-interval '2 seconds' WHERE id=$1",
    [s.sessionId],
  );
  expect(await read.sessionById(s.userId, s.sessionId)).toBeNull();
  expect(
    (await read.history({ userId: s.userId, limit: 25, after: null, watermark: null })).items,
  ).toEqual([]);
  expect(await page(s, 'score')).toEqual({ kind: 'unavailable' });
  expect(await read.candidate({ ...s, candidateId, atEventRevision: '1' })).toEqual({
    kind: 'unavailable',
  });
});
it('hides an expired paused session from each read', async () => {
  const s = await started();
  const candidateId = await accepted(s, 1, 1, 1);

  await pool.query(
    "UPDATE search_sessions SET status='paused',activity=NULL,active_since=NULL,paused_at=statement_timestamp()-interval '8 days',paused_expires_at=statement_timestamp()-interval '1 day' WHERE id=$1",
    [s.sessionId],
  );
  expect((await read.active(s.userId)).session).toBeNull();
  expect(await read.sessionById(s.userId, s.sessionId)).toBeNull();
  expect(await read.detail({ ...s, sort: 'score', limit: 25, candidateId })).toBeNull();
  expect(await page(s, 'score')).toEqual({ kind: 'unavailable' });
  expect(await read.candidate({ ...s, candidateId, atEventRevision: '1' })).toEqual({
    kind: 'unavailable',
  });
});
it('pages the retained set for each display sort', async () => {
  const s = await started();

  await accepted(s, 1, 3, 1, -5);
  await accepted(s, 2, 2, 9, -1);
  await accepted(s, 3, 1, 2, -3);
  await accepted(s, 4, 0, 99, 0);
  await pool.query(
    'UPDATE search_candidates SET win_rate_percent=90 WHERE session_id=$1 AND sequence=3',
    [s.sessionId],
  );
  await expect(
    read.leaderboard({ ...s, sort: 'winRatePercent', limit: 1, offset: 0, atEventRevision: '1' }),
  ).resolves.toMatchObject({ kind: 'page', hasMore: true, topK: 3, items: [{ sequence: 3 }] });
  const dd = await read.leaderboard({
    ...s,
    sort: 'maxDrawdownPercent',
    limit: 1,
    offset: 1,
    atEventRevision: '1',
  });

  if (dd.kind !== 'page') throw new Error('Search page is unavailable.');
  expect(dd.items.map((i) => i.sequence)).toEqual([3]);
});
it('maps counters, the active clock, failure and retry mode', async () => {
  const s = await started();

  await pool.query(
    "UPDATE search_sessions SET active_ms=9007199254740993,active_since=statement_timestamp()-interval '2 seconds' WHERE id=$1",
    [s.sessionId],
  );
  const running = await read.sessionById(s.userId, s.sessionId);

  expect(BigInt(running?.progress.activeMs ?? '0')).toBeGreaterThanOrEqual(9007199254742993n);
  expect(await read.sessionById(s.userId, s.sessionId)).toMatchObject({
    progress: { emitted: '0', evaluated: '0', rounds: '0' },
  });
  await pool.query("SELECT search_finish_session($1,'failed','[]'::jsonb,'INPUT_LOAD_FAILED')", [
    s.sessionId,
  ]);
  expect(await read.sessionById(s.userId, s.sessionId)).toMatchObject({
    failure: {
      code: 'INPUT_LOAD_FAILED',
      message: 'The market data for this Search could not load.',
    },
    retryInputMode: 'reload_input',
  });
});

it('reads profitFactor, sharpeRatio, avgJobDurationMs, and runningCandidates from PostgreSQL', async () => {
  const s = await started();
  const firstId = await accepted(s, 1, 75, 12, -4, 60);

  await pool.query(
    `UPDATE search_candidates
     SET metrics_json = '{"profitFactor":1.92,"sharpeRatio":1.35}'::jsonb
     WHERE id = $1`,
    [firstId],
  );
  await pool.query(
    `UPDATE search_sessions
     SET emitted_count = 2, accepted_sequence = 1, evaluated_count = 1, reserved_count = 1
     WHERE id = $1`,
    [s.sessionId],
  );
  await pool.query(
    `UPDATE search_attempts
     SET started_at = statement_timestamp() - interval '400 milliseconds',
         completed_at = statement_timestamp()
     WHERE candidate_id = $1 AND attempt_no = 1`,
    [firstId],
  );
  const runningRow = (
    await pool.query<{ id: string }>(
      `INSERT INTO search_candidates (user_id, session_id, sequence, identity, identity_digest, definition_json, name_snapshot, state, budget_reserved, current_attempt_no)
       VALUES ($1, $2, 2, 'c2', 'c2', $3::jsonb, 'MA 10/50 + RSI 14', 'pending', true, 1) RETURNING id`,
      [s.userId, s.sessionId, definition],
    )
  ).rows[0];

  if (!runningRow) throw new Error('Running candidate fixture was not inserted.');
  await pool.query(
    `INSERT INTO search_attempts (candidate_id, attempt_no, coordinator_epoch, attempt_token, state, started_at, deadline_at)
     VALUES ($1, 1, 0, gen_random_uuid(), 'running', statement_timestamp(), statement_timestamp() + interval '5 minutes')`,
    [runningRow.id],
  );
  const detail = await read.detail({ ...s, sort: 'score', limit: 25, candidateId: firstId });

  expect(detail?.leaderboard.items[0]).toMatchObject({
    profitFactor: 1.92,
    sharpeRatio: 1.35,
  });
  expect(detail?.candidate?.metrics).toMatchObject({
    profitFactor: 1.92,
    sharpeRatio: 1.35,
  });
  expect(detail?.session.progress.avgJobDurationMs).toBe(400);
  expect(detail?.session.progress.runningCandidates).toEqual([
    { id: runningRow.id, sequence: 2, name: 'MA 10/50 + RSI 14' },
  ]);
});
