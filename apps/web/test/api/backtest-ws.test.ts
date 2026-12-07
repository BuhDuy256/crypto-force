// Checks the Task 33 WebSocket client through an injected browser WebSocket boundary.
// Fake timers control reconnects. The socket double discards the closed connection state.
// Dropped message and close events made five socket tests fail.
// Product mutations made all seven socket tests fail.
// Run: pnpm --filter @crypto-force/web exec vitest run test/api/backtest-ws.test.ts.
// Expected results: implementation/plan/task-33-web-real-api-ws-and-signout.md and ADR-019.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BacktestWsServerEvent } from '@crypto-force/shared';
import { createBacktestWsClient } from '~/api/backtest-ws';

class BrowserSocket extends EventTarget {
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
  static readonly CLOSED = 3;
  static instances: BrowserSocket[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    BrowserSocket.instances.push(this);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  frame(data: unknown) {
    this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }

  end(code: number) {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event('close'), { code }));
  }

  close(code = 1000) {
    this.end(code);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  BrowserSocket.instances = [];
  vi.stubGlobal('WebSocket', BrowserSocket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const run = {
  id: 'run-1',
  status: 'completed',
  progressPercent: 100,
  strategyId: null,
  strategyName: 'MA',
  strategyVersion: '1.0.0',
  strategyKind: 'strategy',
  rules: ['BUY after a crossover'],
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2026-01-01',
  to: '2026-01-02',
  capitalUsd: 10000,
  feePercent: 0.1,
  slippageBps: 5,
  startedAt: '2026-01-01T00:00:00Z',
  endedAt: '2026-01-02T00:00:00Z',
  resultLabel: 'Completed',
  failureReason: null,
};

function setup() {
  const onEvent = vi.fn<(event: BacktestWsServerEvent) => void>();
  const onReconnect = vi.fn();
  const onSessionExpired = vi.fn();
  const onConnectionLimit = vi.fn();
  const client = createBacktestWsClient({
    url: 'ws://localhost/api/backtests/ws',
    onEvent,
    onReconnect,
    onSessionExpired,
    onConnectionLimit,
  });

  client.connect();
  const socket = BrowserSocket.instances[0];

  if (!socket) throw new Error('The socket double is absent.');
  socket.open();

  return { client, socket, onEvent, onReconnect, onSessionExpired, onConnectionLimit };
}

describe('Backtest WebSocket client', () => {
  it('delivers validated progress and terminal frames and ignores invalid frames', () => {
    const { socket, client, onEvent } = setup();
    const frames = [
      {
        type: 'backtest_progress',
        runId: 'run-1',
        progressPercent: 50,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      { type: 'backtest_completed', run },
      {
        type: 'backtest_failed',
        run: { ...run, status: 'failed', failureReason: 'The worker failed.' },
      },
      { type: 'backtest_cancelled', run: { ...run, status: 'cancelled' } },
    ];

    socket.frame('invalid JSON');
    socket.frame(new Uint8Array([1]));
    socket.frame(JSON.stringify({ ...frames[0], progressPercent: 101 }));

    for (const frame of frames) socket.frame(JSON.stringify(frame));
    expect(onEvent.mock.calls.map((call) => call[0])).toEqual(frames);
    client.close();
  });

  it.each([4401, 4429, 1000])('stops reconnecting after close code %i', (code) => {
    const { socket, client, onSessionExpired, onConnectionLimit } = setup();

    socket.end(code);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(30_000);
    expect(BrowserSocket.instances).toHaveLength(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(code === 4401 ? 1 : 0);
    expect(onConnectionLimit).toHaveBeenCalledTimes(code === 4429 ? 1 : 0);
    client.close();
  });

  it.each([1001, 1006])(
    'refreshes active state only after reopening following close code %i',
    (code) => {
      const { socket, client, onReconnect } = setup();

      socket.end(code);
      expect(onReconnect).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(BrowserSocket.instances).toHaveLength(2);
      const reopened = BrowserSocket.instances[1];

      if (!reopened) throw new Error('The reconnected socket is absent.');
      reopened.open();
      expect(onReconnect).toHaveBeenCalledTimes(1);
      client.close();
    },
  );

  it('cancels reconnect timers when the caller closes the client', () => {
    const { socket, client } = setup();

    socket.end(1006);
    client.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(30_000);
    expect(BrowserSocket.instances).toHaveLength(1);
  });
});
