import { Worker } from 'node:worker_threads';
import type {
  EngineBacktestConfig,
  EngineBacktestOutput,
  EngineCandle,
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

interface BacktestWorkerData {
  definition: ExecutableStrategyDefinition;
  config: EngineBacktestConfig;
  candles: EngineCandle[];
  cancelBuffer: SharedArrayBuffer;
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
