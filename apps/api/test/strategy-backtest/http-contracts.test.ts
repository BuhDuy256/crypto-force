// HTTP contract of the Strategy, Composite, and Backtest routes: session-first access, Library
// versioning and optimistic locking, ownership isolation, the delete/restore Undo window, the
// URL-import SSRF boundary, the single active run guard, the backtest rate limit, input
// validation, and the safe request log path.
//
// How these tests run: `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts`.
// The server is the real Express app from `src/app.ts` on a loopback port, with the real Better
// Auth, the real Drizzle repositories, and the `POSTGRES_DB>_test` database that
// `apps/api/test/global-setup.ts` rebuilds from `apps/api/drizzle/`. The job queue and the
// progress bus are fakes because no Worker runs in this test; the page fetcher is the real
// SSRF-safe fetcher with a fake DNS lookup and a fake HTTP response, so no request leaves the
// machine. The Library repository and the rate limiter take an injected clock, so the Undo window
// and the one-minute rate-limit window do not depend on wall-clock time.
//
// Faults in the doubles, each of which made the named test fail before the double was accepted:
// a job queue that rejects `enqueue` (`starts one run and answers the concurrent create ...` and
// the two later create tests); a Library clock that is not advanced (`deletes with an Undo
// deadline ...`); a DNS lookup that answers `127.0.0.1` for every host (`rejects a loopback URL and
// a redirect ...`); a progress bus that rejects `subscribe` (`answers a cancel that the Worker
// never confirms ...`). The product mutants for each test are in the report
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-30-strategy-and-backtest-http-routes.md`.
//
// Expected values come from the endpoint tables in `docs/architecture/22-api-endpoints.md`,
// SE-49, SE-53, SL-19, SL-25, SL-28, SE-84 in `docs/UCs/strategy-engine.md`, BT-18, BT-19, BT-30,
// BT-77, BT-86, BT-90 in `docs/UCs/backtest.md`, and the rate-limit decision in
// `docs/architecture/23-security.md`. Error messages are not part of those tables, so the tests
// check the `code`, not the text.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import type {
  BacktestJobPayload,
  BacktestJobQueue,
  BacktestProgressBus,
} from '@crypto-force/shared';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import type { MarketDataProvider } from '../../src/providers/market-data/market-data-provider';
import {
  createSafeUrlFetcher,
  type SafeUrlFetch,
} from '../../src/providers/strategy/safe-url-fetcher';
import { createBacktestRepository } from '../../src/repositories/backtest.repository';
import { createRateLimitRepository } from '../../src/repositories/rate-limit.repository';
import { createStrategyRepository } from '../../src/repositories/strategy.repository';
import { createBacktestService } from '../../src/services/backtest.service';
import { createRateLimitService } from '../../src/services/rate-limit.service';
import { createStrategyService } from '../../src/services/strategy.service';
import {
  createHarness,
  createIpPool,
  createVerifiedAccount,
  db,
  pool,
  type Account,
} from '../support/harness';
import { outbound, resetOutbound } from '../support/outbound';

const fetchLoopback = globalThis.fetch;
const h = createHarness();

interface TestClock {
  now: () => Date;
  advance: (milliseconds: number) => void;
}

function createClock(start = '2026-03-01T00:00:00.000Z'): TestClock {
  let current = new Date(start);
  return {
    now: () => new Date(current),
    advance(milliseconds) {
      current = new Date(current.getTime() + milliseconds);
    },
  };
}

interface Fixture {
  origin: string;
  clock: TestClock;
  enqueued: BacktestJobPayload[];
  fetchStub: ReturnType<typeof createFetchStub>;
  close: () => Promise<void>;
}

/** Answers every page request with a redirect to `metadata.example`, a host that resolves to a link-local address. */
function createFetchStub() {
  return vi.fn<SafeUrlFetch>(() =>
    Promise.resolve({
      status: 302,
      headers: { location: 'http://metadata.example/latest/meta-data/' },
      body: Readable.from([Buffer.from('')]),
    }),
  );
}

function createJobQueue(enqueued: BacktestJobPayload[]): BacktestJobQueue {
  return {
    start: () => Promise.resolve(),
    enqueue: (payload) => {
      enqueued.push(payload);
      return Promise.resolve({ jobId: `job-${String(enqueued.length)}` });
    },
    hasActiveJob: () => Promise.resolve(false),
    stop: () => Promise.resolve(),
  };
}

/** No Worker runs in this test, so the bus never publishes and never delivers. */
const progressBus: BacktestProgressBus = {
  publish: () => Promise.resolve(),
  subscribe: () => Promise.resolve(() => Promise.resolve()),
  close: () => Promise.resolve(),
};

const provider: MarketDataProvider = {
  getCandles: () => Promise.reject(new Error('Market Data is not part of this test.')),
  getSummary: () => Promise.reject(new Error('Market Data is not part of this test.')),
};

async function startFixture(): Promise<Fixture> {
  const clock = createClock();
  const enqueued: BacktestJobPayload[] = [];
  const fetchStub = createFetchStub();
  const safeUrlFetcher = createSafeUrlFetcher({
    lookup: (hostname) =>
      Promise.resolve(
        hostname === 'metadata.example'
          ? { address: '169.254.169.254', family: 4 }
          : { address: '93.184.216.34', family: 4 },
      ),
    timeoutMs: 5_000,
    maxRedirects: 5,
    maxBytes: 2 * 1024 * 1024,
    fetch: fetchStub,
  });
  const strategyRepository = createStrategyRepository(db, { now: clock.now });
  const backtestRepository = createBacktestRepository(db);
  const rateLimitService = createRateLimitService({
    repository: createRateLimitRepository(db),
    now: () => clock.now().getTime(),
  });
  const strategyService = createStrategyService({
    strategyRepository,
    backtestRepository,
    safeUrlFetcher,
    rateLimitService,
    logger: h.logger,
  });
  const backtestService = createBacktestService({
    backtestRepository,
    strategyRepository,
    jobQueue: createJobQueue(enqueued),
    progressBus,
    rateLimitService,
    logger: h.logger,
    now: () => new Date(),
    // Short so the cancel test reaches the timeout without waiting the production 30 seconds.
    cancelTimeoutMs: 250,
  });

  const server = createServer(
    createApp({
      logger: h.logger,
      auth: h.auth,
      authConfig: { google: false },
      marketDataProvider: provider,
      strategyService,
      backtestService,
    }),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('The loopback server has no TCP address.');

  return {
    origin: `http://127.0.0.1:${String(address.port)}`,
    clock,
    enqueued,
    fetchStub,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        }),
      ),
  };
}

