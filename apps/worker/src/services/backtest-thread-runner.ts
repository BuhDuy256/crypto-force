import { Worker } from 'node:worker_threads';
import type {
  EngineBacktestConfig,
  EngineBacktestOutput,
  EngineCandle,
  EngineNewsSentimentItem,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';

/** Maximum run duration for one Backtest run (BT-81). */
export const DEFAULT_RUN_TIMEOUT_MS = 600_000;

/** Grace period before a stalled worker is terminated after a cancel request (ADR-018). */
export const DEFAULT_FORCE_TERMINATE_MS = 25_000;

export interface StartBacktestThreadParams {
  definition: ExecutableStrategyDefinition;
  config: EngineBacktestConfig;
  candles: EngineCandle[];
  newsItems?: readonly EngineNewsSentimentItem[];
  onProgress: (percent: number) => void;
  timeoutMs?: number;
  forceTerminateMs?: number;
  workerEntryUrl?: URL;
}

export type BacktestThreadOutcome =
  | { status: 'completed'; output: EngineBacktestOutput; workerThreadMs: number }
  | { status: 'cancelled'; forced: boolean; workerThreadMs: number }
  | { status: 'failed'; code: string; message: string; workerThreadMs: number };

export interface BacktestThreadHandle {
  result: Promise<BacktestThreadOutcome>;
  requestCancel: () => void;
}

export interface BacktestThreadPool {
  run: (params: StartBacktestThreadParams) => BacktestThreadHandle;
  close: () => Promise<void>;
}

interface BacktestWorkerData {
  definition: ExecutableStrategyDefinition;
  config: EngineBacktestConfig;
  candles?: EngineCandle[];
  newsItems?: readonly EngineNewsSentimentItem[];
  packedCandles?: Float64Array;
  cancelBuffer: SharedArrayBuffer;
}

const FIELDS_PER_CANDLE = 7;

function packCandlesShared(candles: readonly EngineCandle[]): Float64Array {
  const buffer = new SharedArrayBuffer(
    candles.length * FIELDS_PER_CANDLE * Float64Array.BYTES_PER_ELEMENT,
  );
  const view = new Float64Array(buffer);

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];

    if (!candle) continue;
    const offset = index * FIELDS_PER_CANDLE;

    view[offset] = candle.openTime;
    view[offset + 1] = candle.open;
    view[offset + 2] = candle.high;
    view[offset + 3] = candle.low;
    view[offset + 4] = candle.close;
    view[offset + 5] = candle.volume;
    view[offset + 6] = candle.isClosed ? 1 : 0;
  }

  return view;
}

