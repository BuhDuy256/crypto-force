// Tests startup, hourly batches, overlap prevention, safe errors, and shutdown drainage.
// Uses a repository port with deferred completion and Vitest timers, without PostgreSQL.
// Fault evidence: removing overlap protection fails the pending-work assertions.
// Expected results: Discovery Task 34 batch size 100 and interval 3600000 ms.
// Run: pnpm --filter @crypto-force/worker test -- test/search/search-cleanup.test.ts
import pino from 'pino';
import { afterEach, expect, it, vi } from 'vitest';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

it('runs at startup, drains batches, waits on stop, and prevents overlap', async () => {
  vi.useFakeTimers();
  const { createSearchCleanup } = await import('../../src/search/search-cleanup');
  const entered = deferred<undefined>();
  const held = deferred<number>();
  const limits: number[] = [];
  const cleanup = createSearchCleanup({
    repository: {
      sweep(limit) {
        limits.push(limit);
        entered.resolve(undefined);

        return limits.length === 1 ? held.promise : Promise.resolve(0);
      },
    },
    logger: pino({ enabled: false }),
  });

  cleanup.start();
  await entered.promise;
  await vi.advanceTimersByTimeAsync(3600000);
  expect(limits).toEqual([100]);
  const concurrent = cleanup.sweep();
  let stopped = false;
  const stopping = cleanup.stop().then(() => {
    stopped = true;
  });

  await Promise.resolve();
  expect(stopped).toBe(false);
  held.resolve(100);
  expect(await concurrent).toBe(100);
  await stopping;
  expect(stopped).toBe(true);
  expect(limits).toEqual([100, 100]);
  await vi.advanceTimersByTimeAsync(7200000);
  expect(limits).toEqual([100, 100]);
});

it('logs a safe failure code and retries at the next hourly interval', async () => {
  vi.useFakeTimers();
  const { createSearchCleanup } = await import('../../src/search/search-cleanup');
  const entries: string[] = [];
  const failed = deferred<undefined>();
  let calls = 0;
  const cleanup = createSearchCleanup({
    repository: {
      sweep() {
        calls++;

        return calls === 1
          ? Promise.reject(new Error('secret-database-password'))
          : Promise.resolve(0);
      },
    },
    logger: pino(
      { level: 'info' },
      {
        write(text) {
          entries.push(text);
          failed.resolve(undefined);
        },
      },
    ),
  });

  cleanup.start();
  await failed.promise;
  expect(entries.join('')).toContain('SEARCH_CLEANUP_FAILED');
  expect(entries.join('')).not.toContain('secret-database-password');
  await vi.advanceTimersByTimeAsync(3599999);
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(calls).toBe(2);
  await cleanup.stop();
});
