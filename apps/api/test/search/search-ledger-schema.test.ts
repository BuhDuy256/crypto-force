// Tests PostgreSQL constraints of the Search ledger tables.
// Sources: docs/architecture/21-database.md and ADR-025 in docs/architecture/30-decisions.md.
// Run pnpm db:up, then:
// pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts
// apps/api/test/global-setup.ts rebuilds <POSTGRES_DB>_test from apps/api/drizzle/.
// Each test creates its own account. Account deletion removes its ledger rows.
// The tests use PostgreSQL directly. They do not use a fake database.
// Mutation evidence: removing the active-user index failed two tests.
// Removing checks, foreign keys and selected unique constraints failed all 18 tests.
// Results: docs/build/feat/discovery/implementation/reports/task-16-search-ledger-tables.md.
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getTestDatabaseUrl } from '../test-database';

const pool = new Pool({ connectionString: getTestDatabaseUrl().testUrl });
const userIds: string[] = [];

afterEach(async () => {
  await pool.query('DELETE FROM "user" WHERE id = ANY($1)', [userIds.splice(0)]);
});
afterAll(async () => {
  await pool.end();
});

const artifactDigest = 'a'.repeat(64);

beforeAll(async () => {
  await pool.query(
    "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING",
    [artifactDigest],
  );
});