type WorkerMessage =
  | { type: 'progress'; progressPercent: number }
  | { type: 'completed'; output: EngineBacktestOutput }
  | { type: 'cancelled' }
  | { type: 'failed'; code: string; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseWorkerMessage(value: unknown): WorkerMessage | null {
  if (!isRecord(value)) {
    return null;
  }

  switch (value.type) {
    case 'progress':
      return typeof value.progressPercent === 'number'
        ? { type: 'progress', progressPercent: value.progressPercent }
        : null;
    case 'completed':
      return isRecord(value.output)
        ? { type: 'completed', output: value.output as EngineBacktestOutput }
        : null;
    case 'cancelled':
      return { type: 'cancelled' };
    case 'failed':
      return typeof value.code === 'string' && typeof value.message === 'string'
        ? { type: 'failed', code: value.code, message: value.message }
        : null;
    default:
      return null;
  }
}

function defaultWorkerEntryUrl(): URL {
  const moduleUrl = new URL(import.meta.url);
  const isSource = moduleUrl.pathname.endsWith('.ts');
  const marker = isSource ? '/src/' : '/dist/';
  const entryFile = isSource ? 'backtest-worker-thread.ts' : 'backtest-worker-thread.js';
  const markerIndex = moduleUrl.pathname.lastIndexOf(marker);

  // The bundler can inline this module into any chunk under `dist/`, so resolve the
  // worker entry from the build root instead of from this module's own directory.
  if (markerIndex === -1) {
    return new URL(`./${entryFile}`, moduleUrl);
  }

  const appRoot = moduleUrl.pathname.slice(0, markerIndex + marker.length);

  return new URL(`${appRoot}services/${entryFile}`, moduleUrl);
}

export function startBacktestThread(params: StartBacktestThreadParams): BacktestThreadHandle {
  const timeoutMs = params.timeoutMs ?? DEFAULT_RUN_TIMEOUT_MS;
  const forceTerminateMs = params.forceTerminateMs ?? DEFAULT_FORCE_TERMINATE_MS;
  const entryUrl = params.workerEntryUrl ?? defaultWorkerEntryUrl();

  const cancelBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  const cancelFlag = new Int32Array(cancelBuffer);
  const workerData: BacktestWorkerData = {
    definition: params.definition,
    config: params.config,
    candles: params.candles,
    ...(params.newsItems ? { newsItems: params.newsItems } : {}),
    cancelBuffer,
  };

  const worker = new Worker(entryUrl, {
    workerData,
    // Node strips types natively, but the workspace packages export TypeScript source.
    // tsx registers the loader that resolves those imports from a worker thread too.
    ...(entryUrl.pathname.endsWith('.ts') ? { execArgv: ['--import', 'tsx'] } : {}),
  });

  const startedAt = performance.now();
  let settled = false;
  let runTimedOut = false;
  let cancellationRequested = false;
  let forcedTermination = false;
  let completedOutput: EngineBacktestOutput | null = null;
  let workerFailure: { code: string; message: string } | null = null;
  let workerCancelled = false;
  let workerError: Error | null = null;
  let runTimeout: ReturnType<typeof setTimeout> | null = null;
  let forceTerminateTimeout: ReturnType<typeof setTimeout> | null = null;

  let resolveResult: (outcome: BacktestThreadOutcome) => void = () => {};
  const result = new Promise<BacktestThreadOutcome>((resolve) => {
    resolveResult = resolve;
  });

  const clearTimers = (): void => {
    if (runTimeout !== null) {
      clearTimeout(runTimeout);
      runTimeout = null;
    }

    if (forceTerminateTimeout !== null) {
      clearTimeout(forceTerminateTimeout);
      forceTerminateTimeout = null;
    }
  };

  const finish = (outcome: BacktestThreadOutcome): void => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimers();
    resolveResult(outcome);
  };

  runTimeout = setTimeout(() => {
    if (settled) {
      return;
    }
    runTimedOut = true;
    Atomics.store(cancelFlag, 0, 1);
    void worker.terminate();
  }, timeoutMs);

  const requestCancel = (): void => {
    if (settled || cancellationRequested || runTimedOut) {
      return;
    }
    cancellationRequested = true;
    Atomics.store(cancelFlag, 0, 1);
    forceTerminateTimeout = setTimeout(() => {
      if (settled) {
        return;
      }
      forcedTermination = true;
      void worker.terminate();
    }, forceTerminateMs);
  };

  worker.on('message', (message: unknown) => {
    if (settled) {
      return;
    }
    const parsed = parseWorkerMessage(message);

    if (!parsed) {
      return;
    }

    switch (parsed.type) {
      case 'progress':
        params.onProgress(parsed.progressPercent);
        break;
      case 'completed':
        completedOutput = parsed.output;
        break;
      case 'cancelled':
        workerCancelled = true;
        break;
      case 'failed':
        workerFailure = { code: parsed.code, message: parsed.message };
        break;
      default:
        break;
    }
  });

  worker.on('error', (error: Error) => {
    workerError = error;
  });

  worker.on('exit', () => {
    if (settled) {
      return;
    }
    const workerThreadMs = Math.round(performance.now() - startedAt);

    if (completedOutput !== null) {
      finish({ status: 'completed', output: completedOutput, workerThreadMs });

      return;
    }

    if (workerFailure !== null) {
      finish({
        status: 'failed',
        code: workerFailure.code,
        message: workerFailure.message,
        workerThreadMs,
      });

      return;
    }

    if (runTimedOut) {
      finish({
        status: 'failed',
        code: 'BACKTEST_TIMEOUT',
        message: `Backtest run exceeded the ${timeoutMs} ms run timeout.`,
        workerThreadMs,
      });

      return;
    }

    if (workerError !== null) {
      finish({
        status: 'failed',
        code: 'WORKER_EXITED',
        message: workerError.message,
        workerThreadMs,
      });

      return;
    }

    if (workerCancelled || cancellationRequested) {
      finish({ status: 'cancelled', forced: forcedTermination, workerThreadMs });

      return;
    }

    finish({
      status: 'failed',
      code: 'WORKER_EXITED',
      message: 'Backtest worker exited before it reported a result.',
      workerThreadMs,
    });
  });

  return { result, requestCancel };
}

function spawnPoolWorker(entryUrl: URL): Worker {
  return new Worker(entryUrl, {
    ...(entryUrl.pathname.endsWith('.ts') ? { execArgv: ['--import', 'tsx'] } : {}),
  });
}

