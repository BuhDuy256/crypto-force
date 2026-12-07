# Task 16: Search Ledger Tables

Read this file to learn the steps of Task 16. The task adds the engine artifact, snapshot, chunk, session, candidate, and attempt tables with their constraints and migrations.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/architecture/21-database.md` (the headings `Quan hệ và kiểu dữ liệu`, `Constraints và index`, `Snapshot bất biến và Retry`)
- `apps/api/src/database/schema/backtest.ts`, `apps/api/src/database/schema/index.ts`, `apps/api/drizzle.config.ts`
- `apps/api/test/strategy-backtest/schema-constraints.test.ts` (the helpers `postgresError` and `createUser`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/database/schema/search.ts`
- Change: `apps/api/src/database/schema/index.ts` (add `export * from './search';`)
- Create: `apps/api/drizzle/0003_search_ledger.sql`, `apps/api/drizzle/0004_search_ledger_constraints.sql`, and the files that drizzle-kit adds in `apps/api/drizzle/meta/`
- Test: `apps/api/test/search/search-ledger-schema.test.ts`

**Interfaces:**

- Produces Drizzle exports: `searchEngineArtifacts`, `searchSnapshots`, `searchCandleChunks`, `searchSessions`, `searchCandidates`, `searchAttempts`.
- `search_engine_artifacts` columns: `digest text` (PK), `abi_version integer`, `engine_version text`, `byte_size integer`, `bytes bytea`, `created_at timestamptz`. All are NOT NULL.
- Columns, types, and nullability of the other five tables: the rows in `21-database.md` (Quan hệ và kiểu dữ liệu). Use camelCase properties. The `casing: 'snake_case'` option makes the SQL names.

**Decisions for this task:**

| Topic | Decision |
| --- | --- |
| Defaults | `id` uses `defaultRandom()`. `created_at` uses `defaultNow()`. `command_revision` and `event_revision` default to `1`. `coordinator_epoch`, every counter, and `active_ms` default to `0`. `domain_exhausted` defaults to `false`. `stop_reasons_json` defaults to `[]` |
| Session to snapshot FK | `(user_id, snapshot_id)` to `search_snapshots (user_id, id)` with `ON DELETE NO ACTION`, not deferrable. Reason: it gives the same protection as `RESTRICT`. The only difference is deferrability, and this FK is not deferrable |
| Artifact checks and FK | CHECK `digest ~ '^[0-9a-f]{64}$'`, `abi_version > 0`, `byte_size = octet_length(bytes)`. FK `search_snapshots.build_digest` to `search_engine_artifacts (digest)` with `ON DELETE NO ACTION`. Reason: replay needs each referenced artifact |
| Custom SQL in `0004` | (1) FK `(user_id, retry_of_session_id)` to `search_sessions (user_id, id)` `ON DELETE SET NULL (retry_of_session_id)`. (2) FK `(id, accepted_attempt_no)` to `search_attempts (candidate_id, attempt_no)` `DEFERRABLE INITIALLY DEFERRED`. Do not declare these two FKs in `search.ts` |
| Numeric checks | Each required metric of `accepted_success` is `NOT NULL` and `NOT IN ('NaN', 'Infinity', '-Infinity')`. `domain_size` and `excluded_count` are `>= 0` and equal to `trunc()` of themselves |

**Index names:**

| Name | Definition |
| --- | --- |
| `search_sessions_active_user_uidx` | UNIQUE `(user_id)` WHERE status IN (`running`, `pausing`, `paused`) |
| `search_sessions_user_created_idx` | `(user_id, created_at DESC, id DESC)` |
| `search_sessions_expires_idx` | `(expires_at, id)` WHERE `expires_at IS NOT NULL` |
| `search_sessions_paused_expires_idx` | `(paused_expires_at, id)` WHERE status = `paused` |
| `search_sessions_lease_idx` | `(lease_until, id)` WHERE status IN (`running`, `pausing`) |
| `search_sessions_snapshot_idx` | `(snapshot_id)` |
| `search_candidates_top_k_idx` | `(session_id, score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC)` WHERE state = `accepted_success` AND `total_trades > 0` |
| `search_candidates_unapplied_idx` | `(session_id, sequence)` WHERE state IN (`pending`, `completed`) |
| `search_attempts_retry_idx` | `(retry_at, candidate_id)` WHERE state = `completed` AND outcome = `transient_failure` |
| `search_attempts_deadline_idx` | `(deadline_at, candidate_id)` WHERE state = `running` |

Use the UNIQUE constraints and CHECK rules of `21-database.md` (Constraints và index) for the other five tables.

