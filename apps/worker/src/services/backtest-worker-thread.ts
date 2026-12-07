import { parentPort, workerData } from 'node:worker_threads';
import { BacktestEngineError, runBacktest } from '@crypto-force/engine';
import type {
  EngineBacktestConfig,
  EngineCandle,
  EngineNewsSentimentItem,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';
import { downsampleSeries } from './chart-series';

interface BacktestWorkerData {
  definition: ExecutableStrategyDefinition;
  config: EngineBacktestConfig;
  candles?: EngineCandle[];
  newsItems?: readonly EngineNewsSentimentItem[];
  packedCandles?: Float64Array;
  cancelBuffer: SharedArrayBuffer;
}

const FIELDS_PER_CANDLE = 7;

function unpackCandles(packed: Float64Array): EngineCandle[] {
  const count = Math.floor(packed.length / FIELDS_PER_CANDLE);
  const candles: EngineCandle[] = new Array<EngineCandle>(count);

  for (let index = 0; index < count; index += 1) {
    const offset = index * FIELDS_PER_CANDLE;

    candles[index] = {
      openTime: packed[offset] ?? 0,
      open: packed[offset + 1] ?? 0,
      high: packed[offset + 2] ?? 0,
      low: packed[offset + 3] ?? 0,
      close: packed[offset + 4] ?? 0,
      volume: packed[offset + 5] ?? 0,
      isClosed: (packed[offset + 6] ?? 1) === 1,
    };
  }

  return candles;
}

if (!parentPort) {
  throw new Error('The backtest worker entry must run inside a worker thread.');
}

const port = parentPort;

function executeBacktest(data: BacktestWorkerData): void {
  const { definition, config, cancelBuffer } = data;
  const candles =
    data.packedCandles !== undefined ? unpackCandles(data.packedCandles) : (data.candles ?? []);
  const cancelFlag = new Int32Array(cancelBuffer);

  try {
    const output = runBacktest(
      {
        candles,
        strategy: definition,
        config,
        ...(data.newsItems ? { newsItems: data.newsItems } : {}),
      },
      {
        shouldCancel: () => Atomics.load(cancelFlag, 0) === 1,
        onProgress: (progressPercent) => {
          port.postMessage({ type: 'progress', progressPercent });
        },
      },
    );

    port.postMessage({
      type: 'completed',
      output: {
        ...output,
        equityCurve: downsampleSeries(output.equityCurve),
      },
    });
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
}

if (workerData !== null && workerData !== undefined) {
  executeBacktest(workerData as BacktestWorkerData);
} else {
  port.on('message', (message: BacktestWorkerData) => {
    executeBacktest(message);
  });
}