export function createBacktestThreadPool({
  size,
  workerEntryUrl,
}: {
  size: number;
  workerEntryUrl?: URL;
}): BacktestThreadPool {
  const poolSize = Math.max(1, Math.floor(size));
  const entryUrl = workerEntryUrl ?? defaultWorkerEntryUrl();
  const idleWorkers: Worker[] = [];
  const activeWorkers = new Set<Worker>();
  let closed = false;

  for (let index = 0; index < poolSize; index += 1) {
    idleWorkers.push(spawnPoolWorker(entryUrl));
  }

  function replenishIdle(): void {
    if (closed) return;

    while (idleWorkers.length + activeWorkers.size < poolSize) {
      idleWorkers.push(spawnPoolWorker(entryUrl));
    }
  }

  function run(params: StartBacktestThreadParams): BacktestThreadHandle {
    if (params.workerEntryUrl !== undefined || closed) {
      return startBacktestThread(params);
    }

    const timeoutMs = params.timeoutMs ?? DEFAULT_RUN_TIMEOUT_MS;
    const forceTerminateMs = params.forceTerminateMs ?? DEFAULT_FORCE_TERMINATE_MS;
    const cancelBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
    const cancelFlag = new Int32Array(cancelBuffer);
    const worker = idleWorkers.pop() ?? spawnPoolWorker(entryUrl);

    activeWorkers.add(worker);

    const startedAt = performance.now();
    let settled = false;
    let runTimedOut = false;
    let cancellationRequested = false;
    let forcedTermination = false;
    let workerError: Error | null = null;
    let runTimeout: ReturnType<typeof setTimeout> | null = null;
    let forceTerminateTimeout: ReturnType<typeof setTimeout> | null = null;

    let resolveResult: (outcome: BacktestThreadOutcome) => void = () => {};
    const result = new Promise<BacktestThreadOutcome>((resolve) => {
      resolveResult = resolve;
    });

    const clearTimers = (): void => {
      if (runTimeout !== null) {
        clearTimeout(runTimeout);
        runTimeout = null;
      }

      if (forceTerminateTimeout !== null) {
        clearTimeout(forceTerminateTimeout);
        forceTerminateTimeout = null;
      }
    };

    const cleanupListeners = (): void => {
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    };

    const finish = (outcome: BacktestThreadOutcome, reusable: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimers();
      cleanupListeners();
      activeWorkers.delete(worker);

      if (reusable && !closed && idleWorkers.length < poolSize) {
        idleWorkers.push(worker);
      } else {
        void worker.terminate();
        replenishIdle();
      }
      resolveResult(outcome);
    };

    const onMessage = (message: unknown): void => {
      if (settled) return;
      const parsed = parseWorkerMessage(message);

      if (!parsed) return;
      const workerThreadMs = Math.round(performance.now() - startedAt);

      switch (parsed.type) {
        case 'progress':
          params.onProgress(parsed.progressPercent);
          break;
        case 'completed':
          finish({ status: 'completed', output: parsed.output, workerThreadMs }, true);
          break;
        case 'cancelled':
          finish({ status: 'cancelled', forced: false, workerThreadMs }, true);
          break;
        case 'failed':
          finish(
            { status: 'failed', code: parsed.code, message: parsed.message, workerThreadMs },
            true,
          );
          break;
        default:
          break;
      }
    };

    const onError = (error: Error): void => {
      workerError = error;
    };

    const onExit = (): void => {
      if (settled) return;
      const workerThreadMs = Math.round(performance.now() - startedAt);

      if (runTimedOut) {
        finish(
          {
            status: 'failed',
            code: 'BACKTEST_TIMEOUT',
            message: `Backtest run exceeded the ${timeoutMs} ms run timeout.`,
            workerThreadMs,
          },
          false,
        );

        return;
      }

      if (workerError !== null) {
        finish(
          { status: 'failed', code: 'WORKER_EXITED', message: workerError.message, workerThreadMs },
          false,
        );

        return;
      }

      if (cancellationRequested) {
        finish({ status: 'cancelled', forced: forcedTermination, workerThreadMs }, false);

        return;
      }
      finish(
        {
          status: 'failed',
          code: 'WORKER_EXITED',
          message: 'Backtest worker exited before it reported a result.',
          workerThreadMs,
        },
        false,
      );
    };

    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', onExit);

    runTimeout = setTimeout(() => {
      if (settled) return;
      runTimedOut = true;
      Atomics.store(cancelFlag, 0, 1);
      void worker.terminate();
    }, timeoutMs);

    const requestCancel = (): void => {
      if (settled || cancellationRequested || runTimedOut) return;
      cancellationRequested = true;
      Atomics.store(cancelFlag, 0, 1);
      forceTerminateTimeout = setTimeout(() => {
        if (settled) return;
        forcedTermination = true;
        void worker.terminate();
      }, forceTerminateMs);
    };

    const payload: BacktestWorkerData = {
      definition: params.definition,
      config: params.config,
      packedCandles: packCandlesShared(params.candles),
      ...(params.newsItems ? { newsItems: params.newsItems } : {}),
      cancelBuffer,
    };

    worker.postMessage(payload);

    return { result, requestCancel };
  }

  async function close(): Promise<void> {
    closed = true;
    const workers = [...idleWorkers.splice(0, idleWorkers.length), ...activeWorkers];

    activeWorkers.clear();
    await Promise.all(workers.map((worker) => worker.terminate()));
  }

  return { run, close };
}
