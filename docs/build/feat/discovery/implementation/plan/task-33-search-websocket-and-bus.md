# Task 33: Search WebSocket and Bus

Read this file to learn the steps of Task 33, which adds owner-scoped WebSocket hints and the API PostgreSQL event bus.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/conventions/code.md`, `docs/conventions/project-structure.md` (API layers), `docs/conventions/testware.md`
- `docs/architecture/22-api-endpoints.md` (the headings `Search WebSocket và khôi phục đồng bộ` and `Freshness và hội tụ Search`)
- `docs/architecture/23-security.md` (the heading `WebSocket, thu hồi phiên và fallback`)
- `apps/api/src/api/ws/backtest.ws.ts` (upgrade, revocation, bus subscription, close)
- `apps/api/src/services/ws-session.service.ts`, `apps/api/src/services/search-connection-registry.ts`
- `apps/api/src/providers/backtest/pg-notify-bus.ts` (LISTEN connection lifecycle)
- `packages/shared/src/types/search-ports.ts`, `packages/shared/src/schemas/search-wire.schema.ts` (bus and WS schemas)
- `apps/api/test/search/support/search-harness.ts`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/src/providers/search/pg-notify-search-bus.ts`, `apps/api/src/api/ws/search.ws.ts`
- Change: `apps/api/src/index.ts` (attach, revocation fan-out, shutdown)
- Change: `packages/shared/src/schemas/env.schema.ts` (`apiEnvSchema`), `.env.example`
- Change: `apps/api/src/services/search.service.ts` (hint authorization), `apps/api/test/search/support/search-harness.ts`
- Test: `apps/api/test/search/search-ws.test.ts`, `apps/api/test/search/search-bus.test.ts`

**Interfaces:**

```ts
export interface SearchWsGateway { revokeSession(authSessionId: string): void; resync(): void; close(): Promise<void>; }
export function attachSearchWs(options: {
  server: Server; auth: Auth; wsSessionService: WsSessionService;
  searchService: Pick<SearchService, 'authorizeHint' | 'terminalHint'>; bus: SearchEventBus;
  registry: SearchConnectionRegistry; allowedOrigin: string; requireTls: boolean;
  maxConnectionsPerUser: number; logger: Logger; now: () => number;
}): SearchWsGateway;
export function createPgNotifySearchBus(options: { connectionString: string; logger: Logger; onRestored?: () => void }): SearchEventBus;
// Add to SearchService. Uses the owner/expiry read repository, never a cached bus payload.
// authorizeHint(userId: string, sessionId: string): Promise<SearchSession | null>
```

**Rules:**

- Add `WS_SEARCH_MAX_CONNECTIONS_PER_USER`, positive integer default 5, to the API env schema and `.env.example`. This comes from Search Security. Runtime has one API process and one shared in-memory registry. Multi-process deployment requires a shared registry adapter. do not claim the local registry protects multiple instances.
- Handle upgrades only at `/api/search/ws`. Do not consume or destroy another gateway's path. Check exact configured Origin, TLS in production, and cookie session before upgrading. Use the existing Auth batch-revalidation service and revocation hooks. Fan out revocation to Search without replacing Market Data or Backtest revocation.
- Acquire a Search socket slot atomically before upgrade. release exactly once on failed upgrade, close, or shutdown. Exceeding the limit sends `CONNECTION_LIMIT_EXCEEDED` and closes 4429. Invalid authentication rejects upgrade or closes 4401. Revocation closes 4401 and never stops the Search session.
- Max payload 4096 bytes. 20 data frames per 10,000 ms per socket. Accept protocol ping/pong only. An application data frame sends `UNSUPPORTED_MESSAGE`. a rate breach sends `RATE_LIMITED` and closes 4429. Use a monotonic frame-window clock. Do not accept subscriptions from a client.
- Use a 5,000 ms heartbeat, 1,000 ms in-memory session check, and 3,000 ms DB batch check, matching the existing gateway. These are technical reuse decisions. A bufferedAmount above 65,536 closes 4008. Clear every timer and listener on close.
- Parse each bus event. Match the connection owner, then call `authorizeHint` immediately before delivery. Missing or expired session sends nothing. A read failure closes the socket. it never falls back to trusting the event. A terminal hint additionally reads the durable notification for that session and event ID through the service. Add `terminalHint(userId: string, sessionId: string, eventId: string): Promise<SearchNotification | null>` to `SearchService`. it uses the action repository. This prevents a forged bus terminal ID from becoming a toast.
- Keep at most one pending hint per session, with greatest bigint eventRevision. Flush on the next macrotask. A terminal hint at the same revision supersedes a changed hint. A REST-authorized session revision can be newer than the hint: send the current revision. Never send metrics or definitions over WS.
- Bus uses `SEARCH_EVENTS_CHANNEL`, `searchBusEventSchema`, parameterized `pg_notify`, and a dedicated LISTEN connection. A notification parse failure logs a fixed safe code and is ignored. Connection loss rejects new publishes and retries subscription after 1,000 ms. After restoration, `onRestored` broadcasts `resync_required`. No event replay is promised. Keep one listener after reconnect. A failed post-commit publish does not roll back Search data.
- Production shares the API bus between service publishing and gateway subscription. Close the gateway before the bus and database pool. Retain the worker bus implementation. API source does not import it.

**Test fixture extension:**

