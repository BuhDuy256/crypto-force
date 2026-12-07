import { Worker } from 'node:worker_threads';
import type { EngineCandle, EngineNewsSentimentItem } from '@crypto-force/shared';

export type SearchThreadOutcome =
  | {
      kind: 'success';
      metrics: {
        score: number;
        netReturnPercent: number;
        maxDrawdownPercent: number;
        winRatePercent: number;
        totalTrades: number;
        profitFactor: number | null;
        sharpeRatio: number | null;
      };
    }
  | { kind: 'failure'; code: string; message: string }
  | { kind: 'timeout' }
  | { kind: 'cancelled' };
export type SearchThreadStopProof = 'thread_idle' | 'thread_terminated';

interface SearchThreadTask {
  artifactPath: string;
  definition: unknown;
  config: unknown;
  candles: Float64Array;
  newsItems?: readonly EngineNewsSentimentItem[] | undefined;
  timeoutMs: number;
}

interface SearchThreadRun {
  result: Promise<{ outcome: SearchThreadOutcome; stopProof: SearchThreadStopProof }>;
  cancel(): void;
}

export interface SearchThreadTimers {
  set(ms: number, callback: () => void): () => void;
}
export interface SearchThreadPool {
  run(task: SearchThreadTask): SearchThreadRun;
  stopAll(): Promise<void>;
  close(): Promise<void>;
  busyCount(): number;
}
const SEARCH_FORCE_TERMINATE_MS = 5_000;

type RunResult = { outcome: SearchThreadOutcome; stopProof: SearchThreadStopProof };

interface PendingRun {
  id: number;
  task: SearchThreadTask;
  resolve(result: RunResult): void;
  cancelFlag: Int32Array;
  outcome?: SearchThreadOutcome;
  clearTimeout?: () => void;
  clearForce?: () => void;
  settled: boolean;
}

interface Slot {
  worker: Worker;
  run?: PendingRun;
  teardown?: Promise<void>;
}

export function packSearchCandles(candles: readonly EngineCandle[]): Float64Array {
  const packed = new Float64Array(
    new SharedArrayBuffer(candles.length * 6 * Float64Array.BYTES_PER_ELEMENT),
  );

  candles.forEach((candle, index) => {
    packed.set(
      [candle.openTime, candle.open, candle.high, candle.low, candle.close, candle.volume],
      index * 6,
    );
  });

  return packed;
}

function defaultWorkerEntryUrl(): URL {
  const moduleUrl = new URL(import.meta.url);
  const isSource = moduleUrl.pathname.endsWith('.ts');
  const marker = isSource ? '/src/' : '/dist/';
  const entry = `search-worker-thread.${isSource ? 'ts' : 'js'}`;
  const markerIndex = moduleUrl.pathname.lastIndexOf(marker);

  if (markerIndex === -1) return new URL(`./${entry}`, moduleUrl);
  const appRoot = moduleUrl.pathname.slice(0, markerIndex + marker.length);

  return new URL(`${appRoot}search/${entry}`, moduleUrl);
}

