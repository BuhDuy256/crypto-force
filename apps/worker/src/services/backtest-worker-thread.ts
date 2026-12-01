import { parentPort, workerData } from 'node:worker_threads';
import { BacktestEngineError, runBacktest } from '@crypto-force/engine';
import type {
  EngineBacktestConfig,
  EngineCandle,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';

interface BacktestWorkerData {
  definition: ExecutableStrategyDefinition;
  config: EngineBacktestConfig;
  candles: EngineCandle[];
  cancelBuffer: SharedArrayBuffer;
}

if (!parentPort) {
  throw new Error('The backtest worker entry must run inside a worker thread.');
}

const port = parentPort;
const { definition, config, candles, cancelBuffer } = workerData as BacktestWorkerData;
const cancelFlag = new Int32Array(cancelBuffer);

try {
  const output = runBacktest(
    { candles, strategy: definition, config },
    {
      shouldCancel: () => Atomics.load(cancelFlag, 0) === 1,
      onProgress: (progressPercent) => {
        port.postMessage({ type: 'progress', progressPercent });
      },
    },
  );

  port.postMessage({ type: 'completed', output });
} catch (error) {
  if (error instanceof BacktestEngineError && error.code === 'CANCELLED') {
    port.postMessage({ type: 'cancelled' });
  } else {
    port.postMessage({
      type: 'failed',
      code: error instanceof BacktestEngineError ? error.code : 'ENGINE_ERROR',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
