// Tests PostgreSQL row constraints and deletion behavior of Search coordination tables.
// Sources: docs/architecture/21-database.md and ADR-024 in docs/architecture/30-decisions.md.
// Run pnpm db:up, then:
// pnpm --filter @crypto-force/api test -- test/search/search-coordination-schema.test.ts
// The API global setup rebuilds <POSTGRES_DB>_test from apps/api/drizzle/.
// Tests use PostgreSQL directly. Each fixture creates its own account.
// Mutation evidence: removing checks, uniqueness and indexes failed all eight tests.
// A wrong account limit and a missing worker foreign key also caused assertion failures.
// Removing the capacity seed failed the singleton assertion. Restoring migrations passed.
// Results: docs/build/feat/discovery/implementation/reports/task-17-search-coordination-tables.md.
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
const incarnation = randomUUID();

beforeAll(async () => {
  await pool.query(
    "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING",
    [artifactDigest],
  );
  await pool.query(
    "INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')",
    [incarnation],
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

    return value !== null && typeof value === 'object' && !(value instanceof Date)
      ? JSON.stringify(value)
      : value;
  });
  const result = await client.query(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING *`,
    params,
  );

  return result.rows[0] as Row;
}

async function expectCode(action: Promise<unknown>, code: string) {
  const error = await action.then(
    () => undefined,
    (caught: unknown) => caught,
  );

  expect(postgresError(error)?.code).toBe(code);
}

async function fixture() {
  const userId = `search-coordination-${randomUUID()}`;

  await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    'Search Coordination',
    `${userId}@example.com`,
  ]);
  userIds.push(userId);
  const snapshot = await insert('search_snapshots', {
    user_id: userId,
    input_state: 'loading',
    input_started_at: new Date('2026-12-04T00:00:00Z'),
    configuration_json: {},
    evaluation_json: {},
    generator_id: 'random',
    generator_version: '1.0.0',
    engine_version: '1.1.0',
    score_version: 'sha256:a',
    strategy_versions_json: {},
    build_digest: artifactDigest,
    build_manifest_json: {},
    domain_size: '10',
    excluded_count: '0',
    required_warmup_bars: 14,
  });
  const session = await insert('search_sessions', {
    user_id: userId,
    snapshot_id: snapshot.id,
    input_mode: 'initial',
    status: 'running',
    active_since: new Date('2026-12-04T00:00:00Z'),
  });
  const candidate = await insert('search_candidates', {
    user_id: userId,
    session_id: session.id,
    sequence: 1,
    round_number: 1,
    identity: '{}',
    identity_digest: 'd1',
    definition_json: {},
    name_snapshot: 'RSI 14',
    state: 'pending',
    current_attempt_no: 1,
    budget_reserved: true,
  });
  const attempt = await insert('search_attempts', {
    candidate_id: candidate.id,
    attempt_no: 1,
    coordinator_epoch: 0,
    attempt_token: randomUUID(),
    state: 'pending',
  });

  return { userId, session, candidate, attempt };
}

const permit = (overrides: Row = {}): Row => ({
  attempt_token: randomUUID(),
  process_incarnation: incarnation,
  host_id: 'host-a',
  state: 'held',
  ...overrides,
});

describe('Search coordination schema', () => {
  it('keeps one dispatch intent for each logical delivery and binds evaluate intents to an attempt', async () => {
    const { session, candidate, attempt } = await fixture();

    await insert('search_dispatch', {
      session_id: session.id,
      kind: 'coordinate',
      dedup_key: `coordinate:${String(session.id)}:0`,
      state: 'pending',
    });
    await expectCode(
      insert('search_dispatch', {
        session_id: session.id,
        kind: 'coordinate',
        dedup_key: `coordinate:${String(session.id)}:0`,
        state: 'pending',
      }),
      '23505',
    );
    await expectCode(
      insert('search_dispatch', {
        session_id: session.id,
        kind: 'evaluate',
        dedup_key: 'evaluate:missing',
        state: 'pending',
      }),
      '23514',
    );
    await expectCode(
      insert('search_dispatch', {
        session_id: session.id,
        candidate_id: candidate.id,
        attempt_no: attempt.attempt_no,
        kind: 'notify',
        dedup_key: 'notify:bound',
        state: 'pending',
      }),
      '23514',
    );
    const evaluate = await insert('search_dispatch', {
      session_id: session.id,
      candidate_id: candidate.id,
      attempt_no: attempt.attempt_no,
      kind: 'evaluate',
      dedup_key: 'evaluate:1:1',
      state: 'pending',
    });

    expect(evaluate.send_count).toBe('0');
  });
  it('stores one terminal notification for each session and rejects a status that is not terminal', async () => {
    const { userId, session } = await fixture();
    const values = {
      session_id: session.id,
      user_id: userId,
      event_id: randomUUID(),
      terminal_status: 'stopped',
      event_revision: 5,
    };

    await insert('search_notifications', values);
    await expectCode(
      insert('search_notifications', { ...values, event_id: randomUUID() }),
      '23505',
    );
    await pool.query('DELETE FROM search_notifications WHERE session_id = $1', [session.id]);
    await expectCode(
      insert('search_notifications', { ...values, terminal_status: 'running' }),
      '23514',
    );
  });
  it('keeps an expired operation and its resource ID after the session goes', async () => {
    const { userId, session } = await fixture();
    const values = {
      user_id: userId,
      operation_key_digest: 'k1',
      request_digest: 'r1',
      operation_kind: 'start',
      resource_id: session.id,
      session_id: session.id,
      state: 'live',
    };

    await insert('search_operations', values);
    await expectCode(insert('search_operations', values), '23505');
    await expectCode(
      insert('search_operations', { ...values, operation_key_digest: 'k2', session_id: null }),
      '23514',
    );
    await pool.query(
      "UPDATE search_operations SET state = 'expired' WHERE operation_key_digest = 'k1'",
    );
    await pool.query('DELETE FROM search_sessions WHERE id = $1', [session.id]);
    const { rows } = await pool.query(
      'SELECT session_id, resource_id, state FROM search_operations WHERE user_id = $1',
      [userId],
    );

    expect(rows).toEqual([{ session_id: null, resource_id: session.id, state: 'expired' }]);
  });
  it('seeds one capacity row with eight permits', async () => {
    const { rows } = await pool.query('SELECT id, limit_count FROM search_capacity');

    expect(rows).toEqual([{ id: true, limit_count: 8 }]);
    await expectCode(insert('search_capacity', { id: false, limit_count: 8 }), '23514');
    await expectCode(insert('search_capacity', { id: true, limit_count: 8 }), '23505');
  });
  it('gives each account two permits by default and deletes its schedule with the account', async () => {
    const { userId } = await fixture();

    expect((await insert('search_account_schedule', { user_id: userId })).limit_count).toBe(2);
    await pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
    const { rows } = await pool.query(
      'SELECT count(*)::int AS count FROM search_account_schedule WHERE user_id = $1',
      [userId],
    );

    expect(rows[0]).toEqual({ count: 0 });
  });
  it('binds each permit to a registered worker process and rejects a heartbeat before the start', async () => {
    await expectCode(
      insert('search_permits', permit({ process_incarnation: randomUUID() })),
      '23503',
    );
    await expectCode(
      insert('search_worker_processes', {
        process_incarnation: randomUUID(),
        host_id: 'host-b',
        started_at: new Date(Date.UTC(2026, 11, 4)),
        heartbeat_at: new Date(Date.UTC(2026, 11, 3)),
      }),
      '23514',
    );
  });
  it('releases a permit only with a time and a proof, and quarantines a held permit when its account goes', async () => {
    const { userId, session, candidate, attempt } = await fixture();

    await expectCode(insert('search_permits', permit({ state: 'released' })), '23514');
    await expectCode(
      insert('search_permits', permit({ released_at: new Date('2026-12-04T00:00:00Z') })),
      '23514',
    );
    const held = await insert(
      'search_permits',
      permit({
        owner_account_digest: 'acct',
        session_id: session.id,
        candidate_id: candidate.id,
        attempt_no: attempt.attempt_no,
      }),
    );

    await expectCode(
      insert('search_permits', permit({ attempt_token: held.attempt_token })),
      '23505',
    );
    await pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
    const { rows } = await pool.query(
      'SELECT session_id, candidate_id, owner_account_digest, state, quarantined_at IS NOT NULL AS quarantined FROM search_permits WHERE id = $1',
      [held.id],
    );

    expect(rows).toEqual([
      {
        session_id: null,
        candidate_id: null,
        owner_account_digest: null,
        state: 'quarantined',
        quarantined: true,
      },
    ]);
    await pool.query('DELETE FROM search_permits WHERE id = $1', [held.id]);
  });
  it('creates the named indexes', async () => {
    const { rows } = await pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE tablename IN ('search_dispatch', 'search_permits', 'search_notifications', 'search_worker_processes')",
    );

    expect(rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'search_dispatch_available_idx',
        'search_dispatch_claim_idx',
        'search_permits_account_idx',
        'search_notifications_user_created_idx',
        'search_notifications_delivery_idx',
        'search_worker_processes_heartbeat_idx',
      ]),
    );
  });
});