let fixture: Fixture;

beforeEach(async () => {
  h.logs.length = 0;
  fixture = await startFixture();
});

afterEach(async () => {
  await fixture.close();
  expect(outbound.unexpected).toEqual([]);
  resetOutbound();
});

afterAll(async () => {
  await pool.end();
});

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Sent as-is, so a test can send invalid JSON. */
  rawBody?: string;
  cookie?: string;
  headers?: Record<string, string>;
}

async function send(path: string, options: RequestOptions = {}) {
  const { method = 'GET', body, rawBody, cookie = '', headers } = options;
  const requestHeaders: Record<string, string> = { cookie, ...headers };
  if (body !== undefined) requestHeaders['content-type'] = 'application/json';
  const payload = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  const response = await fetchLoopback(`${fixture.origin}${path}`, {
    method,
    headers: requestHeaders,
    ...(payload === undefined ? {} : { body: payload }),
    redirect: 'manual',
  });
  const parsed: unknown = await response.json().catch(() => undefined);
  return { response, status: response.status, body: parsed };
}

function errorCode(body: unknown): string | undefined {
  const envelope = body as { error?: { code?: unknown } };
  return typeof envelope.error?.code === 'string' ? envelope.error.code : undefined;
}

function strategyBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Momentum Breakout',
    inputMode: 'prompt',
    prompt: 'LONG when RSI(14) is below 30',
    url: null,
    tags: ['momentum'],
    includeShortExample: true,
    rules: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
    ...overrides,
  };
}

