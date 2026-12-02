// Behaviour of the Backtest worker-thread runner and warm thread pool: it executes the pure
// engine in a `worker_threads` worker, forwards monotonic progress, stops cooperatively through a
// `SharedArrayBuffer` flag when a cancel request arrives during the run, keeps a result that
// finished before the cancel takes effect, fails a run with `BACKTEST_TIMEOUT` after the run
// timeout, and replaces timed-out workers inside `createBacktestThreadPool`.
// The tests run real Node worker threads. The timeout, forced-termination, pool-timeout, and
// crash tests replace the worker entry with an injected data URL that never posts a result, so no
// test calls Binance or PostgreSQL. Breaking `runTimeout` or `replenishIdle` makes those injected
// double tests fail. The reports record the fault evidence.
//
// How these tests run: `pnpm --filter @crypto-force/worker test -- test/services/backtest-thread-runner.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-27-worker-thread-engine-runner.md`,
// Backtest rules BT-81, BT-83, BT-84, BT-85, BT-86, BT-97 and BT-98 in `docs/UCs/backtest.md`,
// and ADR-018 in `docs/architecture/30-decisions.md`. Mutation evidence is in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-27-worker-thread-engine-runner.md`.
import type {
  EngineBacktestConfig,
  EngineCandle,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import {
  createBacktestThreadPool,
  startBacktestThread,
} from '../../src/services/backtest-thread-runner';

const STEP_MS = 60_000;
const START_TIME_MS = Date.parse('2025-01-01T00:00:00.000Z');

const CONFIG: EngineBacktestConfig = {
  pair: 'BTCUSDT',
  timeframe: '1m',
  capitalUsd: 10_000,
  feePercent: 0.1,
  slippageBps: 5,
  warmupCount: 20,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

const DEFINITION: ExecutableStrategyDefinition = {
  kind: 'ma_crossover',
  maType: 'ema',
  fastPeriod: 5,
  slowPeriod: 15,
  signalMode: 'crossover',
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 5,
};

function syntheticCandles(count: number): EngineCandle[] {
  const candles: EngineCandle[] = [];
  let previousClose = 100;

  for (let index = 0; index < count; index += 1) {
    const open = previousClose;
    const close = 100 + Math.sin(index / 8) * 5 + (index % 17) * 0.1;
    const high = Math.max(open, close) + 0.5;
    const low = Math.min(open, close) - 0.5;
    candles.push({
      openTime: START_TIME_MS + index * STEP_MS,
      open,
      high,
      low,
      close,
      volume: 1,
      isClosed: true,
    });
    previousClose = close;
  }

  return candles;
}

function run(
  overrides: Partial<{
    definition: ExecutableStrategyDefinition;
    candles: EngineCandle[];
    timeoutMs: number;
    forceTerminateMs: number;
    workerEntryUrl: URL;
    onProgress: (percent: number) => void;
  }> = {},
) {
  return startBacktestThread({
    definition: overrides.definition ?? DEFINITION,
    config: CONFIG,
    candles: overrides.candles ?? syntheticCandles(600),
    onProgress: overrides.onProgress ?? (() => {}),
    ...(overrides.timeoutMs === undefined ? {} : { timeoutMs: overrides.timeoutMs }),
    ...(overrides.forceTerminateMs === undefined
      ? {}
      : { forceTerminateMs: overrides.forceTerminateMs }),
    ...(overrides.workerEntryUrl === undefined ? {} : { workerEntryUrl: overrides.workerEntryUrl }),
  });
}

describe('startBacktestThread', () => {
  it('completes the engine run in a worker thread and reports monotonic progress', async () => {
    const progress: number[] = [];
    const handle = run({ onProgress: (percent) => progress.push(percent) });

    const outcome = await handle.result;

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') {
      return;
    }
    expect(outcome.output.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(outcome.output.candleCount).toBe(580);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress).toStrictEqual(progress.toSorted((left, right) => left - right));
    expect(progress.at(-1)).toBe(100);
    expect(outcome.workerThreadMs).toBeGreaterThan(0);
  }, 15_000);

  it('stops a large run cooperatively after the first progress message', async () => {
    const progress: number[] = [];
    let signalFirstProgress: (() => void) | undefined;
    const firstProgress = new Promise<void>((resolve) => {
      signalFirstProgress = resolve;
    });
    const handle = run({
      candles: syntheticCandles(200_000),
      onProgress: (percent) => {
        progress.push(percent);
        signalFirstProgress?.();
      },
    });

    await firstProgress;
    handle.requestCancel();
    const outcome = await handle.result;

    expect(progress.length).toBeGreaterThan(0);
    expect(progress.at(-1)).toBeLessThan(100);
    expect(outcome.status).toBe('cancelled');
    if (outcome.status !== 'cancelled') {
      return;
    }
    expect(outcome.forced).toBe(false);
    expect(outcome.workerThreadMs).toBeGreaterThan(0);
  }, 15_000);

  it('keeps a completed result when the cancel request arrives after the last progress', async () => {
    let signalLastProgress: (() => void) | undefined;
    const lastProgress = new Promise<void>((resolve) => {
      signalLastProgress = resolve;
    });
    const handle = run({
      onProgress: (percent) => {
        if (percent === 100) {
          signalLastProgress?.();
        }
      },
    });

    await lastProgress;
    handle.requestCancel();
    const outcome = await handle.result;

    expect(outcome.status).toBe('completed');
    if (outcome.status !== 'completed') {
      return;
    }
    expect(outcome.output.candleCount).toBe(580);
  }, 15_000);

  it('reports the engine failure code when the strategy rules are invalid', async () => {
    const invalidDefinition: ExecutableStrategyDefinition = {
      ...DEFINITION,
      fastPeriod: 20,
      slowPeriod: 10,
    };
    const handle = run({ definition: invalidDefinition });

    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    if (outcome.status !== 'failed') {
      return;
    }
    expect(outcome.code).toBe('INVALID_STRATEGY_RULES');
    expect(outcome.message).toContain('The strategy rules are not valid:');
    expect(outcome.workerThreadMs).toBeGreaterThan(0);
  }, 15_000);

  it('reports a worker crash that happens after a cancel request as failed', async () => {
    const crashingEntryUrl = new URL(
      `data:text/javascript,${encodeURIComponent("throw new Error('worker exploded');")}`,
    );
    const handle = run({ workerEntryUrl: crashingEntryUrl });

    handle.requestCancel();
    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    if (outcome.status !== 'failed') {
      return;
    }
    expect(outcome.message).toContain('worker exploded');
  }, 15_000);

  it('force-terminates a worker that ignores the cancellation flag and reports forced true', async () => {
    const slowEntryUrl = new URL(
      `data:text/javascript,${encodeURIComponent('setInterval(() => {}, 1000);')}`,
    );
    const handle = run({ forceTerminateMs: 50, workerEntryUrl: slowEntryUrl });

    handle.requestCancel();
    const outcome = await handle.result;

    expect(outcome.status).toBe('cancelled');
    if (outcome.status !== 'cancelled') {
      return;
    }
    expect(outcome.forced).toBe(true);
    expect(outcome.workerThreadMs).toBeGreaterThanOrEqual(0);
  }, 15_000);

  it('terminates a worker that ignores cancellation and reports BACKTEST_TIMEOUT', async () => {
    const slowEntryUrl = new URL(
      `data:text/javascript,${encodeURIComponent('setInterval(() => {}, 1000);')}`,
    );
    const handle = run({ timeoutMs: 50, workerEntryUrl: slowEntryUrl });

    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    if (outcome.status !== 'failed') {
      return;
    }
    expect(outcome.code).toBe('BACKTEST_TIMEOUT');
    expect(outcome.workerThreadMs).toBeGreaterThanOrEqual(0);
  }, 15_000);
});

function createPool(size: number, workerEntryUrl?: URL) {
  return createBacktestThreadPool({
    size,
    ...(workerEntryUrl === undefined ? {} : { workerEntryUrl }),
  });
}

describe('createBacktestThreadPool', () => {
  it('completes consecutive jobs through the thread pool and closes cleanly', async () => {
    const pool = createPool(2);
    try {
      const first = await pool.run({
        definition: DEFINITION,
        config: CONFIG,
        candles: syntheticCandles(600),
        onProgress: () => {},
      }).result;
      const second = await pool.run({
        definition: DEFINITION,
        config: CONFIG,
        candles: syntheticCandles(600),
        onProgress: () => {},
      }).result;

      expect(first.status).toBe('completed');
      expect(second.status).toBe('completed');
      if (first.status === 'completed' && second.status === 'completed') {
        expect(first.output.candleCount).toBe(580);
        expect(second.output.candleCount).toBe(580);
      }
    } finally {
      await pool.close();
    }
  }, 20_000);

  it('terminates a timed-out pool worker inside the pool and replenishes capacity', async () => {
    const slowThenFastEntryUrl = new URL(
      `data:text/javascript,${encodeURIComponent("import { parentPort } from 'node:worker_threads'; parentPort.on('message', () => { setInterval(() => {}, 1000); });")}`,
    );
    const pool = createPool(1, slowThenFastEntryUrl);
    try {
      const timedOut = await pool.run({
        definition: DEFINITION,
        config: CONFIG,
        candles: syntheticCandles(600),
        onProgress: () => {},
        timeoutMs: 50,
      }).result;

      expect(timedOut.status).toBe('failed');
      if (timedOut.status === 'failed') {
        expect(timedOut.code).toBe('BACKTEST_TIMEOUT');
      }

      const secondTimedOut = await pool.run({
        definition: DEFINITION,
        config: CONFIG,
        candles: syntheticCandles(600),
        onProgress: () => {},
        timeoutMs: 50,
      }).result;

      expect(secondTimedOut.status).toBe('failed');
      if (secondTimedOut.status === 'failed') {
        expect(secondTimedOut.code).toBe('BACKTEST_TIMEOUT');
      }
    } finally {
      await pool.close();
    }
  }, 20_000);
});