function postgresError(error: unknown): { code: string; constraint?: string } | undefined {
  let current: unknown = error;

  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return undefined;
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };

    if (typeof code === 'string') {
      return typeof constraint === 'string' ? { code, constraint } : { code };
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

type Row = Record<string, unknown>;

async function insert(table: string, values: Row, client: Pool | PoolClient = pool): Promise<Row> {
  const keys = Object.keys(values);
  const params = keys.map((key) => {
    const value = values[key];

    return value !== null &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      !Buffer.isBuffer(value)
      ? JSON.stringify(value)
      : value;
  });
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`;
  const result = await client.query(sql, params);

  return result.rows[0] as Row;
}

async function expectCode(action: Promise<unknown>, code: string) {
  const error = await action.then(
    () => undefined,
    (caught: unknown) => caught,
  );

  expect(postgresError(error)?.code).toBe(code);
}

async function createUser() {
  const id = `search-ledger-${randomUUID()}`;

  await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    id,
    'Search Ledger',
    `${id}@example.com`,
  ]);
  userIds.push(id);

  return id;
}

const snapshotValues = (userId: string): Row => ({
  user_id: userId,
  input_state: 'loading',
  input_started_at: new Date('2026-01-01T00:00:00Z'),
  configuration_json: {},
  evaluation_json: {},
  generator_id: 'random',
  generator_version: '1.0.0',
  engine_version: '1.1.0',
  score_version: 'sha256:a',
  strategy_versions_json: {},
  build_digest: artifactDigest,
  build_manifest_json: {},
  domain_size: '123456789012345678901234567890',
  excluded_count: '0',
  required_warmup_bars: 14,
});
const readyValues: Row = {
  input_state: 'ready',
  ready_at: new Date('2026-01-01T00:00:00Z'),
  candle_digest: 'c',
  candle_format: 'cf-search-candles-v1',
  candle_count: 100,
  warmup_count: 14,
  first_open_time_ms: 1767225600000,
  last_open_time_ms: 1767581999999,
};
const running = (userId: string, snapshotId: unknown): Row => ({
  user_id: userId,
  snapshot_id: snapshotId,
  input_mode: 'initial',
  status: 'running',
  active_since: new Date('2026-01-01T00:00:00Z'),
});
const ended: Row = {
  status: 'completed',
  active_since: null,
  ended_at: new Date('2026-01-01T00:00:00Z'),
  expires_at: new Date(Date.UTC(2027, 0, 1)),
};

async function sessionFixture() {
  const userId = await createUser();
  const snapshot = await insert('search_snapshots', { ...snapshotValues(userId), ...readyValues });
  const session = await insert('search_sessions', running(userId, snapshot.id));

  return { userId, snapshot, session };
}

const candidate = (userId: string, sessionId: unknown, sequence: number): Row => ({
  user_id: userId,
  session_id: sessionId,
  sequence,
  round_number: 1,
  identity: `{"sequence":${sequence}}`,
  identity_digest: `d${sequence}`,
  definition_json: {},
  name_snapshot: 'RSI 14',
  state: 'pending',
  current_attempt_no: 1,
  budget_reserved: true,
});
const accepted: Row = {
  state: 'accepted_success',
  budget_reserved: false,
  score: '61.25',
  net_return_percent: '4.5',
  max_drawdown_percent: '-3.25',
  win_rate_percent: '55',
  total_trades: 12,
  accepted_at: new Date('2026-01-01T00:00:00Z'),
  accepted_attempt_no: 1,
};
const attempt = (candidateId: unknown, attemptNo: number): Row => ({
  candidate_id: candidateId,
  attempt_no: attemptNo,
  coordinator_epoch: 0,
  attempt_token: randomUUID(),
  state: 'pending',
});

describe('Search ledger schema', () => {
  it('keeps one active session for each account', async () => {
    const { userId, snapshot, session } = await sessionFixture();

    await expectCode(insert('search_sessions', running(userId, snapshot.id)), '23505');
    await pool.query(
      'UPDATE search_sessions SET status = $2, active_since = NULL, ended_at = $3, expires_at = $4 WHERE id = $1',
      [session.id, 'completed', ended.ended_at, ended.expires_at],
    );
    expect((await insert('search_sessions', running(userId, snapshot.id))).command_revision).toBe(
      '1',
    );
  });
  it('rejects an Idle status and an activity outside Running or Pausing', async () => {
    const { userId, snapshot } = await sessionFixture();

    await expectCode(
      insert('search_sessions', { ...running(userId, snapshot.id), ...ended, status: 'idle' }),
      '23514',
    );
    await expectCode(
      insert('search_sessions', {
        ...running(userId, snapshot.id),
        ...ended,
        activity: 'recovering',
      }),
      '23514',
    );
  });
  it('rejects counters that break the accepted prefix', async () => {
    const { userId, snapshot } = await sessionFixture();
    const base = { ...running(userId, snapshot.id), ...ended };

    await expectCode(
      insert('search_sessions', {
        ...base,
        emitted_count: 1,
        accepted_sequence: 2,
        evaluated_count: 2,
      }),
      '23514',
    );
    await expectCode(
      insert('search_sessions', {
        ...base,
        emitted_count: 3,
        accepted_sequence: 2,
        evaluated_count: 1,
      }),
      '23514',
    );
    await expectCode(
      insert('search_sessions', {
        ...base,
        emitted_count: 3,
        accepted_sequence: 2,
        evaluated_count: 2,
        reserved_count: 2,
      }),
      '23514',
    );
  });
  it('requires the clock columns of each state', async () => {
    const { userId, snapshot } = await sessionFixture();

    await expectCode(
      insert('search_sessions', { ...running(userId, snapshot.id), ...ended, ended_at: null }),
      '23514',
    );
    await expectCode(
      insert('search_sessions', {
        ...running(userId, snapshot.id),
        ...ended,
        status: 'paused',
        ended_at: null,
        expires_at: null,
      }),
      '23514',
    );
  });
  it('requires every candle field of a ready snapshot and a warm-up below the candle count', async () => {
    const userId = await createUser();

    await expectCode(
      insert('search_snapshots', {
        ...snapshotValues(userId),
        ...readyValues,
        candle_digest: null,
      }),
      '23514',
    );
    await expectCode(
      insert('search_snapshots', { ...snapshotValues(userId), ...readyValues, warmup_count: 100 }),
      '23514',
    );
    await expectCode(
      insert('search_snapshots', { ...snapshotValues(userId), domain_size: '1.5' }),
      '23514',
    );
    expect((await insert('search_snapshots', snapshotValues(userId))).ready_at).toBeNull();
  });
  it('blocks the delete of a referenced snapshot and keeps a retry after its source goes', async () => {
    const { userId, snapshot, session } = await sessionFixture();

    await expectCode(
      pool.query('DELETE FROM search_snapshots WHERE id = $1', [snapshot.id]),
      '23503',
    );
    await pool.query(
      'UPDATE search_sessions SET status = $2, active_since = NULL, ended_at = $3, expires_at = $4 WHERE id = $1',
      [session.id, 'failed', ended.ended_at, ended.expires_at],
    );
    const retry = await insert('search_sessions', {
      ...running(userId, snapshot.id),
      input_mode: 'retained_snapshot',
      retry_of_session_id: session.id,
    });

    await pool.query('DELETE FROM search_sessions WHERE id = $1', [session.id]);
    const { rows } = await pool.query(
      'SELECT retry_of_session_id, user_id FROM search_sessions WHERE id = $1',
      [retry.id],
    );

    expect(rows).toEqual([{ retry_of_session_id: null, user_id: userId }]);
  });
  it('keeps sequence and identity unique within a session', async () => {
    const { userId, session } = await sessionFixture();

    await insert('search_candidates', candidate(userId, session.id, 1));
    await expectCode(
      insert('search_candidates', {
        ...candidate(userId, session.id, 1),
        identity_digest: 'other',
      }),
      '23505',
    );
    await expectCode(
      insert('search_candidates', { ...candidate(userId, session.id, 2), identity_digest: 'd1' }),
      '23505',
    );
  });
  it('requires finite metrics for an accepted success and no score for an accepted failure', async () => {
    const { userId, session } = await sessionFixture();

    await expectCode(
      insert('search_candidates', {
        ...candidate(userId, session.id, 1),
        ...accepted,
        score: 'NaN',
      }),
      '23514',
    );
    await expectCode(
      insert('search_candidates', {
        ...candidate(userId, session.id, 2),
        ...accepted,
        total_trades: null,
      }),
      '23514',
    );
    await expectCode(
      insert('search_candidates', {
        ...candidate(userId, session.id, 3),
        state: 'accepted_failure',
        budget_reserved: false,
        failure_code: 'X',
        score: '1',
        accepted_at: new Date('2026-01-01T00:00:00Z'),
        accepted_attempt_no: 1,
      }),
      '23514',
    );
    await expectCode(
      insert('search_candidates', { ...candidate(userId, session.id, 4), state: 'discarded' }),
      '23514',
    );
  });
  it('checks the accepted attempt at commit time', async () => {
    const { userId, session } = await sessionFixture();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const row = await insert(
        'search_candidates',
        { ...candidate(userId, session.id, 1), ...accepted },
        client,
      );

      await insert(
        'search_attempts',
        {
          ...attempt(row.id, 1),
          state: 'completed',
          completed_at: new Date('2026-01-01T00:00:00Z'),
          outcome: 'success',
        },
        client,
      );
      await client.query('COMMIT');
      await client.query('BEGIN');
      await insert(
        'search_candidates',
        { ...candidate(userId, session.id, 2), ...accepted, accepted_attempt_no: 2 },
        client,
      );
      await expectCode(client.query('COMMIT'), '23503');
    } finally {
      client.release();
    }
  });
  it('requires start and deadline for a running attempt', async () => {
    const { userId, session } = await sessionFixture();
    const row = await insert('search_candidates', candidate(userId, session.id, 1));

    await expectCode(
      insert('search_attempts', { ...attempt(row.id, 1), state: 'running' }),
      '23514',
    );
    await expectCode(insert('search_attempts', { ...attempt(row.id, 0) }), '23514');
    const started = await insert('search_attempts', {
      ...attempt(row.id, 1),
      state: 'running',
      started_at: new Date('2026-01-01T00:00:00Z'),
      deadline_at: new Date('2026-01-01T00:10:00Z'),
    });

    expect(started.state).toBe('running');
  });
  it('deletes account ledger rows and retains the shared engine artifact', async () => {
    const { userId, snapshot, session } = await sessionFixture();
    const row = await insert('search_candidates', candidate(userId, session.id, 1));

    await insert('search_attempts', attempt(row.id, 1));
    await insert('search_candle_chunks', {
      snapshot_id: snapshot.id,
      chunk_index: 0,
      payload: Buffer.from('abc'),
      candle_count: 1,
      payload_digest: 'chunk',
    });
    await pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
    const { rows } = await pool.query(
      'SELECT (SELECT count(*) FROM search_sessions WHERE user_id = $1)::int AS sessions, (SELECT count(*) FROM search_snapshots WHERE user_id = $1)::int AS snapshots, (SELECT count(*) FROM search_candidates WHERE user_id = $1)::int AS candidates, (SELECT count(*) FROM search_attempts WHERE candidate_id = $2)::int AS attempts, (SELECT count(*) FROM search_candle_chunks WHERE snapshot_id = $3)::int AS chunks, (SELECT count(*) FROM search_engine_artifacts WHERE digest = $4)::int AS artifacts',
      [userId, row.id, snapshot.id, artifactDigest],
    );

    expect(rows[0]).toEqual({
      sessions: 0,
      snapshots: 0,
      candidates: 0,
      attempts: 0,
      chunks: 0,
      artifacts: 1,
    });
  });
  it('keeps a referenced engine artifact and checks its digest and size', async () => {
    await sessionFixture();
    await expectCode(
      pool.query('DELETE FROM search_engine_artifacts WHERE digest = $1', [artifactDigest]),
      '23503',
    );
    await expectCode(
      pool.query(
        "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ('XYZ', 1, '1.1.0', 3, decode('616263', 'hex'))",
      ),
      '23514',
    );
    await expectCode(
      pool.query(
        "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 4, decode('616263', 'hex'))",
        ['c'.repeat(64)],
      ),
      '23514',
    );
    const userId = await createUser();

    await expectCode(
      insert('search_snapshots', { ...snapshotValues(userId), build_digest: 'd'.repeat(64) }),
      '23503',
    );
  });
  it('creates the named indexes', async () => {
    const { rows } = await pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE tablename IN ('search_sessions', 'search_candidates', 'search_attempts')",
    );

    expect(rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'search_sessions_active_user_uidx',
        'search_sessions_user_created_idx',
        'search_sessions_expires_idx',
        'search_sessions_paused_expires_idx',
        'search_sessions_lease_idx',
        'search_sessions_snapshot_idx',
        'search_candidates_top_k_idx',
        'search_candidates_unapplied_idx',
        'search_attempts_retry_idx',
        'search_attempts_deadline_idx',
      ]),
    );
  });
  it('checks chunk bounds, uniqueness and snapshot deletion cascade', async () => {
    const userId = await createUser();
    const snapshot = await insert('search_snapshots', snapshotValues(userId));
    const chunk: Row = {
      snapshot_id: snapshot.id,
      chunk_index: 0,
      payload: Buffer.from('abc'),
      candle_count: 1,
      payload_digest: 'chunk',
    };

    await expectCode(insert('search_candle_chunks', { ...chunk, chunk_index: -1 }), '23514');
    await expectCode(insert('search_candle_chunks', { ...chunk, candle_count: 0 }), '23514');
    const stored = await insert('search_candle_chunks', chunk);

    expect(stored.payload).toEqual(Buffer.from('abc'));
    await expectCode(insert('search_candle_chunks', chunk), '23505');
    await pool.query('DELETE FROM search_snapshots WHERE id = $1', [snapshot.id]);
    const { rows } = await pool.query(
      'SELECT count(*)::int AS count FROM search_candle_chunks WHERE snapshot_id = $1',
      [snapshot.id],
    );

    expect(rows).toEqual([{ count: 0 }]);
  });
  it('rejects cross-account snapshot, retry and candidate references', async () => {
    const { userId, snapshot, session } = await sessionFixture();
    const otherId = await createUser();
    const otherSnapshot = await insert('search_snapshots', snapshotValues(otherId));

    await expectCode(insert('search_sessions', running(otherId, snapshot.id)), '23503');
    await expectCode(
      insert('search_sessions', {
        ...running(otherId, otherSnapshot.id),
        retry_of_session_id: session.id,
      }),
      '23503',
    );
    await expectCode(insert('search_candidates', candidate(otherId, session.id, 1)), '23503');
    expect(userId).not.toBe(otherId);
  });
  it('rejects invalid domain sizes and requires each ready field', async () => {
    const userId = await createUser();

    for (const column of ['domain_size', 'excluded_count']) {
      for (const value of ['-1', '1.5', 'NaN', 'Infinity', '-Infinity']) {
        await expectCode(
          insert('search_snapshots', { ...snapshotValues(userId), [column]: value }),
          '23514',
        );
      }
    }

    for (const column of [
      'ready_at',
      'candle_digest',
      'candle_format',
      'candle_count',
      'warmup_count',
      'first_open_time_ms',
      'last_open_time_ms',
    ]) {
      await expectCode(
        insert('search_snapshots', { ...snapshotValues(userId), ...readyValues, [column]: null }),
        '23514',
      );
    }
    const stored = await insert('search_snapshots', snapshotValues(userId));

    expect(stored.domain_size).toBe('123456789012345678901234567890');
  });
  it('requires finite values for each accepted numeric metric', async () => {
    const { userId, session } = await sessionFixture();

    for (const column of [
      'score',
      'net_return_percent',
      'max_drawdown_percent',
      'win_rate_percent',
    ]) {
      for (const value of [null, 'NaN', 'Infinity', '-Infinity']) {
        await expectCode(
          insert('search_candidates', {
            ...candidate(userId, session.id, 1),
            ...accepted,
            [column]: value,
          }),
          '23514',
        );
      }
    }
  });
  it('checks attempt uniqueness, outcome and completion fields', async () => {
    const { userId, session } = await sessionFixture();
    const row = await insert('search_candidates', candidate(userId, session.id, 1));
    const values = attempt(row.id, 1);

    await insert('search_attempts', values);
    await expectCode(insert('search_attempts', { ...values, attempt_no: 2 }), '23505');

    for (const invalid of [
      { attempt_no: 2, state: 'invalid' },
      { attempt_no: 2, outcome: 'invalid' },
      { attempt_no: 2, retry_kind: 'invalid' },
      { attempt_no: 2, coordinator_epoch: -1 },
      { attempt_no: 2, state: 'completed', outcome: 'success' },
      { attempt_no: 2, state: 'completed', completed_at: new Date('2026-01-01T00:00:00Z') },
    ]) {
      await expectCode(insert('search_attempts', { ...attempt(row.id, 2), ...invalid }), '23514');
    }
  });
});