function backtestBody(overrides: Record<string, unknown> = {}) {
  return {
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-10',
    capitalUsd: 10_000,
    strategyName: 'Momentum Breakout',
    strategyId: null,
    feePercent: 0.1,
    slippageBps: 5,
    unsavedRules: ['LONG when RSI(14) is below 30'],
    ...overrides,
  };
}

/** Each test names its own client-IP range, so no test shares a Better Auth rate-limit bucket. */
async function newAccount(ipBase: number): Promise<Account> {
  return await createVerifiedAccount(h, createIpPool(ipBase));
}

it('returns 401 UNAUTHENTICATED for every Strategy and Backtest route before it reads invalid input', async () => {
  const id = randomUUID();
  const cases: (RequestOptions & { path: string })[] = [
    { method: 'POST', path: '/api/strategies/preview', body: {} },
    { method: 'GET', path: '/api/strategies' },
    { method: 'GET', path: `/api/strategies/${id}` },
    { method: 'POST', path: '/api/strategies', body: {} },
    { method: 'PATCH', path: `/api/strategies/${id}`, body: {} },
    { method: 'PATCH', path: `/api/strategies/${id}/rename`, body: {} },
    { method: 'POST', path: `/api/strategies/${id}/duplicate` },
    { method: 'DELETE', path: `/api/strategies/${id}` },
    { method: 'POST', path: `/api/strategies/${id}/restore` },
    { method: 'POST', path: `/api/strategies/${id}/signal-source` },
    { method: 'POST', path: '/api/composites', body: {} },
    { method: 'PATCH', path: `/api/composites/${id}`, body: {} },
    { method: 'GET', path: '/api/backtests' },
    { method: 'GET', path: '/api/backtests/active' },
    { method: 'GET', path: `/api/backtests/${id}` },
    { method: 'GET', path: `/api/backtests/${id}/trades` },
    { method: 'POST', path: '/api/backtests', body: {} },
    { method: 'POST', path: `/api/backtests/${id}/cancel` },
  ];

  for (const item of cases) {
    const result = await send(item.path, item);
    expect({ path: item.path, status: result.status, code: errorCode(result.body) }).toEqual({
      path: item.path,
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  }
});

it('checks the session before the body for a malformed JSON body', async () => {
  const account = await newAccount(91);
  const malformed = '{"broken"';

  const anonymous = await send('/api/strategies', {
    method: 'POST',
    rawBody: malformed,
    headers: { 'content-type': 'application/json' },
  });
  expect(anonymous.status).toBe(401);
  expect(errorCode(anonymous.body)).toBe('UNAUTHENTICATED');

  const signedIn = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    rawBody: malformed,
    headers: { 'content-type': 'application/json' },
  });
  expect(signedIn.status).toBe(400);
  expect(errorCode(signedIn.body)).toBe('INVALID_BODY');
});

it('starts at version 1.0.0, bumps the patch version on update, and keeps the version on rename', async () => {
  const account = await newAccount(92);

  const created = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    body: strategyBody(),
  });
  expect(created.status).toBe(201);
  expect(created.body).toMatchObject({ name: 'Momentum Breakout', version: '1.0.0', revision: 1 });
  const { id } = created.body as { id: string };

  const updated = await send(`/api/strategies/${id}`, {
    method: 'PATCH',
    cookie: account.cookie,
    body: strategyBody({
      prompt: 'LONG when RSI(14) is below 25',
      rules: ['LONG when RSI(14) is below 25', 'SHORT when RSI(14) is above 75'],
      expectedRevision: 1,
    }),
  });
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({ version: '1.0.1', revision: 2 });

  const renamed = await send(`/api/strategies/${id}/rename`, {
    method: 'PATCH',
    cookie: account.cookie,
    body: { name: 'RSI Reversion', expectedRevision: 2 },
  });
  expect(renamed.status).toBe(200);
  expect(renamed.body).toMatchObject({ name: 'RSI Reversion', version: '1.0.1', revision: 3 });
});