**STOP when:** drizzle-kit generates SQL that changes a table that is not a `search_` table.

**Forbidden:** Change a migration before `0003`.

- [x] **Step 1: Write the failing test**

Create `apps/api/test/search/search-ledger-schema.test.ts`. Add a Testware header with the behavior (constraints of the Search ledger tables) and the run command of Step 2. Name the environment: `pnpm db:up` and the test database that `apps/api/test/global-setup.ts` rebuilds from `apps/api/drizzle/`. Name the sources `21-database.md` and ADR-025. Copy `postgresError` from `schema-constraints.test.ts`. Then add this code:

```ts
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { getTestDatabaseUrl } from '../test-database';

const { pool } = createDatabase(getTestDatabaseUrl().testUrl);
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

type Row = Record<string, unknown>;
async function insert(table: string, values: Row, client: Pool | PoolClient = pool): Promise<Row> {
  const keys = Object.keys(values);
  const params = keys.map((key) => {
    const value = values[key];
    return value !== null && typeof value === 'object' && !(value instanceof Date)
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
  input_started_at: new Date(),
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
  ready_at: new Date(),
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
  active_since: new Date(),
});
const ended: Row = {
  status: 'completed',
  active_since: null,
  ended_at: new Date(),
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
  accepted_at: new Date(),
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
        accepted_at: new Date(),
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
        { ...attempt(row.id, 1), state: 'completed', completed_at: new Date(), outcome: 'success' },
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
      started_at: new Date(),
      deadline_at: new Date(Date.now() + 600_000),
    });
    expect(started.state).toBe('running');
  });
  it('deletes the ledger of an account with the account', async () => {
    const { userId, session } = await sessionFixture();
    await insert('search_candidates', candidate(userId, session.id, 1));
    await pool.query('DELETE FROM "user" WHERE id = $1', [userId]);
    const { rows } = await pool.query(
      'SELECT (SELECT count(*) FROM search_sessions WHERE user_id = $1)::int AS sessions, (SELECT count(*) FROM search_snapshots WHERE user_id = $1)::int AS snapshots, (SELECT count(*) FROM search_candidates WHERE user_id = $1)::int AS candidates',
      [userId],
    );
    expect(rows[0]).toEqual({ sessions: 0, snapshots: 0, candidates: 0 });
  });
  it('keeps a referenced engine artifact and checks its digest and size', async () => {
    await sessionFixture();
    await expectCode(pool.query('DELETE FROM search_engine_artifacts WHERE digest = $1', [artifactDigest]), '23503');
    await expectCode(
      pool.query("INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ('XYZ', 1, '1.1.0', 3, decode('616263', 'hex'))"),
      '23514',
    );
    await expectCode(
      pool.query("INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 4, decode('616263', 'hex'))", ['c'.repeat(64)]),
      '23514',
    );
    const userId = await createUser();
    await expectCode(insert('search_snapshots', { ...snapshotValues(userId), build_digest: 'd'.repeat(64) }), '23503');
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
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm db:up`, then `pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts`
Expected: FAIL. Exit code 1. The failures name the absent relation `search_snapshots` or `search_sessions`. Record the first failure line.

- [x] **Step 3: Write `search.ts` and generate the migrations**

Write the five tables with the `Decisions for this task` and the `Index names`. Then run:

- `pnpm --filter @crypto-force/api exec drizzle-kit generate --name search_ledger`. Expected: exit code 0 and the new file `apps/api/drizzle/0003_search_ledger.sql`.
- `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_ledger_constraints`. Expected: exit code 0 and the new empty file `apps/api/drizzle/0004_search_ledger_constraints.sql`. Write the two FKs of `Custom SQL in 0004` in it.

- [x] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/schema-constraints.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/api typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint apps/api/src/database/schema/search.ts apps/api/src/database/schema/index.ts apps/api/test/search/search-ledger-schema.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check apps/api/src/database/schema/search.ts apps/api/src/database/schema/index.ts apps/api/test/search/search-ledger-schema.test.ts`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints.

Run: `graphify update .`
Expected: exit code 0.

- [x] **Step 5: Show that the test can fail**

Delete the `search_sessions_active_user_uidx` index from `0003_search_ledger.sql`. Run the Step 4 test command. Expected: exit code 1 in `keeps one active session for each account`. Restore the file and run again. Expected: exit code 0. Record both results.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-16-search-ledger-tables.md`. State that CHECK constraints do not prove the multi-row invariants that the repository enforces under the session lock.
