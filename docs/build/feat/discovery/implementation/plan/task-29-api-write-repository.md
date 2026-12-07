# Task 29: API Write Repository

Read this file to add API transactions for Start, Retry, control, and Paused expiry.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions` and `Terminal function`)
- `docs/architecture/20-state-machine.md` (the event table under `Vòng đời Search và recovery`)
- `docs/architecture/21-database.md` (the headings `Snapshot bất biến và Retry` and `Các đơn vị ghi nguyên tử`)
- `docs/architecture/22-api-endpoints.md` (the heading `Preflight, Start, Retry và control`)
- `apps/api/src/database/schema/search.ts`, `apps/api/src/database/schema/search-coordination.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/repositories/search-write.repository.ts`
- Test: `apps/api/test/search/search-write-repository.test.ts`

**Interfaces:**

- Uses: `Database`, `createDatabase` from `apps/api/src/database/client.ts`. `SearchConfiguration`, `SearchEvaluationContext`, `SearchVersions`, `createDefaultSearchConfiguration` from `@crypto-force/shared`. `getTestDatabaseUrl` from `apps/api/test/test-database.ts`.
- Produces:

```ts
export interface SearchPreflightManifest {
  configuration: SearchConfiguration; evaluation: SearchEvaluationContext;
  domainSize: string; excludedCount: string; requiredWarmupBars: number; versions: SearchVersions;
  buildManifest: { abiVersion: 1; artifactDigest: string; nodeMajor: number; engineVersion: string; generatorVersions: { random: string; domain_guided: string } };
}
export type SearchWriteFailure =
  | { code: 'SEARCH_UNAVAILABLE' } | { code: 'OPERATION_KEY_REUSED' } | { code: 'REPLAY_UNAVAILABLE' }
  | { code: 'ACTIVE_SESSION_EXISTS' | 'STALE_COMMAND'; currentSessionId: string }
  | { code: 'RETRY_INPUT_MODE_MISMATCH'; currentSessionId: string; retryInputMode: 'retained_snapshot' | 'reload_input' | null };
