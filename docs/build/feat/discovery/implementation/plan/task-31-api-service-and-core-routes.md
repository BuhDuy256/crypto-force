# Task 31: API Service and Core Routes

Read this file to connect Search preflight, reservations, controls, and reads to HTTP.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions` and `API decisions`)
- `docs/architecture/22-api-endpoints.md` (the Search headings `Preflight, Start, Retry và control` and `Pagination, lỗi và quyền truy cập`)
- `docs/architecture/23-security.md` (the heading `Search security (thiết kế Discovery Phase 4)`)
- `packages/shared/src/schemas/search-wire.schema.ts` (preflight, reservation, control, read, and error schemas)
- `apps/api/src/app.ts`, `apps/api/src/api/routes/index.ts`, `apps/api/src/api/middlewares/error-handler.middleware.ts`
- `apps/api/src/repositories/search-write.repository.ts`, `apps/api/src/repositories/search-read.repository.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/services/search.service.ts`, `apps/api/src/services/search-rate-limit.service.ts`, `apps/api/src/errors/search-error.ts`
- Create: `apps/api/src/api/controllers/search.controller.ts`, `apps/api/src/api/routes/search.route.ts`, `apps/api/src/api/middlewares/search-boundary.middleware.ts`
- Change: `apps/api/src/app.ts`, `apps/api/src/api/routes/index.ts`, `apps/api/src/index.ts` (Search composition and shutdown)
- Create: `apps/api/test/search/support/search-harness.ts`
- Change: `apps/api/src/repositories/search-write.repository.ts` (`findOperation`)
- Test: `apps/api/test/search/search-http-core.test.ts`

**Interfaces:**

Use shared wire types and service-owned ports. No service imports a provider.

```ts
export interface SearchEngineDescription {
  digest: string; nodeMajor: number;
  describeArtifact(): { abiVersion: 1; engineVersion: string; generatorVersions: { random: string; domain_guided: string } };
  openSearchStream(input: { configuration: unknown }): { generatorId: string; generatorVersion: string; domainSize: string; excludedCount: string; requiredWarmupBars: number };
}
export interface SearchService {
  preflight(userId: string, input: unknown): Promise<SearchPreflightResponse>;
  start(userId: string, operationKey: string, input: SearchStartRequest): Promise<SearchStartResponse>;
  retry(userId: string, sessionId: string, operationKey: string, input: SearchRetryRequest): Promise<SearchStartResponse>;
  control(userId: string, sessionId: string, action: 'pause' | 'resume' | 'stop', input: SearchControlRequest): Promise<{ session: SearchSession }>;
  active(userId: string): Promise<SearchActiveResponse>;
  history(userId: string, query: SearchPageQuery): Promise<SearchSessionHistoryPage>;
  detail(userId: string, sessionId: string, query: { sort: SearchLeaderboardSort; limit: number; candidateId: string | null }): Promise<SearchDetailResponse>;
  leaderboard(userId: string, sessionId: string, query: SearchPageQuery & { sort: SearchLeaderboardSort; atEventRevision: string }): Promise<SearchLeaderboardPage>;
  candidate(userId: string, sessionId: string, candidateId: string, atEventRevision: string): Promise<SearchCandidateResponse>;
}
export function createSearchService(options: { write: SearchWriteRepository; read: SearchReadRepository; engine: SearchEngineDescription; cursor: ReturnType<typeof createSearchCursorCodec>; publishChanged: (sessionId: string) => Promise<void>; createSeed?: () => number }): SearchService;
export type SearchRateBucket = 'preflight' | 'start' | 'mutation' | 'read';
export function createSearchRateLimitService(options: { repository: RateLimitRepository; now?: () => number }): { assertWithinLimit(bucket: SearchRateBucket, userId: string): Promise<void> };
export class SearchError extends Error { constructor(readonly status: number, readonly body: SearchErrorResponse); }
export function createSearchRouter(options: { auth: Auth; service: SearchService; rateLimit: ReturnType<typeof createSearchRateLimitService>; allowedOrigin: string }): Router;
```

**Rules:**

- Mount `/api/search` only when `searchService` is present. Add optional Search dependencies to `createApp` and `createApiRouter`. Production always supplies them. Tests for other features can omit them. Boot loads and registers the built artifact before mounting Search. The API never creates a queue.
- Route order: no-store header, session, owner, Origin/JSON guard, limiter, 64 KiB parser, validation, controller, Search error handler. Preflight also checks Origin. Malformed JSON returns 400 `INVALID_REQUEST`. oversized JSON returns 413 `REQUEST_TOO_LARGE`. Invalid IDs return the same 404 as foreign IDs. Never pass parser errors to the generic handler unchanged.
- Map errors to the HTTP table in `22-api-endpoints.md`. Use `searchErrorResponseSchema` for every Search error. Unavailable uses `This Search is not available.` Other messages are fixed and exclude raw errors. Origin missing, null, or different and Content-Type other than JSON return 400 `INVALID_REQUEST`. Accept JSON with a charset parameter. Rate errors include `Retry-After` and `retryAfterSeconds`.
- Rate groups use 10, 10, 60, 300 requests per 60,000 ms and keys `api:search:<group>:<userId>`. Start and Retry share `start`, including duplicate keys. Preserve the existing Strategy limiter.
- Normalize configuration by strict shared parsing, distinct sorted axes, and the Phase 3 enum order. Generate a seed only for a seedless preflight with `randomInt(0, 4294967296)`. Start requires a seed. Call only the artifact's `openSearchStream`. never call `next`, fetch candles, or create a session in preflight. 
- Digest the recursively key-sorted JSON of `{ configuration, evaluation, domainSize, excludedCount, requiredWarmupBars, versions }`. Keep normalized array order. Use SHA-256 hex. Versions use artifact metadata and `sha256:<digest>` for Score and each selected strategy kind.
- Before computing a fresh Start preflight, check the operation by owner/key digest and canonical request digest. Add `findOperation` to `SearchWriteRepository`: `(userId: string, operationKeyDigest: string, requestDigest: string) => Promise<SearchWriteResult | null>`. It applies the operation rules of `reserveStart`. This prevents a deploy from breaking replay of a committed operation. `reserveStart` still rechecks inside its transaction. Retry does this lookup before source validation. The lookup rejects expired resources in the same transaction. 
- Operation key digest is SHA-256 of the UUID. Request digest covers method, concrete path, and normalized body, including preflightDigest. Same request replay returns 200. new reservation returns 201. A preflight mismatch returns 409 with the fresh preflight and writes nothing. Publish a changed hint only after a changed commit. Bus failure does not fail a committed response.
- Before reads, call `expirePausedSessions(userId)`. Use the read repository for every response. Serialize pagination with the cursor codec. History key includes `[createdAt, id, watermark]`. leaderboard key includes `[offset]`. Bind owner, route, session, sort, limit, revision. Check decoded key shape. A bad cursor gives `INVALID_CURSOR`. a changed revision gives `SNAPSHOT_CHANGED` with currentSession. Detail constructs a first-page cursor from its atomic bundle.
- Add Search path templates to the HTTP log allowlist. Never log query, body, key, cookie, or digest input. 

**Test fixture:**

Use real Express, Auth, repositories, limiter, and artifact on the API test database. Capture native fetch before outbound stubs. Fake only the bus.

```ts
export interface SearchHttpHarness {
  pool: import('pg').Pool; origin: string;
  request(path: string, options?: { cookie?: string; method?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> }): Promise<Response>;
  account(): Promise<{ userId: string; cookie: string }>;
  start(cookie: string): Promise<SearchSession>;
  advanceRateClock(ms: number): void; preflightFault: boolean;
  close(): Promise<void>;
}
export function createSearchHttpHarness(): Promise<SearchHttpHarness>;
```

Requests use `/api/search`, configured Origin, and JSON headers with overrides. `start` performs preflight then Start with a new UUID and default configuration seed 7. Its evaluation is BTCUSDT, 1h, 2026-01-01 to 2026-01-02, capital 10000, fee 0.1, slippage 5. `close` leaves pool closure to the test.

The harness engine port calls the real artifact. With `preflightFault = true`, its openSearchStream throws `The preflight failed.` for fault injection only.

**Group 4 exceptions:** The owner approved scoped task corrections on 2026-12-05.
The executor may resolve task contradictions without another permission request.
Keep the product requirements and record each correction in its task report.
The scope includes zero-trade metrics in detail and audit, their shared schema tests, and read-repository mapping.
Leaderboard queries still exclude zero-trade candidates.
The scope also includes type and regression checks for affected consumers.
Formatting may expand Tasks 31 and 32 to 16,000 bytes.
This scoped exception retains complete examples under the new spacing rules.
Later task files keep the 15,000-byte bound.
Later groups keep their existing execution protocol.

**STOP when:** A contradiction remains after scoped corrections that preserve the product requirements.

**Forbidden:** Import Worker source. Run the generator in a controller. Trust a bus event as a read result.

- [x] **Step 1: Write the failing tests**

Add a Testware header and this test code:

```ts
import { randomUUID } from 'node:crypto';
import { createDefaultSearchConfiguration, searchPreflightResponseSchema, searchStartResponseSchema } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';
let h: SearchHttpHarness;
beforeAll(async () => { h = await createSearchHttpHarness(); });
afterAll(async () => { await h.close(); await h.pool.end(); });
const body = () => ({ configuration: createDefaultSearchConfiguration(7), evaluation: { pair: 'BTCUSDT', timeframe: '1h', from: '2026-01-01', to: '2026-01-02', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5 } });
it('authenticates before parsing invalid JSON', async () => {
  const r = await h.request('/sessions', { method: 'POST', rawBody: '{' });
  expect(r.status).toBe(401); expect(await r.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
});
it('preflights without a reservation, replays Start, and rejects key reuse', async () => {
  const a = await h.account(); const input = body();
  const p = searchPreflightResponseSchema.parse(await (await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: input })).json());
  expect(p.configuration.seed).toBe(7); expect(BigInt(p.domainSize)).toBeGreaterThan(0n);
  expect((await h.pool.query('SELECT 1 FROM search_sessions WHERE user_id=$1', [a.userId])).rowCount).toBe(0);
  const options = { cookie: a.cookie, method: 'POST', body: { ...input, preflightDigest: p.preflightDigest }, headers: { 'Idempotency-Key': randomUUID() } };
  const first = await h.request('/sessions', options); expect(first.status).toBe(201);
  const s = searchStartResponseSchema.parse(await first.json()); expect(s.session.activity).toBe('loading_input');
  h.preflightFault = true; const replay = await h.request('/sessions', options); h.preflightFault = false; expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ replayed: true, session: { id: s.session.id } });
  const reused = await h.request('/sessions', { ...options, body: { ...options.body, preflightDigest: 'different' } });
  expect(reused.status).toBe(409); expect(await reused.json()).toMatchObject({ error: { code: 'OPERATION_KEY_REUSED' } });
});
it('rejects a changed preflight without reserving', async () => {
  const a = await h.account(); const r = await h.request('/sessions', { cookie: a.cookie, method: 'POST', headers: { 'Idempotency-Key': randomUUID() }, body: { ...body(), preflightDigest: 'old' } });
  expect(r.status).toBe(409); expect(await r.json()).toMatchObject({ error: { code: 'PREFLIGHT_CHANGED', preflight: { configuration: { seed: 7 } } } });
  expect((await h.pool.query('SELECT 1 FROM search_operations WHERE user_id=$1', [a.userId])).rowCount).toBe(0);
});
it('rejects wrong Origin and Content-Type and limits bodies', async () => {
  const a = await h.account();
  for (const headers of [{ origin: 'https://foreign.test' }, { origin: 'null' }, { 'content-type': 'text/plain' }]) {
    const r = await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body(), headers });
    expect(r.status).toBe(400); expect(await r.json()).toMatchObject({ error: { code: 'INVALID_REQUEST' } });
  }
  const r = await h.request('/sessions', { cookie: a.cookie, method: 'POST', rawBody: JSON.stringify({ x: 'x'.repeat(65536) }) });
  expect(r.status).toBe(413); expect(await r.json()).toMatchObject({ error: { code: 'REQUEST_TOO_LARGE' } });
});
it('isolates owners and rejects stale control', async () => {
  const a = await h.account(); const b = await h.account(); const s = await h.start(a.cookie);
  const foreign = await h.request(`/sessions/${s.id}`, { cookie: b.cookie });
  const missing = await h.request(`/sessions/${randomUUID()}`, { cookie: b.cookie });
  expect(foreign.status).toBe(404); expect(await foreign.json()).toEqual(await missing.json());
  expect(foreign.headers.get('cache-control')).toBe('private, no-store');
  const r = await h.request(`/sessions/${s.id}/pause`, { cookie: a.cookie, method: 'POST', body: { expectedCommandRevision: '9' } });
  expect(r.status).toBe(409); expect(await r.json()).toMatchObject({ error: { code: 'STALE_COMMAND', currentSession: { id: s.id } } });
});
it('applies the preflight rate bucket per account', async () => {
  const a = await h.account();
  for (let i = 0; i < 10; i++) expect((await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() })).status).toBe(200);
  const r = await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() });
  expect(r.status).toBe(429); expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await r.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
  h.advanceRateClock(60001);
  expect((await h.request('/preflight', { cookie: a.cookie, method: 'POST', body: body() })).status).toBe(200);
});
```

- [x] **Step 2: Record the red result**

Run `pnpm db:up`, `pnpm --filter @crypto-force/engine build`, then `pnpm --filter @crypto-force/api test -- test/search/search-http-core.test.ts`.
Expected: the test fails on the absent harness or Search routes.

- [x] **Step 3: Implement the modules and composition**

Use the interfaces and rules.

- [x] **Step 4: Check and mutate**

Run the test command from Step 2, then `pnpm --filter @crypto-force/api typecheck`. Expected: exit code 0.
Run ESLint and Prettier on Files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: baseline plus exports for Pending tasks only. Record them.
Run `graphify update .`. Expected: exit code 0.
Delete the operation lookup, delete the owner predicate, and accept a foreign Origin, one change at a time.
For each change, run the test and record the failed assertion. Restore each change. Run the test again. Expected: exit code 0.


- [x] **Step 5: Write the report file and stop**

Use `reports/task-31-api-service-and-core-routes.md`.