it('rejects a stale revision with 409 STRATEGY_CONFLICT', async () => {
  const account = await newAccount(93);
  const created = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    body: strategyBody(),
  });
  const { id } = created.body as { id: string };

  const first = await send(`/api/strategies/${id}`, {
    method: 'PATCH',
    cookie: account.cookie,
    body: strategyBody({ expectedRevision: 1 }),
  });
  expect(first.status).toBe(200);

  const stale = await send(`/api/strategies/${id}`, {
    method: 'PATCH',
    cookie: account.cookie,
    body: strategyBody({ expectedRevision: 1 }),
  });
  expect(stale.status).toBe(409);
  expect(errorCode(stale.body)).toBe('STRATEGY_CONFLICT');
});

it('hides another account Library item behind 404 STRATEGY_NOT_FOUND', async () => {
  const owner = await newAccount(94);
  const stranger = await newAccount(95);
  const created = await send('/api/strategies', {
    method: 'POST',
    cookie: owner.cookie,
    body: strategyBody(),
  });
  const { id } = created.body as { id: string };

  const read = await send(`/api/strategies/${id}`, { cookie: stranger.cookie });
  expect(read.status).toBe(404);
  expect(errorCode(read.body)).toBe('STRATEGY_NOT_FOUND');

  const removed = await send(`/api/strategies/${id}`, {
    method: 'DELETE',
    cookie: stranger.cookie,
  });
  expect(removed.status).toBe(404);
  expect(errorCode(removed.body)).toBe('STRATEGY_NOT_FOUND');
});

it('deletes with an Undo deadline, restores inside the window, and rejects the restore after it', async () => {
  const account = await newAccount(96);
  const created = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    body: strategyBody(),
  });
  const { id } = created.body as { id: string };

  const deleted = await send(`/api/strategies/${id}`, {
    method: 'DELETE',
    cookie: account.cookie,
  });
  expect(deleted.status).toBe(200);
  const { deletedId, undoExpiresAt } = deleted.body as {
    deletedId: string;
    undoExpiresAt: string;
  };
  expect(deletedId).toBe(id);
  expect(Date.parse(undoExpiresAt) - fixture.clock.now().getTime()).toBe(15_000);

  const restored = await send(`/api/strategies/${id}/restore`, {
    method: 'POST',
    cookie: account.cookie,
  });
  expect(restored.status).toBe(200);
  expect(restored.body).toMatchObject({ id, version: '1.0.0' });

  const second = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    body: strategyBody({ name: 'Late Restore' }),
  });
  const lateId = (second.body as { id: string }).id;
  const lateDelete = await send(`/api/strategies/${lateId}`, {
    method: 'DELETE',
    cookie: account.cookie,
  });
  expect(lateDelete.status).toBe(200);
  fixture.clock.advance(15_001);

  const expired = await send(`/api/strategies/${lateId}/restore`, {
    method: 'POST',
    cookie: account.cookie,
  });
  expect(expired.status).toBe(410);
  expect(errorCode(expired.body)).toBe('RESTORE_WINDOW_EXPIRED');
});

it('rejects a loopback URL and a redirect to a link-local address with 400 URL_NOT_PUBLIC', async () => {
  const account = await newAccount(97);

  const loopback = await send('/api/strategies/preview', {
    method: 'POST',
    cookie: account.cookie,
    body: { inputMode: 'url', url: 'http://127.0.0.1/strategy' },
  });
  expect(loopback.status).toBe(400);
  expect(errorCode(loopback.body)).toBe('URL_NOT_PUBLIC');
  expect(fixture.fetchStub).not.toHaveBeenCalled();

  const redirected = await send('/api/strategies/preview', {
    method: 'POST',
    cookie: account.cookie,
    body: { inputMode: 'url', url: 'https://public.example/strategy' },
  });
  expect(redirected.status).toBe(400);
  expect(errorCode(redirected.body)).toBe('URL_NOT_PUBLIC');
  expect(fixture.fetchStub).toHaveBeenCalledTimes(1);
});