export type SearchWriteResult = { ok: true; sessionId: string; replayed: boolean; changed: boolean } | { ok: false; failure: SearchWriteFailure };
export interface SearchWriteRepository {
  reserveStart(input: { userId: string; operationKeyDigest: string; requestDigest: string; preflight: SearchPreflightManifest }): Promise<SearchWriteResult>;
  reserveRetry(input: { userId: string; sourceSessionId: string; operationKeyDigest: string; requestDigest: string; expectedCommandRevision: bigint; inputMode: 'retained_snapshot' | 'reload_input'; currentNodeMajor: number }): Promise<SearchWriteResult>;
  control(input: { userId: string; sessionId: string; action: 'pause' | 'resume' | 'stop'; expectedCommandRevision: bigint }): Promise<SearchWriteResult>;
  expirePausedSessions(userId: string): Promise<number>;
}
export function createSearchWriteRepository(db: Database): SearchWriteRepository;
```

**Rules:**

- Each method is one `db.transaction` with the Wave 2 lock order. It starts with `SELECT 1 FROM "user" WHERE id = $1 FOR KEY SHARE`. no row gives `SEARCH_UNAVAILABLE`. Before it reads the target session, it finishes each `paused` session of the user with `paused_expires_at <= statement_timestamp()` by `search_finish_session(id, 'failed', '[]', 'PAUSED_EXPIRED')`.
- Operation check for `reserveStart` and `reserveRetry`, before any other check: a row for `(userId, operationKeyDigest)` with the same `requestDigest` and `state = 'live'` gives `{ ok: true, sessionId, replayed: true, changed: false }`. Same digest with `state = 'expired'` gives `SEARCH_UNAVAILABLE`. A different digest gives `OPERATION_KEY_REUSED`.
- `reserveStart`: an active session (`running, pausing, paused`) gives `ACTIVE_SESSION_EXISTS`. Else insert: the snapshot (`input_state` `loading`, `input_started_at` now, `configuration_json`, `evaluation_json`, `generator_id` = `configuration.method`, the versions, `build_digest`, `build_manifest_json`, `domain_size`, `excluded_count`, `required_warmup_bars`). the session (`running`, `activity` `loading_input`, `input_mode` `initial`, `active_since` now). the operation (`start`, `live`, `resource_id` and `session_id` = session ID). the dispatch `coordinate:<sessionId>:1`. A unique violation of `search_sessions_active_user_uidx` gives `ACTIVE_SESSION_EXISTS` with the active session. A primary-key violation of `search_operations` runs the operation check again in a new transaction.
- `reserveRetry`: lock the source session `FOR UPDATE` by ID and user. No row, or `expires_at <= statement_timestamp()`, gives `SEARCH_UNAVAILABLE`. A status other than `failed`, or `command_revision` different from the input, gives `STALE_COMMAND`. The valid mode is `retained_snapshot` for a `ready` snapshot, `reload_input` for a `failed` snapshot, else null. A different input mode gives `RETRY_INPUT_MODE_MISMATCH` with the valid mode. No artifact row for `build_digest`, or `build_manifest_json.nodeMajor` different from `currentNodeMajor`, gives `REPLAY_UNAVAILABLE`. An active session gives `ACTIVE_SESSION_EXISTS`. Retained: the new session uses the same snapshot, `activity` null. Reload: insert a new `loading` snapshot with the configuration, evaluation, versions, manifest, and domain fields of the source. `activity` `loading_input`. Both: `retry_of_session_id`, `input_mode` = the mode, the operation (`retry`), and the dispatch `coordinate:<sessionId>:1`.
- `control`: lock the session `FOR UPDATE` by ID and user. No row or expired gives `SEARCH_UNAVAILABLE`. `stop` on a terminal session gives `{ ok: true, changed: false }` with no write. A revision different from the input gives `STALE_COMMAND`. `pause`: only `running`. set `pausing`. `resume`: only `paused`. set `running`, `active_since` now, `paused_at` and `paused_expires_at` NULL. Both add 1 to `command_revision` and `event_revision`, and insert the dispatch `coordinate:<sessionId>:<new command_revision>`. `stop`: `search_finish_session(id, 'stopped', '[]', NULL)` for `running, pausing, paused`. Other combinations give `STALE_COMMAND`.

**STOP when:** Task protocol only.

**Forbidden:** Read `userId` from anything except the method input. Write a terminal status without `search_finish_session`.

- [x] **Step 1: Write the failing test**

Create the test with a Testware header and this code:

```ts
import { randomUUID } from 'node:crypto';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { createSearchWriteRepository, type SearchPreflightManifest } from '../../src/repositories/search-write.repository';
import { getTestDatabaseUrl } from '../test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const repo = createSearchWriteRepository(db);
const digest = 'e'.repeat(64);
beforeAll(async () => {
  await pool.query("INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING", [digest]);
});
afterAll(async () => { await pool.end(); });
const configuration = createDefaultSearchConfiguration(7);
const preflight: SearchPreflightManifest = {
  configuration, evaluation: { pair: 'BTCUSDT', timeframe: '1h', from: '2026-01-01', to: '2026-01-02', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5 },
  domainSize: '1000', excludedCount: '0', requiredWarmupBars: 30,
  versions: { generatorId: configuration.method, generatorVersion: '1.0.0', strategyVersions: { rsi: `sha256:${digest}` }, engineVersion: '1.1.0', scoreVersion: `sha256:${digest}`, buildDigest: digest },
  buildManifest: { abiVersion: 1, artifactDigest: digest, nodeMajor: 22, engineVersion: '1.1.0', generatorVersions: { random: '1.0.0', domain_guided: '1.0.0' } },
};
async function user() { const id = randomUUID(); await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)', [id, `${id}@example.test`]); return id; }
const start = (userId: string, key = randomUUID(), requestDigest = 'r1') => repo.reserveStart({ userId, operationKeyDigest: key, requestDigest, preflight });
async function started(userId: string) { const r = await start(userId); if (!r.ok) throw new Error(r.failure.code); return r.sessionId; }
const session = async (id: string) => (await pool.query('SELECT * FROM search_sessions WHERE id = $1', [id])).rows[0];
async function failedSource(inputState: 'ready' | 'failed') {
  const userId = await user(); const id = await started(userId);
  await pool.query("SELECT search_finish_session($1, 'failed', '[]'::jsonb, 'INPUT_LOAD_FAILED')", [id]);
  if (inputState === 'ready') await pool.query("UPDATE search_snapshots SET input_state = 'ready', ready_at = statement_timestamp(), candle_digest = 'f', candle_format = 'cf-search-candles-v1', candle_count = 2, warmup_count = 1, first_open_time_ms = 1, last_open_time_ms = 2 WHERE id = (SELECT snapshot_id FROM search_sessions WHERE id = $1)", [id]);
  return { userId, id, revision: BigInt((await session(id)).command_revision) };
}
const retry = (s: { userId: string; id: string; revision: bigint }, inputMode: 'retained_snapshot' | 'reload_input', currentNodeMajor = 22) =>
  repo.reserveRetry({ userId: s.userId, sourceSessionId: s.id, operationKeyDigest: randomUUID(), requestDigest: 'r', expectedCommandRevision: s.revision, inputMode, currentNodeMajor });

