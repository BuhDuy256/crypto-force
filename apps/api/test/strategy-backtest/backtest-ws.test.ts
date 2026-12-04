// Checks Task 31 gateway contracts through real HTTP, WebSocket, Better Auth, and the test database.
// The injected bus keeps listeners in memory. It does not test PostgreSQL NOTIFY delivery.
// Run: pnpm --filter @crypto-force/api exec vitest run test/strategy-backtest/backtest-ws.test.ts.
// Expected results: implementation/plan/task-31-backtest-ws-gateway.md and ADR-019.
// A bus that drops progress and terminal events fails the owner-delivery test.
// Mutations of origin, TLS, quota, message codes, revocation, and shutdown fail these tests.
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { BacktestBusEvent, BacktestProgressBus, BacktestRun } from '@crypto-force/shared';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { attachBacktestWs } from '../../src/api/ws/backtest.ws';
import { attachMarketDataWs } from '../../src/api/ws/market-data.ws';
import { createSessionRepository } from '../../src/repositories/session.repository';
import { createMarketDataStreamHub } from '../../src/services/market-data-stream.service';
import { createWsSessionService } from '../../src/services/ws-session.service';
import {
  APP_URL,
  createHarness,
  createIpPool,
  createVerifiedAccount,
  db,
  pool,
} from '../support/harness';

const ip = createIpPool(131);
let stack: Awaited<ReturnType<typeof start>> | undefined;