it('aborts the page read when the client leaves the preview', async () => {
  const account = await newAccount(103);
  let requestSignal: AbortSignal | undefined;
  fixture.fetchStub.mockImplementationOnce(
    (request) =>
      new Promise((_resolve, reject) => {
        requestSignal = request.signal;
        request.signal.addEventListener('abort', () => {
          reject(new Error('The client left the preview.'));
        });
      }),
  );

  const client = new AbortController();
  const pending = fetchLoopback(`${fixture.origin}/api/strategies/preview`, {
    method: 'POST',
    headers: { cookie: account.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ inputMode: 'url', url: 'https://public.example/strategy' }),
    signal: client.signal,
  }).catch(() => undefined);
  await vi.waitFor(() => {
    expect(requestSignal).toBeDefined();
  });
  client.abort();
  await pending;
  await vi.waitFor(() => {
    expect(requestSignal?.aborted).toBe(true);
  });
});

it('rejects an invalid body, query, and path id with 400 INVALID_BODY or INVALID_QUERY', async () => {
  const account = await newAccount(98);

  const extraField = await send('/api/strategies', {
    method: 'POST',
    cookie: account.cookie,
    body: strategyBody({ unexpectedField: true }),
  });
  expect(extraField.status).toBe(400);
  expect(errorCode(extraField.body)).toBe('INVALID_BODY');

  const badQuery = await send('/api/backtests?strategyId=not-a-uuid', { cookie: account.cookie });
  expect(badQuery.status).toBe(400);
  expect(errorCode(badQuery.body)).toBe('INVALID_QUERY');

  // The task file requires a Zod check of the UUID path param and a 400 for an invalid value.
  const badId = await send('/api/backtests/not-a-uuid', { cookie: account.cookie });
  expect(badId.status).toBe(400);
  expect(errorCode(badId.body)).toBe('INVALID_BODY');
});

it('returns the stored executable definition in run detail for an unsaved rerun', async () => {
  const account = await newAccount(104);
  const definition = {
    kind: 'ma_crossover',
    maType: 'sma',
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'crossover',
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  };
  const created = await send('/api/backtests', {
    method: 'POST',
    cookie: account.cookie,
    body: backtestBody({ unsavedDefinition: definition }),
  });
  expect(created.status).toBe(201);
  const { id } = created.body as { id: string };
  const detail = await send(`/api/backtests/${id}`, { cookie: account.cookie });
  expect(detail.status).toBe(200);
  expect(detail.body).toMatchObject({ executableDefinition: definition });
});

it('starts one run and answers the concurrent create with 409 BACKTEST_ALREADY_RUNNING and its activeRun', async () => {
  const account = await newAccount(99);

  const [first, second] = await Promise.all([
    send('/api/backtests', { method: 'POST', cookie: account.cookie, body: backtestBody() }),
    send('/api/backtests', { method: 'POST', cookie: account.cookie, body: backtestBody() }),
  ]);

  expect([first.status, second.status].sort()).toEqual([201, 409]);
  const created = first.status === 201 ? first : second;
  const conflict = first.status === 409 ? first : second;
  expect(created.response.headers.get('cache-control')).toBe('no-store');
  expect(created.body).toMatchObject({
    status: 'running',
    progressPercent: 0,
    strategyName: 'Momentum Breakout',
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-10',
    capitalUsd: 10_000,
    feePercent: 0.1,
    slippageBps: 5,
    resultLabel: 'Running',
    failureReason: null,
  });
  expect(conflict.status).toBe(409);
  expect(errorCode(conflict.body)).toBe('BACKTEST_ALREADY_RUNNING');
  expect((conflict.body as { activeRun?: unknown }).activeRun).toEqual(created.body);
  expect(fixture.enqueued).toHaveLength(1);
  expect(fixture.enqueued[0]).toMatchObject({
    runId: (created.body as { id: string }).id,
    origin: 'manual',
  });
});

