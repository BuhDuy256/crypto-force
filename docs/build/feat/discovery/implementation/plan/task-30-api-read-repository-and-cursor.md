# Task 30: API Read Repository and Cursor

Read this file to add owner-scoped reads, Top-K, and signed cursors.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the heading `Wave 2 decisions`)
- `docs/architecture/21-database.md` (the heading `Top-K, precision và truy cập candidate`)
- `docs/architecture/22-api-endpoints.md` (the headings `Kiểu dữ liệu và snapshot đọc` and `Pagination, lỗi và quyền truy cập`)
- `packages/shared/src/schemas/search-wire.schema.ts` (the schemas `searchSessionSchema`, `searchCandidateSummarySchema`, `searchCandidateDetailSchema`)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/repositories/search-read.repository.ts`, `apps/api/src/services/search-cursor.ts`
- Test: `apps/api/test/search/search-read-repository.test.ts`, `apps/api/test/search/search-cursor.test.ts`

**Interfaces:**

- Uses: `createSearchWriteRepository`, `SearchPreflightManifest` from Task 29. Wire types from `@crypto-force/shared`.
- Produces:

```ts
// apps/api/src/repositories/search-read.repository.ts
export const SEARCH_FEW_TRADES = 50;
export const SEARCH_FAILURE_MESSAGES: Record<string, string>;
export type SearchPageRead<T> = { kind: 'unavailable' } | { kind: 'changed'; session: SearchSession } | { kind: 'page'; items: T[]; eventRevision: string; asOf: string; hasMore: boolean };
export interface SearchReadRepository {
  active(userId: string): Promise<{ session: SearchSession | null; asOf: string }>;
  sessionById(userId: string, sessionId: string): Promise<SearchSession | null>;
  history(input: { userId: string; limit: number; after: { createdAt: string; id: string } | null; watermark: string | null }): Promise<{ items: SearchSession[]; asOf: string; hasMore: boolean }>;
  detail(input: { userId: string; sessionId: string; sort: SearchLeaderboardSort; limit: number; candidateId: string | null }): Promise<{ session: SearchSession; leaderboard: { items: SearchCandidateSummary[]; topK: number; hasMore: boolean }; candidate: SearchCandidateDetail | null; eventRevision: string; asOf: string } | null>;
  leaderboard(input: { userId: string; sessionId: string; sort: SearchLeaderboardSort; limit: number; offset: number; atEventRevision: string }): Promise<SearchPageRead<SearchCandidateSummary> & { topK?: number }>;
  candidate(input: { userId: string; sessionId: string; candidateId: string; atEventRevision: string }): Promise<{ kind: 'unavailable' } | { kind: 'changed'; session: SearchSession } | { kind: 'candidate'; candidate: SearchCandidateDetail; eventRevision: string; asOf: string }>;
}
export function createSearchReadRepository(db: Database): SearchReadRepository;
// apps/api/src/services/search-cursor.ts
export type SearchCursorRoute = 'history' | 'leaderboard' | 'notifications' | 'audit' | 'attempts';
export interface SearchCursorScope { route: SearchCursorRoute; userId: string; filter: Record<string, string | boolean | null>; revision: string | null; }
export function createSearchCursorCodec(secret: string): { encode(scope: SearchCursorScope, key: Array<string | number>): string; decode(cursor: string, scope: SearchCursorScope): Array<string | number> | null };
```

**Rules:**

- Every read filters `user_id` and the expiry in the same statement: `(expires_at IS NULL OR expires_at > statement_timestamp()) AND (status <> 'paused' OR paused_expires_at > statement_timestamp())`. A missing, foreign, or expired row gives `null` or `unavailable`. `asOf` is `statement_timestamp()` as ISO text.
- `detail`, `leaderboard`, and `candidate` run in one `REPEATABLE READ` transaction. `leaderboard` and `candidate` compare `event_revision` with `atEventRevision` first. a difference gives `changed`.
- Top-K: the SQL of `21-database.md`, with `LIMIT` = `topK` of `configuration_json`. The outer `ORDER BY` comes from this map and never from client text: `score` → `score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC`. `netReturnPercent` → `net_return_percent DESC, score DESC, max_drawdown_percent DESC, sequence ASC`. `winRatePercent` → `win_rate_percent DESC, score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC`. `maxDrawdownPercent` → `max_drawdown_percent DESC, score DESC, net_return_percent DESC, sequence ASC`. A page is `OFFSET offset LIMIT limit` of the sorted retained set.
- Mapping: counters, revisions, domain counts, and `activeMs` are decimal strings. `activeMs` = `active_ms` + the open segment to `statement_timestamp()`. `rounds` = `round_number`. `best` = the first retained candidate by the `score` order, or null. `fewTrades` = `totalTrades < SEARCH_FEW_TRADES`. `failure` = `{ code, message: SEARCH_FAILURE_MESSAGES[code] }`. `retryInputMode`: for a `failed`, unexpired session, `retained_snapshot` for a `ready` snapshot, `reload_input` for a `failed` snapshot, else null. `inTopK` is computed in the same transaction. Parse each output with the shared schema before return.
- `SEARCH_FAILURE_MESSAGES`: `INPUT_LOAD_FAILED` → `The market data for this Search could not load.`. `ARTIFACT_UNAVAILABLE` → `The engine version of this Search is not available.`. `REPLAY_MISMATCH` → `The Search could not continue with the same candidate order.`. `CANDIDATE_FAILURE_STREAK` → `Ten candidates failed in a row.`. `INFRASTRUCTURE_RETRY_EXHAUSTED` → `The Search could not recover after a system failure.`. `PAUSED_EXPIRED` → `The paused Search reached its 7-day limit.`
- `history` orders by `created_at DESC, id DESC`, keeps rows with `created_at <= watermark` (null watermark: `asOf`), and starts after the `after` key.
- Cursor: key = `hkdfSync('sha256', secret, Buffer.alloc(0), 'crypto-force/search-cursor/v1', 32)`. Text = base64url of `JSON.stringify({ v: 1, route, userId, filter, revision, key })`, `.`, base64url of its HMAC-SHA256. `decode` gives null for: length above 2048, a bad format, a signature mismatch (`timingSafeEqual`), `v` other than 1, or a scope different from the input. Compare `filter` as JSON with sorted keys.

**STOP when:** Task protocol only.

**Forbidden:** Put a client value into SQL as text. Store a Top-K table.

- [x] **Step 1: Write the failing tests**

Create the cursor test with a Testware header. Use `createSearchCursorCodec('s'.repeat(32))` and the scope `{ route: 'history', userId: 'u1', filter: { unreadOnly: true }, revision: null }`. Write five tests: (1) `decode(encode(scope, ['2026-01-01T00:00:00.000Z', 'a']), scope)` gives the key. (2) a scope with `filter: { unreadOnly: false }` gives null. (3) the cursor with its last character changed gives null. (4) a codec with another secret gives null. (5) `'a'.repeat(2049)` gives null.

Create the repository test with a Testware header and this code:

```ts
import { randomUUID } from 'node:crypto';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { createSearchReadRepository } from '../../src/repositories/search-read.repository';
import { createSearchWriteRepository } from '../../src/repositories/search-write.repository';
import { getTestDatabaseUrl } from '../test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const read = createSearchReadRepository(db); const write = createSearchWriteRepository(db);
const digest = 'e'.repeat(64);
beforeAll(async () => { await pool.query("INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, '1.1.0', 3, decode('616263', 'hex')) ON CONFLICT DO NOTHING", [digest]); });
afterAll(async () => { await pool.end(); });
const configuration = createDefaultSearchConfiguration(7);
async function started(existing?: string) {
  const userId = existing ?? randomUUID(); if (!existing) await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)', [userId, `${userId}@example.test`]);
  const r = await write.reserveStart({ userId, operationKeyDigest: randomUUID(), requestDigest: 'r', preflight: {
    configuration: { ...configuration, topK: 3 }, evaluation: { pair: 'BTCUSDT', timeframe: '1h', from: '2026-01-01', to: '2026-01-02', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5 },
    domainSize: '1000', excludedCount: '0', requiredWarmupBars: 30,
    versions: { generatorId: configuration.method, generatorVersion: '1.0.0', strategyVersions: { rsi: `sha256:${digest}` }, engineVersion: '1.1.0', scoreVersion: `sha256:${digest}`, buildDigest: digest },
    buildManifest: { abiVersion: 1, artifactDigest: digest, nodeMajor: 22, engineVersion: '1.1.0', generatorVersions: { random: '1.0.0', domain_guided: '1.0.0' } } } });
  if (!r.ok) throw new Error(r.failure.code);
  return { userId, sessionId: r.sessionId };
}
const definition = JSON.stringify({ kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null });
async function accepted(s: { userId: string; sessionId: string }, sequence: number, score: number, netReturn: number, maxDd = -1, trades = 60) {
  const client = await pool.connect(); await client.query('BEGIN');
  try {
  const id = (await client.query(`INSERT INTO search_candidates (user_id, session_id, sequence, identity, identity_digest, definition_json, name_snapshot, state, budget_reserved, score, net_return_percent, max_drawdown_percent, win_rate_percent, total_trades, accepted_attempt_no, accepted_at)
    VALUES ($1, $2, $3, $4, $4, $5::jsonb, $4, 'accepted_success', false, $6, $7, $8, 50, $9, 1, statement_timestamp()) RETURNING id`, [s.userId, s.sessionId, sequence, `c${sequence}`, definition, score, netReturn, maxDd, trades])).rows[0].id as string;
  await client.query("INSERT INTO search_attempts(candidate_id,attempt_no,coordinator_epoch,attempt_token,state,outcome,completed_at) VALUES($1,1,0,$2,'completed','success',statement_timestamp())", [id,randomUUID()]);
  await client.query('COMMIT'); return id;
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally {client.release();}
}
const page = (s: { userId: string; sessionId: string }, sort: 'score' | 'netReturnPercent', atEventRevision = '1') => read.leaderboard({ ...s, sort, limit: 25, offset: 0, atEventRevision });
const sequences = (r: Awaited<ReturnType<typeof page>>) => (r.kind === 'page' ? r.items.map((i) => i.sequence) : r.kind);

it('selects Top-K by score before the display sort and excludes zero trades', async () => {
  const s = await started();
  for (const [seq, score, ret] of [[1, 5, 1], [2, 4, 9], [3, 3, 2], [4, 2, 8], [5, 1, 3]] as const) await accepted(s, seq, score, ret);
  await accepted(s, 6, 10, 10, -1, 0);
  expect(sequences(await page(s, 'score'))).toEqual([1, 2, 3]);
  expect(sequences(await page(s, 'netReturnPercent'))).toEqual([2, 3, 1]);
});
it('breaks a score tie by drawdown, then return, then sequence', async () => {
  const s = await started();
  await accepted(s, 1, 2, 1, -5); await accepted(s, 2, 2, 1, -1); await accepted(s, 3, 2, 4, -5); await accepted(s, 4, 2, 4, -5);
  expect(sequences(await page(s, 'score'))).toEqual([2, 3, 4]);
});
it('answers changed for another revision, and unavailable for another owner', async () => {
  const s = await started(); await accepted(s, 1, 1, 1);
  expect((await page(s, 'score', '0')).kind).toBe('changed');
  expect((await page({ ...s, userId: randomUUID() }, 'score')).kind).toBe('unavailable');
});
it('returns a detail bundle with one revision, the few-trades flag, and inTopK', async () => {
  const s = await started();
  const ids = [await accepted(s, 1, 3, 1, -1, 10), await accepted(s, 2, 2, 1), await accepted(s, 3, 1, 1), await accepted(s, 4, 0.5, 1)];
  const bundle = await read.detail({ ...s, sort: 'score', limit: 25, candidateId: ids[3]! });
  expect(bundle?.leaderboard.items[0]).toMatchObject({ sequence: 1, fewTrades: true });
  expect(bundle?.session.best?.sequence).toBe(1);
  expect(bundle?.candidate).toMatchObject({ sequence: 4, inTopK: false, eventRevision: bundle?.eventRevision });
  expect(await read.detail({ ...(await started()), sort: 'score', limit: 25, candidateId: ids[0]! })).toBeNull();
});
it('hides an expired session from detail and active', async () => {
  const s = await started();
  await pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [s.sessionId]);
  await pool.query("UPDATE search_sessions SET expires_at = statement_timestamp() - interval '1 second', ended_at = statement_timestamp() - interval '2 seconds' WHERE id = $1", [s.sessionId]);
  expect(await read.detail({ ...s, sort: 'score', limit: 25, candidateId: null })).toBeNull();
  expect((await read.active(s.userId)).session).toBeNull();
});
const finish = (id: string) => pool.query("SELECT search_finish_session($1, 'stopped', '[]'::jsonb, NULL)", [id]);
it('pages history newest first and hides a session made after the first-page watermark', async () => {
  const a = await started(); await finish(a.sessionId); const b = await started(a.userId); await finish(b.sessionId);
  const first = await read.history({ userId: a.userId, limit: 1, after: null, watermark: null });
  expect(first.items.map((i) => i.id)).toEqual([b.sessionId]); expect(first.hasMore).toBe(true);
  await started(a.userId);
  const next = await read.history({ userId: a.userId, limit: 1, after: { createdAt: first.items[0]!.createdAt, id: b.sessionId }, watermark: first.asOf });
  expect(next.items.map((i) => i.id)).toEqual([a.sessionId]); expect(next.hasMore).toBe(false);
});
```

- [x] **Step 2: Run the tests and make sure that they fail**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/api test -- test/search/search-read-repository.test.ts test/search/search-cursor.test.ts`.
Expected: FAIL on the missing modules.

- [x] **Step 3: Implement the two modules**

Use the `Rules`.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/api typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the four files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 31 or Task 32 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the tests can fail**

Mutate one item at a time. Run the tests, record the failure, then restore. Mutations: (1) apply the display sort before `LIMIT topK`. (2) delete `total_trades > 0`. (3) skip the scope check in `decode`. Run the tests after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-30-api-read-repository-and-cursor.md`.
