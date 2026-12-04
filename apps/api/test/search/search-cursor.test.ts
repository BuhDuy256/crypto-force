// Tests signed Search cursors in Node.js without a database or test doubles.
// Run pnpm --filter @crypto-force/api test -- test/search/search-cursor.test.ts.
// Expected results: docs/build/feat/discovery/implementation/plan/task-30-api-read-repository-and-cursor.md.
import { expect, it } from 'vitest';
import { createSearchCursorCodec } from '../../src/services/search-cursor';
const codec = createSearchCursorCodec('s'.repeat(32));
const scope = {
  route: 'history' as const,
  userId: 'u1',
  filter: { unreadOnly: true },
  revision: null,
};
const key = ['2026-01-01T00:00:00.000Z', 'a'];

it('returns the signed key', () => {
  expect(codec.decode(codec.encode(scope, key), scope)).toEqual(['2026-01-01T00:00:00.000Z', 'a']);
});
it('rejects a different filter', () => {
  expect(
    codec.decode(codec.encode(scope, key), { ...scope, filter: { unreadOnly: false } }),
  ).toBeNull();
});
it('rejects a changed signature', () => {
  const cursor = codec.encode(scope, key);
  const changed = cursor.slice(0, -1) + (cursor.endsWith('A') ? 'B' : 'A');

  expect(codec.decode(changed, scope)).toBeNull();
});
it('rejects another secret', () => {
  expect(
    createSearchCursorCodec('t'.repeat(32)).decode(codec.encode(scope, key), scope),
  ).toBeNull();
});
it('rejects a cursor longer than 2048 characters', () => {
  expect(codec.decode('a'.repeat(2049), scope)).toBeNull();
});

it('binds the route, owner and revision', () => {
  const cursor = codec.encode(scope, key);

  expect(codec.decode(cursor, { ...scope, route: 'audit' })).toBeNull();
  expect(codec.decode(cursor, { ...scope, userId: 'u2' })).toBeNull();
  expect(codec.decode(cursor, { ...scope, revision: '2' })).toBeNull();
});
it('compares filter keys without their insertion order', () => {
  const cursor = codec.encode({ ...scope, filter: { a: 'x', b: true } }, key);

  expect(codec.decode(cursor, { ...scope, filter: { b: true, a: 'x' } })).toEqual([
    '2026-01-01T00:00:00.000Z',
    'a',
  ]);
});
it('rejects malformed cursor text', () => {
  expect(codec.decode('abc', scope)).toBeNull();
  expect(codec.decode('abc.def.ghi', scope)).toBeNull();
  expect(codec.decode('abc.A', scope)).toBeNull();
});
