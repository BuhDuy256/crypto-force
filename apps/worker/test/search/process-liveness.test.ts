// Tests heartbeat renewal and self-fencing with PostgreSQL and fake clocks.
// Fault evidence: a doubled fence threshold fails the hung-query assertion.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/process-liveness.test.ts
// Expected results: Discovery Task 22 and the Phase 5 design.
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createProcessLiveness } from '../../src/search/process-liveness';
import { createSearchTestDatabase } from '../support/search-database';

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60_000);
afterAll(async () => {
  await pool.end();
});
const logger = pino({ level: 'silent' });
const failing = { query: vi.fn(() => Promise.reject(new Error('database down'))) };

function make(
  options: {
    pool?: Pick<pg.Pool, 'query'>;
    stop?: () => Promise<void>;
    wait?: (ms: number) => Promise<void>;
  } = {},
) {
  let now = 0;
  const stopSearchThreads = vi.fn(options.stop ?? (() => Promise.resolve()));
  const exit = vi.fn();
  const liveness = createProcessLiveness({
    pool: options.pool ?? pool,
    hostId: 'host-a',
    logger,
    stopSearchThreads,
    exit,
    monotonicNow: () => now,
    wait: options.wait ?? (() => Promise.resolve()),
  });

  return {
    liveness,
    stopSearchThreads,
    exit,
    at: (ms: number) => {
      now = ms;
    },
  };
}

it('renews the heartbeat of a registered process', async () => {
  const { liveness } = make();

  await liveness.register();
  await pool.query(
    "UPDATE search_worker_processes SET heartbeat_at = started_at - interval '20 seconds', started_at = started_at - interval '20 seconds' WHERE process_incarnation = $1",
    [liveness.processIncarnation],
  );
  expect(await liveness.tick()).toBe('renewed');
  const row = (
    await pool.query<{ fresh: boolean }>(
      "SELECT heartbeat_at > statement_timestamp() - interval '5 seconds' AS fresh FROM search_worker_processes WHERE process_incarnation = $1",
      [liveness.processIncarnation],
    )
  ).rows[0];

  expect(row?.fresh).toBe(true);
});
it('fences after 15 seconds without a renewal and stops the Search threads', async () => {
  const { liveness, stopSearchThreads, exit, at } = make({
    pool: failing,
    stop: () => Promise.resolve(),
  });

  at(14_999);
  expect(await liveness.tick()).toBe('failed');
  expect(stopSearchThreads).not.toHaveBeenCalled();
  at(15_000);
  expect(await liveness.tick()).toBe('fenced');
  const queries = failing.query.mock.calls.length;

  expect(await liveness.tick()).toBe('fenced');
  expect(failing.query.mock.calls.length).toBe(queries);
  expect(stopSearchThreads).toHaveBeenCalledTimes(1);
  expect(exit).toHaveBeenCalledWith(1);
});
it('stops gracefully without requesting a process restart', async () => {
  const { liveness, exit, stopSearchThreads } = make();

  await liveness.stop();
  expect(stopSearchThreads).toHaveBeenCalledTimes(1);
  expect(exit).not.toHaveBeenCalled();
});
it('fences a hung heartbeat and ignores its late success', async () => {
  vi.useFakeTimers();
  let now = 0;
  let resolve!: (row: { rowCount: number }) => void;
  const pending = new Promise<{ rowCount: number }>((r) => {
    resolve = r;
  });
  const query = vi.fn().mockResolvedValueOnce({ rowCount: 1 }).mockReturnValue(pending);
  const stop = vi.fn(() => Promise.resolve());
  const l = createProcessLiveness({
    pool: { query },
    hostId: 'hung',
    logger,
    stopSearchThreads: stop,
    exit: vi.fn(),
    monotonicNow: () => now,
    wait: () => new Promise(() => undefined),
  });

  try {
    await l.register();
    l.start();
    const tick = l.tick();

    now = 14999;
    await vi.advanceTimersByTimeAsync(14999);
    expect(l.isFenced()).toBe(false);
    now = 15000;
    await vi.advanceTimersByTimeAsync(1);
    expect(l.isFenced()).toBe(true);
    expect(stop).toHaveBeenCalledTimes(1);
    await tick.then((result) => {
      expect(result).toBe('fenced');
    });
    const n = query.mock.calls.length;

    resolve({ rowCount: 1 });
    await Promise.resolve();
    expect(await l.tick()).toBe('fenced');
    expect(query.mock.calls.length).toBe(n);
  } finally {
    query.mockResolvedValue({ rowCount: 1 });
    await l.stop();
    vi.useRealTimers();
  }
});
it('exits with code 1 when the thread stop does not finish in 10 seconds', async () => {
  let reachDeadline!: () => void;
  let deadlineEntered!: () => void;
  let requestedMs: number | undefined;
  const deadline = new Promise<void>((resolve) => {
    reachDeadline = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    deadlineEntered = resolve;
  });
  const { liveness, exit, at } = make({
    pool: failing,
    stop: () => new Promise(() => undefined),
    wait: (ms) => {
      requestedMs = ms;
      deadlineEntered();

      return deadline;
    },
  });

  at(15_000);
  const tick = liveness.tick();

  await entered;
  expect(requestedMs).toBe(10_000);
  expect(exit).not.toHaveBeenCalled();
  reachDeadline();
  await tick;
  expect(exit).toHaveBeenCalledWith(1);
});
it('fences at once when another process marked this incarnation stopped', async () => {
  const { liveness, stopSearchThreads } = make();

  await liveness.register();
  await pool.query(
    'UPDATE search_worker_processes SET stopped_at = heartbeat_at WHERE process_incarnation = $1',
    [liveness.processIncarnation],
  );
  expect(await liveness.tick()).toBe('fenced');
  expect(stopSearchThreads).toHaveBeenCalledTimes(1);
});
