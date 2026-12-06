/**
 * Faults removed revision guards and hints. Assertions failed.
 * Checks Search behavior with isolated in-memory fixtures.
 * Run the Web test command with this file path.
 * Expected results follow the Discovery task contract.
 */
import { expect, it, vi } from 'vitest';
import { createSearchSync } from '../../app/lib/search-sync';
import { searchBundle } from '../support/search-fixtures';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });

  return { promise, resolve };
}

it('reads again when a newer hint arrives during a read', async () => {
  const first = deferred<ReturnType<typeof searchBundle>>();
  const second = deferred<ReturnType<typeof searchBundle>>();
  const read = vi
    .fn<(id: string | null, signal: AbortSignal) => Promise<ReturnType<typeof searchBundle>>>()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const apply = vi.fn();
  const sync = createSearchSync({ read, apply, onState: vi.fn() });
  const id = searchBundle('1').session.id;

  sync.select(id);
  const done = sync.refresh();

  sync.hint(id, '10');
  first.resolve(searchBundle('9', '8'));
  await Promise.resolve();
  await Promise.resolve();
  second.resolve(searchBundle('10', '9'));
  await done;
  expect(read).toHaveBeenCalledTimes(2);
  expect(apply).toHaveBeenLastCalledWith(searchBundle('10', '9'));
  sync.dispose();
});
it('keeps revision 10 after a revision 9 response', async () => {
  const apply = vi.fn();
  const read = vi
    .fn<(id: string | null, signal: AbortSignal) => Promise<ReturnType<typeof searchBundle>>>()
    .mockResolvedValueOnce(searchBundle('10'))
    .mockResolvedValueOnce(searchBundle('9'));
  const sync = createSearchSync({ read, apply, onState: vi.fn() });

  sync.select(searchBundle('1').session.id);
  await sync.refresh();
  await sync.refresh();
  expect(apply).toHaveBeenCalledTimes(1);
  sync.dispose();
});
it('keeps the last bundle and marks a failed refresh stale', async () => {
  const apply = vi.fn();
  const onState = vi.fn();
  const read = vi
    .fn()
    .mockResolvedValueOnce(searchBundle('2'))
    .mockRejectedValueOnce(new Error('Offline.'));
  const sync = createSearchSync({ read, apply, onState });

  sync.select(searchBundle('1').session.id);
  await sync.refresh();
  await sync.refresh();
  expect(apply).toHaveBeenCalledTimes(1);
  expect(onState).toHaveBeenLastCalledWith('stale');
  sync.dispose();
});
it('discards a response after selecting another session', async () => {
  const old = deferred<ReturnType<typeof searchBundle>>();
  const apply = vi.fn();
  const sync = createSearchSync({
    read: vi.fn().mockReturnValue(old.promise),
    apply,
    onState: vi.fn(),
  });

  sync.select(searchBundle('1').session.id);
  const done = sync.refresh();

  sync.select('00000000-0000-4000-8000-000000000003');
  old.resolve(searchBundle('5'));
  await done;
  expect(apply).not.toHaveBeenCalledWith(searchBundle('5'));
  sync.dispose();
});
it('reads active state again when a hint arrives during an empty initial read', async () => {
  const first = deferred<ReturnType<typeof searchBundle> | null>();
  const apply = vi.fn();
  const read = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(searchBundle('10'));
  const sync = createSearchSync({ read, apply, onState: vi.fn() });

  sync.select(null);
  const done = sync.refresh();

  sync.hint(searchBundle('1').session.id, '10');
  first.resolve(null);
  await done;
  expect(read).toHaveBeenCalledTimes(2);
  expect(apply).toHaveBeenLastCalledWith(searchBundle('10'));
  sync.dispose();
});
it('keeps active reads unpinned and accepts the next active session revision', async () => {
  const next = searchBundle('1');

  next.session.id = '00000000-0000-4000-8000-000000000003';
  next.leaderboard.sessionId = next.session.id;
  const read = vi.fn().mockResolvedValueOnce(searchBundle('10')).mockResolvedValueOnce(next);
  const apply = vi.fn();
  const sync = createSearchSync({ read, apply, onState: vi.fn() });

  sync.select(null);
  await sync.refresh();
  await sync.refresh();
  expect(read).toHaveBeenLastCalledWith(null, expect.any(AbortSignal));
  expect(apply).toHaveBeenLastCalledWith(next);
  sync.dispose();
});
it('stays ready during background refreshes once initially synced', async () => {
  const states: string[] = [];
  const read = vi
    .fn()
    .mockResolvedValueOnce(searchBundle('1'))
    .mockResolvedValueOnce(searchBundle('2'))
    .mockRejectedValueOnce(new Error('Offline.'))
    .mockResolvedValueOnce(searchBundle('3'));
  const sync = createSearchSync({
    read,
    apply: vi.fn(),
    onState: (state) => {
      states.push(state);
    },
  });

  sync.select(searchBundle('1').session.id);
  await sync.refresh();
  await sync.refresh();
  expect(states).toEqual(['syncing', 'ready', 'ready']);
  await sync.refresh();
  expect(states.at(-1)).toBe('stale');
  await sync.refresh();
  expect(states.slice(-2)).toEqual(['syncing', 'ready']);
  sync.dispose();
});