async function start(requireTls = false, subscriptionFailures = 0, authGate?: () => Promise<void>) {
  const harness = createHarness();

  if (authGate) {
    const original = harness.auth.api.getSession;

    vi.spyOn(harness.auth.api, 'getSession').mockImplementation(async (input) => {
      await authGate();

      return original(input);
    });
  }
  const listeners = new Set<(event: BacktestBusEvent) => void>();
  const bus: BacktestProgressBus = {
    publish(event) {
      for (const listener of listeners) listener(event);

      return Promise.resolve();
    },
    subscribe(listener) {
      if (subscriptionFailures > 0) {
        subscriptionFailures -= 1;

        return Promise.reject(new Error('The progress bus is unavailable.'));
      }
      listeners.add(listener);

      return Promise.resolve(() => {
        listeners.delete(listener);

        return Promise.resolve();
      });
    },
    close: () => Promise.resolve(),
  };
  const server = createServer();
  let time = Date.now();
  const wsSessionService = createWsSessionService({
    sessionRepository: createSessionRepository(db),
    now: () => time,
  });
  const streamHub = createMarketDataStreamHub({
    streamProvider: {
      subscribe() {},
      unsubscribe() {},
      onCandle() {},
      onSummary() {},
      onStatus() {},
      close: () => Promise.resolve(),
    },
    onCandleClosed() {},
    now: () => time,
    logger: harness.logger,
  });
  const marketGateway = attachMarketDataWs({
    server,
    auth: harness.auth,
    wsSessionService,
    streamHub,
    allowedOrigin: APP_URL,
    requireTls,
    maxConnectionsPerUser: 1,
    logger: harness.logger,
    now: () => time,
  });
  const gateway = attachBacktestWs({
    server,
    auth: harness.auth,
    wsSessionService,
    progressBus: bus,
    allowedOrigin: APP_URL,
    requireTls,
    maxConnectionsPerUser: 2,
    logger: harness.logger,
    now: () => time,
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('The test server has no port.');
  const port = address.port;
  const clients: WebSocket[] = [];

  function connect(cookie = '', origin = APP_URL, path = '/api/backtests/ws') {
    const ws = new WebSocket(`ws://127.0.0.1:${String(port)}${path}`, {
      headers: { cookie, origin },
    });

    clients.push(ws);
    const messages: unknown[] = [];

    ws.on('message', (data: Buffer) => {
      messages.push(JSON.parse(data.toString()) as unknown);
    });
    const closed = new Promise<number>((resolve) => {
      ws.once('close', resolve);
    });
    const opened = new Promise<number>((resolve, reject) => {
      ws.once('open', () => {
        resolve(101);
      });
      ws.once('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? 0);
        res.resume();
        ws.terminate();
      });
      ws.on('error', (error) => {
        if (ws.readyState === WebSocket.CONNECTING) reject(error);
      });
    });

    return { ws, messages, opened, closed };
  }

  return {
    harness,
    bus,
    gateway,
    connect,
    server,
    advance(ms: number) {
      time += ms;
    },
    async stop() {
      for (const client of clients) client.terminate();
      await gateway.close();
      await marketGateway.close();
      await streamHub.close();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

async function account() {
  if (!stack) throw new Error('The test stack is absent.');
  const created = await createVerifiedAccount(stack.harness, ip);
  const session = await stack.harness.auth.api.getSession({
    headers: new Headers({ cookie: created.cookie }),
  });

  if (!session) throw new Error('The test session is absent.');

  return { ...created, userId: session.user.id, sessionId: session.session.id };
}

const run: BacktestRun = {
  id: 'run-1',
  strategyId: null,
  strategyName: 'RSI',
  strategyKind: 'strategy',
  rules: ['LONG when RSI(14) is below 30'],
  strategyVersion: 'unsaved',
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2026-01-01',
  to: '2026-02-01',
  capitalUsd: 10000,
  feePercent: 0.1,
  slippageBps: 5,
  status: 'completed',
  progressPercent: 100,
  startedAt: '2026-01-01T00:00:00.000Z',
  endedAt: '2026-01-01T00:01:00.000Z',
  resultLabel: 'Complete',
  failureReason: null,
};

afterEach(async () => {
  await stack?.stop();
  stack = undefined;
  vi.useRealTimers();
});
afterAll(async () => {
  await pool.end();
});

describe('Backtest WebSocket gateway', () => {
  it('retries a failed subscription and delivers events after recovery', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    stack = await start(false, 1);
    const a = await account();

    await vi.advanceTimersByTimeAsync(1000);
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    await stack.bus.publish({
      type: 'progress',
      runId: 'run-1',
      userId: a.userId,
      progressPercent: 50,
      updatedAt: run.startedAt,
    });
    tab.ws.send('{}');
    await vi.waitFor(() => {
      expect(tab.messages).toContainEqual({
        type: 'backtest_progress',
        runId: 'run-1',
        progressPercent: 50,
        updatedAt: run.startedAt,
      });
    });
  });

  it('rejects an upgrade whose session check finishes after shutdown starts', async () => {
    const harness = createHarness();
    const a = await createVerifiedAccount(harness, ip);
    let release = () => {};
    let entered = () => {};
    const checked = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    stack = await start(false, 0, () => {
      entered();

      return gate;
    });
    const tab = stack.connect(a.cookie);

    await checked;
    const shutdown = stack.gateway.close();

    release();
    expect(await tab.opened).toBe(403);
    await shutdown;
  });

  it('keeps Market Data and Backtest quotas independent on the same server', async () => {
    stack = await start();
    const a = await account();
    const market = stack.connect(a.cookie, APP_URL, '/api/market-data/ws');

    expect(await market.opened).toBe(101);
    const excessMarket = stack.connect(a.cookie, APP_URL, '/api/market-data/ws');

    expect(await excessMarket.opened).toBe(101);
    expect(await excessMarket.closed).toBe(4429);
    const backtest = stack.connect(a.cookie);

    expect(await backtest.opened).toBe(101);
    backtest.ws.send('{}');
    market.ws.send(
      JSON.stringify({ type: 'subscribe', channels: [{ kind: 'summary', pair: 'BTCUSDT' }] }),
    );
    await vi.waitFor(() => {
      expect(backtest.messages).toContainEqual(
        expect.objectContaining({ code: 'UNSUPPORTED_MESSAGE' }),
      );
      expect(market.messages).toContainEqual(expect.objectContaining({ type: 'subscribed' }));
    });
    expect(market.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('closes active Backtest sockets with 1001 on shutdown', async () => {
    stack = await start();
    const a = await account();
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    await stack.gateway.close();
    expect(await tab.closed).toBe(1001);
  });

  it('rejects invalid origins and missing session cookies', async () => {
    stack = await start();
    expect(await stack.connect('', 'https://invalid.example').opened).toBe(403);
    expect(await stack.connect().opened).toBe(401);
  });

  it('rejects a non-TLS upgrade when TLS is required', async () => {
    stack = await start(true);
    expect(await stack.connect().opened).toBe(403);
  });

  it('delivers progress and terminal events only to the owner and hides cancellation requests', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const b = await account();
    const tabs = [stack.connect(a.cookie), stack.connect(a.cookie)];
    const other = stack.connect(b.cookie);

    expect(await Promise.all([...tabs, other].map((tab) => tab.opened))).toEqual([101, 101, 101]);
    await stack.bus.publish({
      type: 'cancel_requested',
      runId: 'run-1',
      userId: a.userId,
      requestedAt: run.startedAt,
    });
    await stack.bus.publish({
      type: 'progress',
      runId: 'run-1',
      userId: a.userId,
      progressPercent: 50,
      updatedAt: run.startedAt,
    });

    for (const type of ['completed', 'failed', 'cancelled'] as const) {
      await stack.bus.publish({
        type,
        runId: 'run-1',
        userId: a.userId,
        run: { ...run, status: type },
      });
    }

    // A reply on each socket proves that all preceding frames reached that socket.
    for (const tab of [...tabs, other]) tab.ws.send('{}');
    await vi.waitFor(() => {
      for (const tab of [...tabs, other])
        expect(tab.messages).toContainEqual(
          expect.objectContaining({ code: 'UNSUPPORTED_MESSAGE' }),
        );
    });

    for (const tab of tabs)
      expect(tab.messages).toEqual([
        {
          type: 'backtest_progress',
          runId: 'run-1',
          progressPercent: 50,
          updatedAt: run.startedAt,
        },
        { type: 'backtest_completed', run },
        { type: 'backtest_failed', run: { ...run, status: 'failed' } },
        { type: 'backtest_cancelled', run: { ...run, status: 'cancelled' } },
        expect.objectContaining({ code: 'UNSUPPORTED_MESSAGE' }),
      ]);
    expect(other.messages).toEqual([expect.objectContaining({ code: 'UNSUPPORTED_MESSAGE' })]);
  });

  it('closes the third connection with 4429 and preserves existing tabs', async () => {
    stack = await start();
    const a = await account();
    const first = stack.connect(a.cookie);
    const second = stack.connect(a.cookie);

    expect(await Promise.all([first.opened, second.opened])).toEqual([101, 101]);
    const excess = stack.connect(a.cookie);

    expect(await excess.opened).toBe(101);
    expect(await excess.closed).toBe(4429);
    expect(excess.messages).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'CONNECTION_LIMIT_EXCEEDED' }),
    );
    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    expect(second.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('rejects all client data frames with UNSUPPORTED_MESSAGE', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    tab.ws.send(JSON.stringify({ type: 'subscribe' }));
    tab.ws.send(Buffer.from('invalid JSON'));
    await vi.waitFor(() => {
      expect(tab.messages).toEqual([
        expect.objectContaining({ type: 'error', code: 'UNSUPPORTED_MESSAGE' }),
        expect.objectContaining({ type: 'error', code: 'UNSUPPORTED_MESSAGE' }),
      ]);
    });
  });

  it('closes both tabs of a revoked session with 4401', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const tabs = [stack.connect(a.cookie), stack.connect(a.cookie)];

    expect(await Promise.all(tabs.map((tab) => tab.opened))).toEqual([101, 101]);
    stack.gateway.revokeSession(a.sessionId);
    expect(await Promise.all(tabs.map((tab) => tab.closed))).toEqual([4401, 4401]);
  });

  it('sends heartbeat frames', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => {
      expect(tab.messages).toContainEqual(expect.objectContaining({ type: 'heartbeat' }));
    });
  });

  it('closes expired sessions on the memory check before a database check', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    stack.advance(31 * 24 * 60 * 60 * 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await tab.closed).toBe(4401);
    expect(await stack.connect(a.cookie).opened).toBe(401);
  });

  it('closes a session deleted in the database on the batch check', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stack = await start();
    const a = await account();
    const tab = stack.connect(a.cookie);

    expect(await tab.opened).toBe(101);
    await pool.query('DELETE FROM session WHERE id = $1', [a.sessionId]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await tab.closed).toBe(4401);
  });
});
