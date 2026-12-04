# Task 17: Search Coordination Tables

Read this file to learn the steps of Task 17. The task adds the worker process, dispatch, notification, operation, capacity, account schedule, and permit tables with their constraints and migrations.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/architecture/21-database.md` (the headings `Quan hệ và kiểu dữ liệu`, `Constraints và index`, `Các đơn vị ghi nguyên tử`)
- `apps/api/src/database/schema/search.ts`, `apps/api/src/database/schema/index.ts`
- `apps/api/test/search/search-ledger-schema.test.ts` (the helpers `insert`, `expectCode`, `createUser`, `postgresError`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/database/schema/search-coordination.ts`
- Change: `apps/api/src/database/schema/index.ts` (add `export * from './search-coordination';`)
- Create: `apps/api/drizzle/0005_search_coordination.sql`, `apps/api/drizzle/0006_search_capacity_seed.sql`, and the files that drizzle-kit adds in `apps/api/drizzle/meta/`
- Test: `apps/api/test/search/search-coordination-schema.test.ts`

**Interfaces:**

- Uses: `searchSessions`, `searchCandidates`, `searchAttempts` from `apps/api/src/database/schema/search.ts`.
- Produces Drizzle exports: `searchWorkerProcesses`, `searchDispatch`, `searchNotifications`, `searchOperations`, `searchCapacity`, `searchAccountSchedule`, `searchPermits`.
- `search_worker_processes` columns: `process_incarnation text` (PK), `host_id text`, `started_at timestamptz`, `heartbeat_at timestamptz`, `stopped_at timestamptz` (nullable). The other columns are NOT NULL.
- Columns, types, and nullability of the other six tables: the rows in `21-database.md` (Quan hệ và kiểu dữ liệu).

**Decisions for this task:**

| Topic | Decision |
| --- | --- |
| Defaults | `id` of dispatch and permit uses `defaultRandom()`. `created_at`, `available_at`, `next_delivery_at`, `acquired_at`, and `updated_at` use `defaultNow()`. `send_count` and `delivery_count` default to `0`. `search_account_schedule.limit_count` defaults to `2` |
| Operation to session FK | `session_id` to `search_sessions (id)` `ON DELETE SET NULL`. CHECK: `state = 'live'` requires `session_id IS NOT NULL` |
| Permit FKs | `session_id` to `search_sessions (id)` and `candidate_id` to `search_candidates (id)`, both `ON DELETE SET NULL`. `process_incarnation` to `search_worker_processes (process_incarnation)` with `ON DELETE NO ACTION`. No FK to `user` |
| Worker process | `started_at` and `heartbeat_at` use `defaultNow()`. CHECK `heartbeat_at >= started_at`. CHECK `stopped_at IS NULL OR stopped_at >= started_at` |
| Custom SQL in `0006` | `INSERT INTO search_capacity (id, limit_count) VALUES (true, 8);` |

**Index names:**

| Name | Definition |
| --- | --- |
| `search_dispatch_available_idx` | `(available_at, id)` WHERE state = `pending` |
| `search_dispatch_claim_idx` | `(claim_until, id)` WHERE state = `claimed` |
| `search_permits_account_idx` | `(owner_account_digest, state)` WHERE state IN (`held`, `quarantined`) |
| `search_notifications_user_created_idx` | `(user_id, created_at DESC)` |
| `search_notifications_delivery_idx` | `(next_delivery_at)` WHERE `delivered_at IS NULL` |
| `search_worker_processes_heartbeat_idx` | `(heartbeat_at)` WHERE `stopped_at IS NULL` |

Use the UNIQUE constraints and CHECK rules of `21-database.md` (Constraints và index) for the other six tables.

**STOP when:** drizzle-kit generates SQL that changes a table outside these seven tables.

**Forbidden:** Change a migration before `0005`.

- [x] **Step 1: Write the failing test**

Create `apps/api/test/search/search-coordination-schema.test.ts`. Add a Testware header with the behavior, environment, run command of Step 2, and the sources `21-database.md` and ADR-024. Copy `postgresError` from `apps/api/test/strategy-backtest/schema-constraints.test.ts`. Then add this code:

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
const incarnation = randomUUID();
beforeAll(async () => {
  await pool.query(
    "INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING",
    [artifactDigest],
  );
  await pool.query("INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, 'host-a')", [incarnation]);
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
    domain_size: '10',
    excluded_count: '0',
    required_warmup_bars: 14,
  });
  const session = await insert('search_sessions', {
    user_id: userId,
    snapshot_id: snapshot.id,
    input_mode: 'initial',
    status: 'running',
    active_since: new Date(),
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
    await expectCode(insert('search_permits', permit({ process_incarnation: randomUUID() })), '23503');
    await expectCode(
      insert('search_worker_processes', { process_incarnation: randomUUID(), host_id: 'host-b', started_at: new Date(Date.UTC(2026, 11, 4)), heartbeat_at: new Date(Date.UTC(2026, 11, 3)) }),
      '23514',
    );
  });
  it('releases a permit only with a time and a proof, and keeps it when its session or account goes', async () => {
    const { userId, session, candidate, attempt } = await fixture();
    await expectCode(insert('search_permits', permit({ state: 'released' })), '23514');
    await expectCode(insert('search_permits', permit({ released_at: new Date() })), '23514');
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
      'SELECT session_id, candidate_id, state FROM search_permits WHERE id = $1',
      [held.id],
    );
    expect(rows).toEqual([{ session_id: null, candidate_id: null, state: 'held' }]);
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
```

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm db:up`, then `pnpm --filter @crypto-force/api test -- test/search/search-coordination-schema.test.ts`
Expected: FAIL. Exit code 1. The failures name an absent relation such as `search_dispatch`. Record the first failure line.

- [x] **Step 3: Write `search-coordination.ts` and generate the migrations**

Write the six tables with the `Decisions for this task` and the `Index names`. Then run:

- `pnpm --filter @crypto-force/api exec drizzle-kit generate --name search_coordination`. Expected: exit code 0 and the new file `apps/api/drizzle/0005_search_coordination.sql`.
- `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_capacity_seed`. Expected: exit code 0 and the new empty file `apps/api/drizzle/0006_search_capacity_seed.sql`. Write the `Custom SQL in 0006` in it.

- [x] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/api test -- test/search/search-coordination-schema.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/api test -- test/search/search-ledger-schema.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/api typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint apps/api/src/database/schema/search-coordination.ts apps/api/src/database/schema/index.ts apps/api/test/search/search-coordination-schema.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check apps/api/src/database/schema/search-coordination.ts apps/api/src/database/schema/index.ts apps/api/test/search/search-coordination-schema.test.ts`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints.

Run: `graphify update .`
Expected: exit code 0.

- [x] **Step 5: Show that the test can fail**

Remove the `INSERT` from `0006_search_capacity_seed.sql`. Run the Step 4 test command. Expected: exit code 1 in `seeds one capacity row with eight permits`. Restore the file and run again. Expected: exit code 0. Record both results.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-17-search-coordination-tables.md`. State that the tables do not prove permit fairness or crash-safe release. Later tasks test these behaviors.
