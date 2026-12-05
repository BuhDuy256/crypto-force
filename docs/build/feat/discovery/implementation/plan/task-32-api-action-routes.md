# Task 32: API Action Routes

Read this file to add Search actions and exports.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `plan/phase-5-wave-2-design.md` (the heading `API decisions`)
- `docs/architecture/22-api-endpoints.md` (the Search heading `Leaderboard, candidate và hành động`)
- `docs/architecture/23-security.md` (the heading `Quyền đọc, ghi và tải xuống`)
- `packages/shared/src/schemas/search-wire.schema.ts` (actions)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/codebase-design/SKILL.md`

**Files:**

- Create: `apps/api/src/repositories/search-action.repository.ts`, `apps/api/src/services/search-action.service.ts`, `apps/api/src/services/search-candle-stream.service.ts`, `apps/api/src/services/search-connection-registry.ts`
- Change: `apps/api/src/repositories/strategy.repository.ts` (transaction-aware Library create)
- Change: `apps/api/src/api/controllers/search.controller.ts`, `apps/api/src/api/routes/search.route.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts` (action composition)
- Change: `packages/engine/src/search/candidate-labels.ts`, `packages/engine/src/index.ts`, `packages/shared/src/schemas/search-wire.schema.ts`
- Change: `apps/api/test/search/support/search-harness.ts`
- Test: `apps/api/test/search/search-actions.test.ts`, `packages/engine/test/candidate-labels.test.ts`

**Interfaces:**

```ts
// engine: export through the package index
export function searchCandidateRules(definition: ExecutableStrategyDefinition): string[];
// repository: existing Library input and record types remain unchanged
export type StrategyTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];
// Add an optional third parameter to createWithLimitLock:
// createWithLimitLock(userId, input, transaction?: StrategyTransaction): Promise<StrategyRecord>
export interface SearchRetestSource {
  candidate: SearchCandidateDetail; name: string; evaluation: SearchEvaluationContext; versions: SearchVersions; candleDigest: string; libraryCandidates: StrategyRecord[];
}
export interface SearchActionRepository {
  retest(userId: string, sessionId: string, candidateId: string): Promise<SearchRetestSource>;
  save(userId: string, sessionId: string, candidateId: string, name: string): Promise<StrategyRecord>;
  notifications(userId: string, input: { limit: number; unreadOnly: boolean; after: [string, string] | null; watermark: string | null }): Promise<{ items: SearchNotification[]; hasMore: boolean; asOf: string }>;
  markRead(userId: string, eventId: string): Promise<SearchNotification>;
  audit(userId: string, sessionId: string, input: { limit: number; afterSequence: number; atEventRevision: string }): Promise<SearchAuditResponse>;
  attempts(userId: string, sessionId: string, candidateId: string, input: { limit: number; afterAttempt: number; atEventRevision: string }): Promise<SearchAttemptPage>;
}
export function createSearchActionRepository(options: { db: Database; strategies: StrategyRepository; makeLibraryInput: (definition: ExecutableStrategyDefinition, name: string) => CreateStrategyRowInput; encodeCursor: (scope: SearchCursorScope, key: Array<string | number>) => string }): SearchActionRepository;
export function createSearchActionService(options: { repository: SearchActionRepository; cursor: ReturnType<typeof createSearchCursorCodec> }): {
  retest(userId: string, sessionId: string, candidateId: string): Promise<SearchRetestResponse>;
  notifications(userId: string, query: SearchPageQuery & {unreadOnly: boolean}): Promise<SearchNotificationPage>;
  markRead: SearchActionRepository['markRead'];
  audit(userId: string, sessionId: string, query: SearchPageQuery & {atEventRevision: string}): Promise<SearchAuditResponse>;
  attempts(userId: string, sessionId: string, candidateId: string, query: SearchPageQuery & {atEventRevision: string}): Promise<SearchAttemptPage>;
  save(userId: string, sessionId: string, candidateId: string, name: string): Promise<{ strategy: StrategyLibraryItem }>;
};
export interface SearchCandleStreamService {
  download(input: { userId: string; sessionId: string; authSessionId: string; signal: AbortSignal }): Promise<{ digest: string; filename: string; body: AsyncIterable<Uint8Array>; release(): void }>;
}
export function createSearchCandleStreamService(options: { repository: SearchCandleRepository; registry: SearchConnectionRegistry; now?: () => number }): SearchCandleStreamService;
```

`search-connection-registry.ts` exports `SearchConnectionRegistry` with `acquire(userId: string, kind: 'socket' | 'download', limit: number): Promise<(() => void) | null>` and `createSearchConnectionRegistry(): SearchConnectionRegistry`. Share one instance. Release is idempotent.

Inject cursor encoding and Library-input mapping. Repositories never import services. The service generates rules and matches. Candle SQL stays in the repository.

```ts
export interface SearchCandleRepository {
  open(userId: string, sessionId: string, authSessionId: string): Promise<{ snapshotId: string; digest: string; format: string; chunkCount: number; expiresAt: Date | null }>;
  chunk(snapshotId: string, index: number): Promise<Uint8Array | null>;
  canRead(userId: string, sessionId: string, authSessionId: string): Promise<boolean>;
}
export function createSearchCandleRepository(db: Database): SearchCandleRepository;
```

**Rules:**

- Run `graphify affected "searchRetestResponseSchema"`. Set libraryMatch.version to `strategyLibraryItemSchema.shape.version` (semver). Preserve other fields. No numeric coercion.
- All actions use owner and expiry predicates in the read or write transaction. Use `REPEATABLE READ` for Re-test, audit, and attempts. Save locks the user, session, and candidate in the Wave 2 order, then calls Library create inside the same transaction. Check source expiry at commit. Use the caller transaction. Preserve Library rules. No nested transaction.
- Actions require `accepted_success`, including zero trades and non-Top-K. Other states give 409 `CANDIDATE_NOT_READY`. Foreign/expired/missing sources give unavailable.
- Generate rules from the immutable definition for all five supported kinds. Use `searchCandidateName`. Include signals, directions, risk, and composite votes/weights.
- Library match uses snapshot name and canonical identity, same owner, undeleted current version. order IDs ascending. Identity comes from `canonicalSearchIdentity`. Return its semver version. Save uses source `Built in Discovery`, generated rules, the source definition, and current Library mapping for singles/composites.
- Notifications sort by created_at/event_id descending and inherit session expiry. Bind owner/filter/limit/watermark in cursors. markRead uses COALESCE(read_at, statement_timestamp()). href is `/discovery?session=<UUID>`.
- Audit returns the manifest and candidates in sequence order, including failures and discarded candidates. Embedded attempts are the first page with the audit limit. Attempts order by attempt number ascending. Both compare the event revision before returning data. Map failure codes to safe messages. Build all page cursors with the shared codec. Attempts: `GET /sessions/:sessionId/candidates/:candidateId/attempts`.
- Download checks cookie, owner, ready snapshot, expiry, and a 2-stream slot before headers. Not ready gives 409 `INPUT_NOT_READY`. Return `application/octet-stream`, `X-Candle-Digest`, and attachment `search-<sessionId>.bin`. Emit UTF-8 format ID, one NUL byte, then the stored chunks in index order. Preserve stored bytes. Use backpressure. Never concatenate the snapshot.
- Check expiry before each chunk and account/session validity each second, including blocked streams. Abort on lost access. Release on completion, failure, or disconnect. Inject clock/signal. No provider reload.
- Reuse the Search boundary and rate groups. Library name/quota errors keep their existing Library envelope and status on Save. Search source errors use the Search envelope. No definition is accepted in a Save body.

**Test fixture extension:**

Harness: `seedAccepted(sessionId, options?: {state?: 'accepted_success' | 'pending'; totalTrades?: number})` returns `{candidateId,definition,candleBytes,digest}`. One transaction inserts two closed candles, real bytes/digest, RSI(14,30,70) named `RSI 14`, and attempt 1. Pending omits metrics/acceptance. `fail(sessionId): Promise<void>` calls the locked terminal function.

**STOP when:** Library create cannot share the transaction with unchanged behavior.

**Forbidden:** Create manual Backtest runs in these actions. Add a Search FK to Library. Buffer all candle chunks in the server.

- [x] **Step 1: Write the failing tests**

Use a Testware header and this code in the API test:

```ts
import { createHash, randomUUID } from 'node:crypto';
import { searchRetestResponseSchema } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';
let h: SearchHttpHarness;
beforeAll(async () => { h = await createSearchHttpHarness(); });
afterAll(async () => { await h.close(); await h.pool.end(); });
it('saves and matches without a manual run', async () => {
  const a = await h.account(); const s = await h.start(a.cookie); const c = await h.seedAccepted(s.id);
  const path = `/sessions/${s.id}/candidates/${c.candidateId}`;
  const before = await h.pool.query('SELECT id FROM backtest_runs WHERE user_id=$1', [a.userId]);
  const first = searchRetestResponseSchema.parse(await (await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} })).json());
  expect(first).toMatchObject({ libraryMatch: null, definition: c.definition, warningCode: 'SEARCH_RANGE_OVERLAP' });
  expect(first.rules.length).toBeGreaterThan(1);
  const saved = await h.request(`${path}/save`, { cookie: a.cookie, method: 'POST', body: { name: first.strategyName } });
  expect(saved.status).toBe(201);
  const result = await saved.json();
  const next = searchRetestResponseSchema.parse(await (await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} })).json());
  expect(next.libraryMatch).toEqual({ strategyId: result.strategy.id, version: result.strategy.version });
  expect((await h.pool.query('SELECT id FROM backtest_runs WHERE user_id=$1', [a.userId])).rows).toEqual(before.rows);
  await h.fail(s.id); await h.pool.query("UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days',expires_at=statement_timestamp()-interval '1 day' WHERE id=$1", [s.id]);
  expect((await h.request(path+'/save', { cookie: a.cookie, method: 'POST', body: { name: 'Expired' } })).status).toBe(404);
});
it('rejects a pending candidate and a forged definition', async () => {
  const a = await h.account(); const s = await h.start(a.cookie); const c = await h.seedAccepted(s.id, { state: 'pending' });
  const path = `/sessions/${s.id}/candidates/${c.candidateId}`;
  const r = await h.request(`${path}/retest`, { cookie: a.cookie, method: 'POST', body: {} });
  expect(r.status).toBe(409); expect(await r.json()).toMatchObject({ error: { code: 'CANDIDATE_NOT_READY' } });
  expect((await h.request(`${path}/save`, { cookie: a.cookie, method: 'POST', body: { name: 'forged', definition: {} } })).status).toBe(400);
});
it('downloads bytes and isolates audit', async () => {
  const a = await h.account(); const b = await h.account(); const s = await h.start(a.cookie); const c = await h.seedAccepted(s.id);
  const detail = await (await h.request(`/sessions/${s.id}`, { cookie: a.cookie })).json(); const rev = detail.session.eventRevision;
  const audit = await h.request(`/sessions/${s.id}/audit?atEventRevision=${rev}&limit=1`, { cookie: a.cookie });
  expect(audit.status).toBe(200); expect(await audit.json()).toMatchObject({ candidates: { items: [{ id: c.candidateId, attempts: { items: [{ attemptNo: 1 }] } }] } });
  const download = await h.request(`/sessions/${s.id}/candles`, { cookie: a.cookie });
  const bytes = new Uint8Array(await download.arrayBuffer()); expect(bytes).toEqual(c.candleBytes);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(download.headers.get('x-candle-digest'));
  for (const suffix of ['/audit?atEventRevision=1', '/candles', `/candidates/${c.candidateId}/attempts?atEventRevision=1`]) {
    const r = await h.request(`/sessions/${s.id}${suffix}`, { cookie: b.cookie }); expect(r.status).toBe(404);
  }
});
it('marks read once and isolates events', async () => {
  const a = await h.account(); const b = await h.account(); const s = await h.start(a.cookie); await h.fail(s.id);
  const page = await (await h.request('/notifications?unreadOnly=true', { cookie: a.cookie })).json();
  expect(page.items).toHaveLength(1); const eventId = page.items[0].eventId;
  const read = () => h.request(`/notifications/${eventId}/read`, { cookie: a.cookie, method: 'POST', body: {} });
  const first = await (await read()).json(); expect(first.notification.readAt).not.toBeNull();
  expect(await (await read()).json()).toEqual(first);
  expect((await h.request(`/notifications/${eventId}/read`, { cookie: b.cookie, method: 'POST', body: {} })).status).toBe(404);
  expect((await h.request(`/notifications/${randomUUID()}/read`, { cookie: a.cookie, method: 'POST', body: {} })).status).toBe(404);
});
```

Engine test:

```ts
import { expect, it } from 'vitest';
import { searchCandidateRules } from '../src/search/candidate-labels';
it('describes RSI threshold signals and risk', () => {
  expect(searchCandidateRules({ kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: 2, takeProfitPercent: 5 })).toEqual(['BUY when RSI(14) is at or below 30.', 'SELL when RSI(14) is at or above 70.', 'SHORT entries: enabled.', 'Stop loss: 2%.', 'Take profit: 5%.']);
});
```



- [x] **Step 2: Record the red result**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/api test -- test/search/search-actions.test.ts`.
Run `pnpm --filter @crypto-force/engine test -- test/candidate-labels.test.ts`.
Expected: failure on absent actions and rules.

- [x] **Step 3: Implement and check**

Use the rules.
Run Step 2 and each affected workspace typecheck separately. Expected: exit code 0.
Run ESLint and Prettier on the changed files, then `pnpm check:exports` and `graphify update .`.
Expected: exit code 0 for lint, formatting, and graph. exports retains the accepted baseline only.
Run `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts` after the Library refactor. Expected: exit code 0.

- [x] **Step 4: Prove the assertions**

Delete Save's source expiry check. delete the notification owner predicate. change one downloaded byte. Run the affected tests for each mutation and record a failed assertion. Restore each mutation and run the two Step 2 commands again. Expected: exit code 0.

- [x] **Step 5: Write the report file and stop**

Use `reports/task-32-api-action-routes.md`.
