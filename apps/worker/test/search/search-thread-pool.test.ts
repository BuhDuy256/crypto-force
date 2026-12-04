// Tests Search results and stop proofs with real worker threads.
// Manual timers control cancellation. Termination wrappers delay only the proof.
// Fault evidence: early resolution fails the pending-result assertions.
// The direct artifact comparison checks transport, not engine correctness.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-thread-pool.test.ts
// Expected results: Discovery Task 23.
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { EngineCandle, SearchEngineArtifactModule } from '@crypto-force/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultSearchEngineArtifactPath } from '../../src/search/artifact-loader';
import {
  createSearchThreadPool,
  packSearchCandles,
  type SearchThreadPool,
  type SearchThreadTimers,
} from '../../src/search/search-thread-pool';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const artifactPath = defaultSearchEngineArtifactPath();
const candles: EngineCandle[] = Array.from(
  { length: 240 },
  (_, i) => {
    const close = 100 + 10 * Math.sin(i / 5);
    const open = 100 + 10 * Math.sin((i - 1) / 5);

    return {
      openTime: 1767225600000 + i * 3_600_000,
      open,
      high: Math.max(open, close) + 1,
      low: Math.min(open, close) - 1,
      close,
      volume: 10,
      isClosed: true,
    };
  },
  60_000,
);
const definition = {
  kind: 'rsi',
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};
const config = {
  pair: 'BTCUSDT',
  timeframe: '1h',
  capitalUsd: 10000,
  feePercent: 0.1,
  slippageBps: 5,
  warmupCount: 20,
  maxCandles: 500000,
  maxMissingRatio: 0.05,
};

function manualTimers() {
  const pending: Array<() => void> = [];
  const timers: SearchThreadTimers = {
    set: (_ms, callback) => {
      pending.push(callback);

      return () => {
        const i = pending.indexOf(callback);

        if (i >= 0) pending.splice(i, 1);
      };
    },
  };

  return {
    timers,
    fire: () => {
      pending.splice(0).forEach((callback) => {
        callback();
      });
    },
  };
}

const task = (timeoutMs = 600_000) => ({
  artifactPath,
  definition,
  config,
  candles: packSearchCandles(candles),
  timeoutMs,
});
let pool: SearchThreadPool | undefined;

afterEach(async () => {
  await pool?.close();
  pool = undefined;
});

it('packs six numbers for each candle in a shared buffer', () => {
  expect(packSearchCandles(candles.slice(0, 2)).buffer).toBeInstanceOf(SharedArrayBuffer);
  expect(
    Array.from(
      packSearchCandles([
        {
          openTime: 1767229200000,
          open: 100,
          high: 102,
          low: 99,
          close: 101,
          volume: 10,
          isClosed: true,
        },
      ]),
    ),
  ).toEqual([1767229200000, 100, 102, 99, 101, 10]);
}, 60_000);
it('gives the artifact result with an idle-thread proof', async () => {
  pool = createSearchThreadPool({ size: 1 });
  const artifact = (await import(pathToFileURL(artifactPath).href)) as SearchEngineArtifactModule;

  await pool.run(task()).result.then((result) => {
    expect(
      artifact.evaluateSearchCandidate({ definition, config, candles: packSearchCandles(candles) }),
    ).toEqual(result.outcome);
    expect(result.stopProof).toBe('thread_idle');
  });
  expect(pool.busyCount()).toBe(0);
}, 60_000);
it('queues a second task until the only thread is idle', async () => {
  pool = createSearchThreadPool({ size: 1 });
  const first = pool.run(task());
  const second = pool.run(task());

  expect(pool.busyCount()).toBe(1);
  const results = await Promise.all([first.result, second.result]);

  expect(results.map((r) => r.stopProof)).toEqual(['thread_idle', 'thread_idle']);
}, 60_000);
it('terminates a stuck thread after the timeout and the force window', async () => {
  const clock = manualTimers();

  pool = createSearchThreadPool({
    size: 1,
    workerEntryUrl: fixture('stuck-search-thread.mjs'),
    timers: clock.timers,
  });
  const run = pool.run(task());

  clock.fire();
  clock.fire();
  await run.result.then((result) => {
    expect(result).toEqual({
      outcome: { kind: 'timeout' },
      stopProof: 'thread_terminated',
    });
  });
}, 60_000);
it('reports a crashed thread with a terminated-thread proof', async () => {
  pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('crash-search-thread.mjs') });
  expect(await pool.run(task()).result).toEqual({
    outcome: {
      kind: 'failure',
      code: 'THREAD_CRASHED',
      message: 'The Search thread stopped without a result.',
    },
    stopProof: 'thread_terminated',
  });
}, 60_000);
it('does not resolve an error before termination proof', async () => {
  let allow!: () => void;
  let stopped!: () => void;
  const gate = new Promise<void>((r) => {
    allow = r;
  });
  const proof = new Promise<void>((r) => {
    stopped = r;
  });
  const original = Object.getOwnPropertyDescriptor(Worker.prototype, 'terminate')?.value as (
    this: Worker,
  ) => Promise<number>;
  const spy = vi.spyOn(Worker.prototype, 'terminate').mockImplementation(async function (
    this: Worker,
  ) {
    const code = await original.call(this);

    stopped();
    await gate;

    return code;
  });

  try {
    pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('error-search-thread.mjs') });
    let settled = false;
    const done = pool.run(task()).result;

    void done.then(() => {
      settled = true;
    });
    await proof;
    await Promise.resolve();
    expect(settled).toBe(false);
    allow();
    await done.then((result) => {
      expect(result).toMatchObject({ stopProof: 'thread_terminated' });
    });
  } finally {
    allow();
    spy.mockRestore();
  }
}, 60_000);
it('stops all busy threads before stopAll resolves', async () => {
  pool = createSearchThreadPool({ size: 2, workerEntryUrl: fixture('stuck-search-thread.mjs') });
  const runs = [pool.run(task()), pool.run(task())];

  await pool.stopAll();
  expect(pool.busyCount()).toBe(0);
  expect(await Promise.all(runs.map((r) => r.result))).toEqual([
    { outcome: { kind: 'cancelled' }, stopProof: 'thread_terminated' },
    { outcome: { kind: 'cancelled' }, stopProof: 'thread_terminated' },
  ]);
}, 60_000);

