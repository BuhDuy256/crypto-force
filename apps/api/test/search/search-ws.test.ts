// These tests use real Express, Better Auth, PostgreSQL, and the built engine artifact.
// The event bus is in memory. The rate clock and preflight fault are injected at their ports.
// The owner and terminal-notification faults make forged hints reach the client.
// Expected results: docs/architecture/22-api-endpoints.md and docs/architecture/23-security.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-ws.test.ts.
import type { WebSocket } from 'ws';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import {
  searchWsServerEventSchema,
  type SearchBusEvent,
  type SearchWsServerEvent,
} from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';

type ApplicationFrame = Exclude<SearchWsServerEvent, { type: 'heartbeat' }>;

function applicationFrame(bytes: unknown): ApplicationFrame | null {
  if (!Buffer.isBuffer(bytes)) throw new Error('The test expected a buffer frame.');
  const event = searchWsServerEventSchema.parse(JSON.parse(bytes.toString('utf8')));

  return event.type === 'heartbeat' ? null : event;
}

function nextApplicationFrame(socket: WebSocket): Promise<ApplicationFrame> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      socket.off('message', message);
      socket.off('close', closed);
      socket.off('error', failed);
    }

    function message(bytes: Buffer) {
      try {
        const event = applicationFrame(bytes);

        if (!event) return;
        cleanup();
        resolve(event);
      } catch (error) {
        cleanup();
        reject(
          error instanceof Error
            ? error
            : new Error('The application frame is not valid.', { cause: error }),
        );
      }
    }

    function closed() {
      cleanup();
      reject(new Error('The socket closed before an application frame.'));
    }

    function failed(error: Error) {
      cleanup();
      reject(error);
    }

    socket.on('message', message);
    socket.once('close', closed);
    socket.once('error', failed);
  });
}

let h: SearchHttpHarness;

beforeAll(async () => {
  h = await createSearchHttpHarness();
});
afterAll(async () => {
  await h.close();
  await h.pool.end();
});
it('delivers an authorized hint and closes a revoked socket', async () => {
  const a = await h.account();
  const s = await h.start(a.cookie);
  const ws = await h.connect(a.cookie);
  const frame = nextApplicationFrame(ws);

  await h.publish({
    kind: 'changed',
    userId: a.userId,
    sessionId: s.id,
    eventRevision: s.eventRevision,
    commandRevision: s.commandRevision,
    eventId: null,
  });
  expect(await frame).toMatchObject({
    type: 'search_changed',
    sessionId: s.id,
  });
  const closed = once(ws, 'close');

  await h.revoke(a.cookie);
  expect((await closed)[0]).toBe(4401);
  expect((await h.request('/sessions/active', { cookie: a.cookie })).status).toBe(401);
  expect(
    (
      await h.pool.query<{ status: string }>('SELECT status FROM search_sessions WHERE id=$1', [
        s.id,
      ])
    ).rows,
  ).toEqual([{ status: 'running' }]);
});
it('does not deliver a foreign or forged hint before an authorized barrier', async () => {
  const a = await h.account();
  const b = await h.account();
  const x = await h.start(a.cookie);
  const y = await h.start(b.cookie);
  const ws = await h.connect(a.cookie);
  const seen: unknown[] = [];

  ws.on('message', (bytes: Buffer) => {
    const event = applicationFrame(bytes);

    if (event) seen.push(event);
  });
  const event = (sessionId: string): SearchBusEvent => ({
    kind: 'changed',
    userId: a.userId,
    sessionId,
    eventRevision: '1',
    commandRevision: '1',
    eventId: null,
  });

  await h.publish(event(y.id));
  await h.publish({ ...event(x.id), kind: 'terminal', eventId: randomUUID() });
  const barrier = nextApplicationFrame(ws);

  await h.publish(event(x.id));
  await barrier;
  expect(seen).toEqual([expect.objectContaining({ type: 'search_changed', sessionId: x.id })]);
  ws.close();
});
it('limits sockets and releases a slot once', async () => {
  const a = await h.account();
  const sockets = [];

  for (let i = 0; i < 5; i++) sockets.push(await h.connect(a.cookie));
  const sixth = await h.connect(a.cookie);
  const closed = once(sixth, 'close');

  expect((await closed)[0]).toBe(4429);
  const first = sockets.shift();

  if (!first) throw new Error('Missing test socket.');
  const released = once(first, 'close');

  first.close();
  await released;
  const replacement = await h.connect(a.cookie);

  expect(replacement.readyState).toBe(1);
  replacement.close();

  for (const ws of sockets) ws.close();
});

it('rejects a foreign Origin and accepts no data messages', async () => {
  const a = await h.account();

  await expect(h.connect(a.cookie, { origin: 'https://foreign.test' })).rejects.toThrow('403');
  const socket = await h.connect(a.cookie);
  const message = nextApplicationFrame(socket);

  socket.send('{}');
  expect(await message).toMatchObject({
    type: 'error',
    code: 'UNSUPPORTED_MESSAGE',
  });
  const closed = once(socket, 'close');

  socket.close();
  await closed;
});

it('closes a slow transport and makes its socket slot available', async () => {
  const a = await h.account();
  const sockets = [];

  for (let i = 0; i < 5; i++) sockets.push(await h.connect(a.cookie));
  const slow = sockets[0];

  if (!slow) throw new Error('Missing test socket.');
  slow.pause();
  const closed = once(slow, 'close');

  for (let i = 0; i < 100000; i++) h.resync();
  slow.resume();
  expect((await closed)[0]).toBe(4008);
  const replacement = await h.connect(a.cookie);

  expect(replacement.readyState).toBe(1);
  replacement.close();

  for (const socket of sockets) socket.close();
}, 30000);

it('releases a slot after an invalid upgrade and limits data frames', async () => {
  const a = await h.account();

  await expect(h.connect(a.cookie, { 'Sec-WebSocket-Protocol': 'bad protocol' })).rejects.toThrow();
  const sockets = [];

  for (let i = 0; i < 5; i++) {
    const socket = await h.connect(a.cookie);

    expect(socket.readyState).toBe(1);
    const frame = nextApplicationFrame(socket);

    socket.send('{}');
    expect(await frame).toMatchObject({ code: 'UNSUPPORTED_MESSAGE' });
    sockets.push(socket);
  }
  const first = sockets[0];

  if (!first) throw new Error('Missing test socket.');
  const frames: unknown[] = [];

  first.on('message', (bytes: Buffer) => {
    const event = applicationFrame(bytes);

    if (event) frames.push(event);
  });
  const closed = once(first, 'close');

  for (let i = 0; i < 21; i++) first.send('{}');
  expect((await closed)[0]).toBe(4429);
  expect(frames).toContainEqual(expect.objectContaining({ code: 'RATE_LIMITED' }));

  for (const socket of sockets) socket.close();
});
