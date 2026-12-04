// Search contracts use real Auth, PostgreSQL, HTTP, and the built artifact.
// Only the event bus is injected. Expected results: Discovery API and Security contracts.
// Run this file separately with the API test command in its task report.
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { searchWsServerEventSchema, type SearchBusEvent } from '@crypto-force/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createSearchHttpHarness, type SearchHttpHarness } from './support/search-harness';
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
  const frame = once(ws, 'message');
  await h.publish({
    kind: 'changed',
    userId: a.userId,
    sessionId: s.id,
    eventRevision: s.eventRevision,
    commandRevision: s.commandRevision,
    eventId: null,
  });
  const [bytes] = await frame;
  expect(searchWsServerEventSchema.parse(JSON.parse(String(bytes)))).toMatchObject({
    type: 'search_changed',
    sessionId: s.id,
  });
  const closed = once(ws, 'close');
  await h.revoke(a.cookie);
  expect((await closed)[0]).toBe(4401);
  expect(
    (await h.pool.query('SELECT status FROM search_sessions WHERE id=$1', [s.id])).rows[0].status,
  ).toBe('running');
});
it('does not deliver a foreign or forged hint before an authorized barrier', async () => {
  const a = await h.account();
  const b = await h.account();
  const x = await h.start(a.cookie);
  const y = await h.start(b.cookie);
  const ws = await h.connect(a.cookie);
  const seen: unknown[] = [];
  ws.on('message', (bytes) => {
    seen.push(JSON.parse(String(bytes)));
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
  const barrier = once(ws, 'message');
  await h.publish(event(x.id));
  await barrier;
  expect(seen).toEqual([expect.objectContaining({ type: 'search_changed', sessionId: x.id })]);
  ws.close();
});
it('keeps socket quota separate and releases a slot once', async () => {
  const a = await h.account();
  const sockets = [];
  for (let i = 0; i < 5; i++) sockets.push(await h.connect(a.cookie));
  const sixth = await h.connect(a.cookie);
  const closed = once(sixth, 'close');
  expect((await closed)[0]).toBe(4429);
  const first = sockets.shift()!;
  const released = once(first, 'close');
  first.close();
  await released;
  const replacement = await h.connect(a.cookie);
  expect(replacement.readyState).toBe(1);
  replacement.close();
  for (const ws of sockets) ws.close();
});