it('answers a cancel that the Worker never confirms with 504 CANCEL_TIMEOUT', async () => {
  const account = await newAccount(100);
  const created = await send('/api/backtests', {
    method: 'POST',
    cookie: account.cookie,
    body: backtestBody(),
  });
  expect(created.status).toBe(201);
  const { id } = created.body as { id: string };

  const cancelled = await send(`/api/backtests/${id}/cancel`, {
    method: 'POST',
    cookie: account.cookie,
  });
  expect(cancelled.status).toBe(504);
  expect(cancelled.response.headers.get('cache-control')).toBe('no-store');
  expect(errorCode(cancelled.body)).toBe('CANCEL_TIMEOUT');
  const active = await send('/api/backtests/active', { cookie: account.cookie });
  expect(active.body).toEqual({ run: created.body });
});

it('rejects the eleventh Backtest start in one minute with 429 RATE_LIMITED and X-Retry-After', async () => {
  const account = await newAccount(101);
  const statuses: number[] = [];

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const result = await send('/api/backtests', {
      method: 'POST',
      cookie: account.cookie,
      body: backtestBody(),
    });
    statuses.push(result.status);
  }
  expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409, 409, 409]);

  const limited = await send('/api/backtests', {
    method: 'POST',
    cookie: account.cookie,
    body: backtestBody(),
  });
  expect(limited.status).toBe(429);
  expect(errorCode(limited.body)).toBe('RATE_LIMITED');
  const retryAfter = Number(limited.response.headers.get('x-retry-after'));
  expect(Number.isInteger(retryAfter)).toBe(true);
  expect(retryAfter).toBeGreaterThan(0);
  expect(retryAfter).toBeLessThanOrEqual(60);
});

it('logs the route template instead of the raw Strategy and Backtest path', async () => {
  const account = await newAccount(102);
  const strategyId = randomUUID();
  const runId = randomUUID();
  const cookie = account.cookie;

  await send('/api/strategies/preview', { method: 'POST', cookie, body: {} });
  await send('/api/strategies', { cookie });
  await send(`/api/strategies/${strategyId}`, { cookie });
  await send('/api/strategies', { method: 'POST', cookie, body: strategyBody() });
  await send(`/api/strategies/${strategyId}`, { method: 'PATCH', cookie, body: {} });
  await send(`/api/strategies/${strategyId}/rename`, { method: 'PATCH', cookie, body: {} });
  await send(`/api/strategies/${strategyId}/duplicate`, { method: 'POST', cookie });
  await send(`/api/strategies/${strategyId}`, { method: 'DELETE', cookie });
  await send(`/api/strategies/${strategyId}/restore`, { method: 'POST', cookie });
  await send(`/api/strategies/${strategyId}/signal-source`, { method: 'POST', cookie });
  await send('/api/composites', { method: 'POST', cookie, body: {} });
  await send(`/api/composites/${strategyId}`, { method: 'PATCH', cookie, body: {} });
  await send('/api/backtests', { cookie });
  await send('/api/backtests/active', { cookie });
  await send(`/api/backtests/${runId}`, { cookie });
  await send(`/api/backtests/${runId}/trades`, { cookie });
  await send('/api/backtests', { method: 'POST', cookie, body: backtestBody() });
  await send(`/api/backtests/${runId}/cancel`, { method: 'POST', cookie });

  const paths = h.logs.filter((entry) => entry.method !== undefined).map((entry) => entry.path);
  expect(paths).toEqual([
    '/api/strategies/preview',
    '/api/strategies',
    '/api/strategies/:id',
    '/api/strategies',
    '/api/strategies/:id',
    '/api/strategies/:id/rename',
    '/api/strategies/:id/duplicate',
    '/api/strategies/:id',
    '/api/strategies/:id/restore',
    '/api/strategies/:id/signal-source',
    '/api/composites',
    '/api/composites/:id',
    '/api/backtests',
    '/api/backtests/active',
    '/api/backtests/:id',
    '/api/backtests/:id/trades',
    '/api/backtests',
    '/api/backtests/:id/cancel',
  ]);
  const logs = JSON.stringify(h.logs);
  expect(logs).not.toContain(strategyId);
  expect(logs).not.toContain(runId);
});