it('reserves a loading session with a coordinate dispatch and replays the same key', async () => {
  const userId = await user(); const key = randomUUID(); const first = await start(userId, key);
  if (!first.ok) throw new Error(first.failure.code);
  expect(await session(first.sessionId)).toMatchObject({ status: 'running', activity: 'loading_input', input_mode: 'initial' });
  expect((await pool.query('SELECT 1 FROM search_dispatch WHERE dedup_key = $1', [`coordinate:${first.sessionId}:1`])).rowCount).toBe(1);
  expect(await start(userId, key)).toEqual({ ok: true, sessionId: first.sessionId, replayed: true, changed: false });
  expect(await start(userId, key, 'r2')).toEqual({ ok: false, failure: { code: 'OPERATION_KEY_REUSED' } });
});
it('allows one active session when two starts race', async () => {
  const userId = await user(); const results = await Promise.all([start(userId), start(userId)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, failure: { code: 'ACTIVE_SESSION_EXISTS' } });
});
it('applies pause, rejects a stale command, and stops one time', async () => {
  const userId = await user(); const id = await started(userId);
  const control = (action: 'pause' | 'resume' | 'stop', revision: bigint) => repo.control({ userId, sessionId: id, action, expectedCommandRevision: revision });
  expect(await control('pause', 9n)).toMatchObject({ ok: false, failure: { code: 'STALE_COMMAND', currentSessionId: id } });
  expect(await control('pause', 1n)).toMatchObject({ ok: true, changed: true });
  expect(await control('resume', 2n)).toMatchObject({ ok: false, failure: { code: 'STALE_COMMAND' } });
  expect(await control('stop', 2n)).toMatchObject({ ok: true, changed: true });
  const revision = (await session(id)).command_revision;
  expect(await control('stop', 1n)).toMatchObject({ ok: true, changed: false });
  expect((await session(id)).command_revision).toBe(revision);
});
it('fails an expired paused session before a resume', async () => {
  const userId = await user(); const id = await started(userId);
  await pool.query("UPDATE search_sessions SET status = 'paused', activity = NULL, active_since = NULL, paused_at = statement_timestamp() - interval '8 days', paused_expires_at = statement_timestamp() - interval '1 day' WHERE id = $1", [id]);
  expect(await repo.control({ userId, sessionId: id, action: 'resume', expectedCommandRevision: 1n })).toMatchObject({ ok: false, failure: { code: 'STALE_COMMAND' } });
  expect(await session(id)).toMatchObject({ status: 'failed', failure_code: 'PAUSED_EXPIRED' });
});
it('retries a ready input with the same snapshot and rejects the wrong mode', async () => {
  const s = await failedSource('ready');
  expect(await retry(s, 'reload_input')).toMatchObject({ ok: false, failure: { code: 'RETRY_INPUT_MODE_MISMATCH', retryInputMode: 'retained_snapshot' } });
  const r = await retry(s, 'retained_snapshot'); if (!r.ok) throw new Error(r.failure.code);
  const [source, next] = [await session(s.id), await session(r.sessionId)];
  expect(next).toMatchObject({ snapshot_id: source.snapshot_id, retry_of_session_id: s.id, input_mode: 'retained_snapshot', evaluated_count: '0' });
});
it('retries a failed input with a new loading snapshot', async () => {
  const s = await failedSource('failed'); const r = await retry(s, 'reload_input'); if (!r.ok) throw new Error(r.failure.code);
  const rows = (await pool.query('SELECT x.input_state, x.configuration_json FROM search_sessions s JOIN search_snapshots x ON x.id = s.snapshot_id WHERE s.id = ANY($1) ORDER BY s.created_at', [[s.id, r.sessionId]])).rows;
  expect(rows[1].input_state).toBe('loading'); expect(rows[1].configuration_json).toEqual(rows[0].configuration_json);
});
it('rejects a retry on another Node major or of an expired source', async () => {
  const s = await failedSource('ready');
  expect(await retry(s, 'retained_snapshot', 23)).toEqual({ ok: false, failure: { code: 'REPLAY_UNAVAILABLE' } });
  await pool.query("UPDATE search_sessions SET expires_at = statement_timestamp() - interval '1 second', ended_at = statement_timestamp() - interval '2 seconds' WHERE id = $1", [s.id]);
  expect(await retry(s, 'retained_snapshot')).toEqual({ ok: false, failure: { code: 'SEARCH_UNAVAILABLE' } });
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/api test -- test/search/search-write-repository.test.ts`.
Expected: FAIL on the missing module.

- [x] **Step 3: Implement the repository**

Use the `Rules`. Use `sql` of `drizzle-orm` for locks and the function call.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/api typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the two files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 30, 31, or 34 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) check the active session before the operation key. (2) delete the Paused expiry step. (3) skip the Node major check. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-29-api-write-repository.md`.