export function createSearchThreadPool(options: {
  size: number;
  workerEntryUrl?: URL;
  timers?: SearchThreadTimers;
}): SearchThreadPool {
  if (!Number.isSafeInteger(options.size) || options.size < 1)
    throw new Error('The Search pool size must be a positive integer.');
  const entry = options.workerEntryUrl ?? defaultWorkerEntryUrl();
  const timers = options.timers ?? {
    set(ms, callback) {
      const handle = setTimeout(callback, ms);

      return () => {
        clearTimeout(handle);
      };
    },
  };
  const slots = new Set<Slot>();
  const queue: PendingRun[] = [];
  let nextId = 0;
  let closed = false;
  let stopping: Promise<void> | undefined;

  function finish(
    run: PendingRun,
    outcome: SearchThreadOutcome,
    stopProof: SearchThreadStopProof,
  ): void {
    if (run.settled) return;
    run.settled = true;
    run.clearTimeout?.();
    run.clearForce?.();
    run.resolve({ outcome, stopProof });
  }

  function teardown(slot: Slot, outcome: SearchThreadOutcome): Promise<void> {
    if (slot.teardown) return slot.teardown;
    const run = slot.run;

    run?.clearTimeout?.();
    run?.clearForce?.();
    slot.teardown = (async () => {
      await slot.worker.terminate();
      slots.delete(slot);
      delete slot.run;

      if (run) finish(run, run.outcome ?? outcome, 'thread_terminated');
      dispatch();
    })();

    return slot.teardown;
  }

  function spawn(): Slot {
    const slot: Slot = {
      worker: new Worker(
        entry,
        entry.pathname.endsWith('.ts') ? { execArgv: ['--import', 'tsx'] } : {},
      ),
    };

    slots.add(slot);
    slot.worker.on('message', (message: { taskId: number; result: SearchThreadOutcome }) => {
      const run = slot.run;

      if (!run || slot.teardown || message.taskId !== run.id) return;
      delete slot.run;
      finish(run, run.outcome ?? message.result, 'thread_idle');
      dispatch();
    });
    const crashed = (): void => {
      void teardown(
        slot,
        slot.run?.outcome ?? {
          kind: 'failure',
          code: 'THREAD_CRASHED',
          message: 'The Search thread stopped without a result.',
        },
      );
    };

    slot.worker.on('error', crashed);
    slot.worker.on('exit', crashed);

    return slot;
  }

  function requestStop(run: PendingRun, outcome: SearchThreadOutcome): void {
    if (run.settled || run.outcome) return;
    run.outcome = outcome;
    Atomics.store(run.cancelFlag, 0, 1);
    const index = queue.indexOf(run);

    if (index !== -1) {
      queue.splice(index, 1);
      finish(run, outcome, 'thread_idle');

      return;
    }
    run.clearTimeout?.();
    run.clearForce = timers.set(SEARCH_FORCE_TERMINATE_MS, () => {
      const slot = [...slots].find((item) => item.run === run);

      if (slot) void teardown(slot, outcome);
    });
  }

  function dispatch(): void {
    if (closed || stopping) return;

    while (queue.length > 0) {
      const slot =
        [...slots].find((item) => !item.run && !item.teardown) ??
        (slots.size < options.size ? spawn() : undefined);

      if (!slot) return;
      const run = queue.shift();

      if (!run) return;
      slot.run = run;
      run.clearTimeout = timers.set(run.task.timeoutMs, () => {
        requestStop(run, { kind: 'timeout' });
      });
      slot.worker.postMessage({
        taskId: run.id,
        artifactPath: run.task.artifactPath,
        definition: run.task.definition,
        config: run.task.config,
        candles: run.task.candles,
        ...(run.task.newsItems ? { newsItems: run.task.newsItems } : {}),
        cancelBuffer: run.cancelFlag.buffer,
      });
    }
  }

  async function stopAll(): Promise<void> {
    if (stopping) return stopping;
    stopping = Promise.resolve()
      .then(async () => {
        for (const run of queue.splice(0)) finish(run, { kind: 'cancelled' }, 'thread_idle');
        const busy = [...slots].filter((slot) => slot.run);

        for (const slot of busy) {
          if (slot.run) {
            slot.run.outcome = { kind: 'cancelled' };
            Atomics.store(slot.run.cancelFlag, 0, 1);
          }
        }
        await Promise.all(busy.map((slot) => teardown(slot, { kind: 'cancelled' })));
      })
      .finally(() => {
        stopping = undefined;
        dispatch();
      });

    return stopping;
  }

  return {
    run(task) {
      let resolve!: (result: RunResult) => void;
      const result = new Promise<RunResult>((done) => {
        resolve = done;
      });
      const run: PendingRun = {
        id: ++nextId,
        task,
        resolve,
        cancelFlag: new Int32Array(new SharedArrayBuffer(4)),
        settled: false,
      };

      if (closed || stopping) finish(run, { kind: 'cancelled' }, 'thread_idle');
      else {
        queue.push(run);
        dispatch();
      }

      return {
        result,
        cancel: () => {
          requestStop(run, { kind: 'cancelled' });
        },
      };
    },
    stopAll,
    async close() {
      closed = true;
      await stopAll();
      await Promise.all([...slots].map((slot) => teardown(slot, { kind: 'cancelled' })));
    },
    busyCount: () => [...slots].filter((slot) => slot.run).length,
  };
}