Add `connect(cookie: string, headers?: Record<string, string>): Promise<import('ws').WebSocket>`, `publish(event: SearchBusEvent): Promise<void>`, and `revoke(cookie: string): Promise<void>` to `SearchHttpHarness`. Attach the real gateway to its server with a separate test registry. Use the test bus for gateway tests and real PostgreSQL for the bus test. `revoke` deletes the cookie session through Auth and invokes the real revocation callback. The next authenticated read must return 401. Do not fake `authorizeHint`.

**STOP when:** Existing upgrade listeners destroy unknown paths. Record the conflicting listener before changing it. do not weaken its Origin or session checks.

**Forbidden:** Use a bus user ID as authorization. Send a terminal event without its durable notification. Share Search quota with another gateway.

- [x] **Step 1: Write the failing tests**

Use a Testware header and this code:

```ts
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { searchWsServerEventSchema, type SearchBusEvent } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';
let h: SearchHttpHarness;
beforeAll(async () => { h = await createSearchHttpHarness(); });
afterAll(async () => { await h.close(); await h.pool.end(); });
it('delivers an authorized hint and closes a revoked socket', async () => {
  const a = await h.account(); const s = await h.start(a.cookie); const ws = await h.connect(a.cookie);
  const frame = once(ws, 'message');
  await h.publish({ kind: 'changed', userId: a.userId, sessionId: s.id, eventRevision: s.eventRevision, commandRevision: s.commandRevision, eventId: null });
  const [bytes] = await frame;
  expect(searchWsServerEventSchema.parse(JSON.parse(String(bytes)))).toMatchObject({ type: 'search_changed', sessionId: s.id });
  const closed = once(ws, 'close'); await h.revoke(a.cookie);
  expect((await closed)[0]).toBe(4401);
  expect((await h.pool.query('SELECT status FROM search_sessions WHERE id=$1', [s.id])).rows[0].status).toBe('running');
});
it('does not deliver a foreign or forged hint before an authorized barrier', async () => {
  const a = await h.account(); const b = await h.account(); const x = await h.start(a.cookie); const y = await h.start(b.cookie);
  const ws = await h.connect(a.cookie); const seen: unknown[] = [];
  ws.on('message', (bytes) => { seen.push(JSON.parse(String(bytes))); });
  const event = (sessionId: string): SearchBusEvent => ({ kind: 'changed', userId: a.userId, sessionId, eventRevision: '1', commandRevision: '1', eventId: null });
  await h.publish(event(y.id));
  await h.publish({ ...event(x.id), kind: 'terminal', eventId: randomUUID() });
  const barrier = once(ws, 'message'); await h.publish(event(x.id)); await barrier;
  expect(seen).toEqual([expect.objectContaining({ type: 'search_changed', sessionId: x.id })]);
  ws.close();
});
it('keeps socket quota separate and releases a slot once', async () => {
  const a = await h.account(); const sockets = [];
  for (let i = 0; i < 5; i++) sockets.push(await h.connect(a.cookie));
  const sixth = await h.connect(a.cookie); const closed = once(sixth, 'close');
  expect((await closed)[0]).toBe(4429);
  const first = sockets.shift()!; const released = once(first, 'close'); first.close(); await released;
  const replacement = await h.connect(a.cookie); expect(replacement.readyState).toBe(1);
  replacement.close(); for (const ws of sockets) ws.close();
});
```

Create `search-bus.test.ts` with a Testware header and this code:

```ts
import { pino } from 'pino';
import { expect, it } from 'vitest';
import { createPgNotifySearchBus } from '../../src/providers/search/pg-notify-search-bus';
import { getTestDatabaseUrl } from '../test-database';
import type { SearchBusEvent } from '@crypto-force/shared';
it('delivers one strict event through PostgreSQL', async () => {
  const options = { connectionString: getTestDatabaseUrl().testUrl, logger: pino({ level: 'silent' }) };
  const sender = createPgNotifySearchBus(options); const receiver = createPgNotifySearchBus(options);
  let resolve!: (event: SearchBusEvent) => void;
  const received = new Promise<SearchBusEvent>(r => { resolve = r; }); const seen: SearchBusEvent[] = [];
  const off = await receiver.subscribe(event => { seen.push(event); resolve(event); });
  const event: SearchBusEvent = {kind:'changed',userId:'u1',sessionId:'00000000-0000-4000-8000-000000000001',eventRevision:'2',commandRevision:'1',eventId:null};
  try { await sender.publish(event); expect(await received).toEqual(event); expect(seen).toEqual([event]); }
  finally { await off(); await receiver.close(); await sender.close(); }
});
```

- [x] **Step 2: Record the red result**

Run `pnpm --filter @crypto-force/api test -- test/search/search-ws.test.ts`, then `pnpm --filter @crypto-force/api test -- test/search/search-bus.test.ts`.
Expected: failure on missing gateway and bus.

- [x] **Step 3: Implement and check**

Use the rules. Add public-interface tests for Origin rejection, unsupported messages, slow consumers, and slot cleanup on upgrade failure.
Run the two Step 2 tests separately, API and shared typecheck, and ESLint/Prettier on changed files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline only.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 4: Prove the authorization boundary**

Skip the REST owner check, skip the durable terminal check, and omit release on close, one change at a time. Run the gateway test for each mutation. Record the failed assertion, restore, and rerun. Expected: exit code 0 after restoration.

- [x] **Step 5: Write the report file and stop**

Use `reports/task-33-search-websocket-and-bus.md`.