it('keeps a timeout result pending until termination resolves', async () => {
  const clock = manualTimers();
  let allow!: () => void;
  let stopped!: () => void;
  const gate = new Promise<void>((resolve) => {
    allow = resolve;
  });
  const proof = new Promise<void>((resolve) => {
    stopped = resolve;
  });
  const original = Object.getOwnPropertyDescriptor(Worker.prototype, 'terminate')?.value as (
    this: Worker,
  ) => Promise<number>;
  const spy = vi.spyOn(Worker.prototype, 'terminate').mockImplementation(async function (
    this: Worker,
  ) {
    const code = await original.call(this);

    stopped();
    await gate;

    return code;
  });

  try {
    pool = createSearchThreadPool({
      size: 1,
      workerEntryUrl: fixture('stuck-search-thread.mjs'),
      timers: clock.timers,
    });
    let settled = false;
    const run = pool.run(task());

    void run.result.then(() => {
      settled = true;
    });
    clock.fire();
    clock.fire();
    await proof;
    await Promise.resolve();
    expect(settled).toBe(false);
    allow();
    await run.result.then((result) => {
      expect(result).toEqual({
        outcome: { kind: 'timeout' },
        stopProof: 'thread_terminated',
      });
    });
  } finally {
    allow();
    spy.mockRestore();
  }
}, 60_000);

it('keeps stopAll pending until busy termination resolves and cancels queued work', async () => {
  let allow!: () => void;
  let stopped!: () => void;
  const gate = new Promise<void>((resolve) => {
    allow = resolve;
  });
  const proof = new Promise<void>((resolve) => {
    stopped = resolve;
  });
  const original = Object.getOwnPropertyDescriptor(Worker.prototype, 'terminate')?.value as (
    this: Worker,
  ) => Promise<number>;
  const spy = vi.spyOn(Worker.prototype, 'terminate').mockImplementation(async function (
    this: Worker,
  ) {
    const code = await original.call(this);

    stopped();
    await gate;

    return code;
  });

  try {
    pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('stuck-search-thread.mjs') });
    const busy = pool.run(task());
    const queued = pool.run(task());
    let settled = false;
    const stop = pool.stopAll().then(() => {
      settled = true;
    });

    await proof;
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(pool.busyCount()).toBe(1);
    await queued.result.then((result) => {
      expect(result).toEqual({
        outcome: { kind: 'cancelled' },
        stopProof: 'thread_idle',
      });
    });
    allow();
    await stop;
    await busy.result.then((result) => {
      expect(result).toEqual({
        outcome: { kind: 'cancelled' },
        stopProof: 'thread_terminated',
      });
    });
    expect(pool.busyCount()).toBe(0);
  } finally {
    allow();
    spy.mockRestore();
  }
}, 60_000);

it('cancels a busy run when stopAll joins an error teardown', async () => {
  let allow!: () => void;
  let stopped!: () => void;
  const gate = new Promise<void>((resolve) => {
    allow = resolve;
  });
  const proof = new Promise<void>((resolve) => {
    stopped = resolve;
  });
  const original = Object.getOwnPropertyDescriptor(Worker.prototype, 'terminate')?.value as (
    this: Worker,
  ) => Promise<number>;
  const spy = vi.spyOn(Worker.prototype, 'terminate').mockImplementation(async function (
    this: Worker,
  ) {
    const code = await original.call(this);

    stopped();
    await gate;

    return code;
  });

  try {
    pool = createSearchThreadPool({ size: 1, workerEntryUrl: fixture('error-search-thread.mjs') });
    const run = pool.run(task());

    await proof;
    const stop = pool.stopAll();

    await Promise.resolve();
    allow();
    await stop;
    await run.result.then((result) => {
      expect(result).toEqual({ outcome: { kind: 'cancelled' }, stopProof: 'thread_terminated' });
    });
  } finally {
    allow();
    spy.mockRestore();
  }
}, 60_000);
