import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { percentiles } from '../market-data/aggregate.mjs';
import {
  BENCHMARK_SEED,
  DEFAULT_START_TIME_MS,
  generateSeededCandles,
} from './candles-fixture.mjs';

const WARMUP_ITERATIONS = 5;
const MEASURED_ITERATIONS = 20;
const COLD_SPAWN_ITERATIONS = 5;
const CANDLE_COUNTS = [50_000, 100_000];
const COLD_SPAWN_STRATEGIES = ['ma_crossover', 'composite_3_block'];
const ACCOUNTING_TOLERANCE = 1e-6;

const BENCHMARK_CONFIG = {
  pair: 'BTCUSDT',
  timeframe: '1m',
  capitalUsd: 10_000,
  feePercent: 0.1,
  slippageBps: 5,
  warmupCount: 0,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

const maCrossoverStrategy = {
  kind: 'ma_crossover',
  maType: 'sma',
  fastPeriod: 20,
  slowPeriod: 50,
  signalMode: 'crossover',
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 4,
};

const rsiStrategy = {
  kind: 'rsi',
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 4,
};

const bollingerBandsStrategy = {
  kind: 'bollinger_bands',
  period: 20,
  stdDevMultiplier: 2,
  mode: 'reversion',
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 4,
};

export const BENCHMARK_STRATEGIES = {
  ma_crossover: maCrossoverStrategy,
  rsi: rsiStrategy,
  bollinger_bands: bollingerBandsStrategy,
  support_resistance: {
    kind: 'support_resistance',
    lookback: 20,
    tolerancePercent: 0.5,
    mode: 'reversion',
    allowShort: true,
    stopLossPercent: 2,
    takeProfitPercent: 4,
  },
  macd: {
    kind: 'macd',
    fastPeriod: 12,
    slowPeriod: 26,
    signalPeriod: 9,
    signalMode: 'crossover',
    allowShort: true,
    stopLossPercent: 2,
    takeProfitPercent: 4,
  },
  rule_set: {
    kind: 'rule_set',
    entryLong: {
      op: 'and',
      conditions: [
        { kind: 'price_ma', maType: 'ema', period: 50, operator: 'above' },
        {
          op: 'or',
          conditions: [
            { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 35 },
            {
              kind: 'bollinger_band',
              period: 20,
              stdDevMultiplier: 2,
              band: 'lower',
              operator: 'below_or_equal',
            },
          ],
        },
      ],
    },
    entryShort: null,
    exitLong: {
      op: 'or',
      conditions: [
        { kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 65 },
        {
          kind: 'bollinger_band',
          period: 20,
          stdDevMultiplier: 2,
          band: 'upper',
          operator: 'above_or_equal',
        },
      ],
    },
    exitShort: null,
    allowShort: false,
    stopLossPercent: 2,
    takeProfitPercent: 4,
  },
  composite_3_block: {
    kind: 'composite',
    voteMethod: 'weighted',
    blocks: [maCrossoverStrategy, rsiStrategy, bollingerBandsStrategy],
    weights: [0.4, 0.3, 0.3],
    stopLossPercent: 2,
    takeProfitPercent: 4,
  },
};

export function summarizeSamples({
  durationsMs,
  candleCount,
  summaryHashes,
  accountingDeltas,
  thresholdMs = 1000,
}) {
  const stats = percentiles(durationsMs);
  const minMs = durationsMs.length > 0 ? Math.min(...durationsMs) : null;
  const maxMs = durationsMs.length > 0 ? Math.max(...durationsMs) : null;
  const candlesPerSecP50 =
    stats.p50 !== null && stats.p50 > 0 ? candleCount / (stats.p50 / 1000) : 0;
  const candlesPerSecP95 =
    stats.p95 !== null && stats.p95 > 0 ? candleCount / (stats.p95 / 1000) : 0;
  const deterministic = summaryHashes.length > 0 && new Set(summaryHashes).size === 1;
  const accountingMaxDelta = accountingDeltas.length > 0 ? Math.max(...accountingDeltas) : 0;
  const accountingPassed = accountingMaxDelta <= ACCOUNTING_TOLERANCE;
  const qa18Passed =
    stats.p95 !== null && stats.p95 < thresholdMs && deterministic && accountingPassed;

  return {
    p50Ms: stats.p50,
    p95Ms: stats.p95,
    p99Ms: stats.p99,
    minMs,
    maxMs,
    candlesPerSecP50,
    candlesPerSecP95,
    deterministic,
    accountingMaxDelta,
    accountingPassed,
    qa18Passed,
  };
}

function runWorkerIteration(worker, payload) {
  return new Promise((resolvePromise, rejectPromise) => {
    const onMessage = (message) => {
      if (message.id !== payload.id) return;
      cleanup();
      resolvePromise(message);
    };
    const onError = (error) => {
      cleanup();
      rejectPromise(error);
    };
    const onExit = (code) => {
      cleanup();
      rejectPromise(new Error(`Worker exited before responding (code ${code}).`));
    };
    const cleanup = () => {
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    };

    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', onExit);
    worker.postMessage(payload);
  });
}

function runColdCompiledWorker(workerPath, { candles, strategy, config }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const cancelBuffer = new SharedArrayBuffer(4);
    const startedAt = performance.now();
    const worker = new Worker(workerPath, {
      execArgv: [],
      workerData: {
        definition: strategy,
        config,
        candles,
        cancelBuffer,
      },
    });

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      worker.terminate().finally(() => fn(value));
    };

    worker.on('message', (message) => {
      if (message.type === 'completed') {
        const durationMs = performance.now() - startedAt;
        finish(resolvePromise, {
          durationMs,
          candleCount: message.output.candleCount,
          tradeCount: message.output.trades.length,
        });
      } else if (message.type === 'failed' || message.type === 'cancelled') {
        finish(
          rejectPromise,
          new Error(`Compiled worker did not complete: ${message.type} ${message.message ?? ''}`),
        );
      }
    });
    worker.on('error', (error) => finish(rejectPromise, error));
    worker.on('exit', (code) => {
      if (!settled) {
        finish(rejectPromise, new Error(`Compiled worker exited early with code ${code}.`));
      }
    });
  });
}

function getGitSha(repoRoot) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
}

async function runCli() {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, '../../../..');
  const evidenceDir = resolve(
    repoRoot,
    'docs/testing/evidence/strategy-backtest/engine-throughput-v1',
  );
  const compiledWorkerPath = resolve(
    repoRoot,
    'apps/worker/dist/services/backtest-worker-thread.js',
  );
  const persistentWorkerUrl = new URL('./engine-worker.mjs', import.meta.url);

  const datasets = Object.fromEntries(
    CANDLE_COUNTS.map((count) => [count, generateSeededCandles({ count })]),
  );

  const worker = new Worker(persistentWorkerUrl, {
    execArgv: process.execArgv,
  });

  const persistentResults = {};
  let engineVersion = null;
  let nextId = 1;

  try {
    for (const candleCount of CANDLE_COUNTS) {
      const candles = datasets[candleCount];
      persistentResults[String(candleCount)] = {};

      for (const [strategyName, strategy] of Object.entries(BENCHMARK_STRATEGIES)) {
        for (let i = 0; i < WARMUP_ITERATIONS; i++) {
          await runWorkerIteration(worker, {
            id: nextId++,
            candles,
            strategy,
            config: BENCHMARK_CONFIG,
          });
        }

        const durationsMs = [];
        const summaryHashes = [];
        const accountingDeltas = [];
        let tradeCount = 0;

        for (let i = 0; i < MEASURED_ITERATIONS; i++) {
          const result = await runWorkerIteration(worker, {
            id: nextId++,
            candles,
            strategy,
            config: BENCHMARK_CONFIG,
          });
          durationsMs.push(result.durationMs);
          summaryHashes.push(result.summaryHash);
          accountingDeltas.push(result.accountingMaxDelta);
          tradeCount = result.tradeCount;
          engineVersion = result.engineVersion;
        }

        const stats = summarizeSamples({
          durationsMs,
          candleCount,
          summaryHashes,
          accountingDeltas,
        });

        persistentResults[String(candleCount)][strategyName] = {
          candleCount,
          tradeCount,
          summaryHash: summaryHashes[0],
          ...stats,
          samplesMs: durationsMs,
        };
      }
    }
  } finally {
    await worker.terminate();
  }

  const coldSpawnOverhead = {};
  const candles100k = datasets[100_000];
  for (const strategyName of COLD_SPAWN_STRATEGIES) {
    const durationsMs = [];
    let tradeCount = 0;
    for (let i = 0; i < COLD_SPAWN_ITERATIONS; i++) {
      const result = await runColdCompiledWorker(compiledWorkerPath, {
        candles: candles100k,
        strategy: BENCHMARK_STRATEGIES[strategyName],
        config: BENCHMARK_CONFIG,
      });
      durationsMs.push(result.durationMs);
      tradeCount = result.tradeCount;
    }
    const stats = percentiles(durationsMs);
    const warmP50Ms = persistentResults['100000'][strategyName].p50Ms;
    const warmP95Ms = persistentResults['100000'][strategyName].p95Ms;
    coldSpawnOverhead[strategyName] = {
      candleCount: 100_000,
      iterations: COLD_SPAWN_ITERATIONS,
      tradeCount,
      p50Ms: stats.p50,
      p95Ms: stats.p95,
      p99Ms: stats.p99,
      minMs: Math.min(...durationsMs),
      maxMs: Math.max(...durationsMs),
      estimatedSpawnOverheadP50Ms: stats.p50 - warmP50Ms,
      estimatedSpawnOverheadP95Ms: stats.p95 - warmP95Ms,
      samplesMs: durationsMs,
    };
  }

  const cpus = os.cpus();
  const manifest = {
    benchmark: 'engine-throughput-v1',
    qualityAttribute: 'QA-18',
    recordedAtUtc: new Date().toISOString(),
    gitSha: getGitSha(repoRoot),
    engineVersion,
    environment: {
      osPlatform: os.platform(),
      osRelease: os.release(),
      osArch: os.arch(),
      cpuModel: cpus[0]?.model ?? 'unknown',
      logicalCores: cpus.length,
      totalRamBytes: os.totalmem(),
      nodeVersion: process.version,
    },
    fixture: {
      seed: BENCHMARK_SEED,
      startTimeMs: DEFAULT_START_TIME_MS,
      timeframeMs: 60_000,
      basePrice: 50_000,
      candleCounts: CANDLE_COUNTS,
    },
    iterations: {
      warmup: WARMUP_ITERATIONS,
      measured: MEASURED_ITERATIONS,
      coldSpawn: COLD_SPAWN_ITERATIONS,
    },
    config: BENCHMARK_CONFIG,
    strategies: Object.keys(BENCHMARK_STRATEGIES),
    coldSpawnStrategies: COLD_SPAWN_STRATEGIES,
  };

  const all100kPassed = Object.values(persistentResults['100000']).every(
    (entry) => entry.qa18Passed,
  );
  const summary = {
    benchmark: 'engine-throughput-v1',
    qualityAttribute: 'QA-18',
    engineVersion,
    thresholdMs: 1000,
    accountingTolerance: ACCOUNTING_TOLERANCE,
    qa18All100kPassed: all100kPassed,
    persistentWorker: persistentResults,
    coldCompiledWorker100k: coldSpawnOverhead,
  };

  if (!existsSync(evidenceDir)) {
    mkdirSync(evidenceDir, { recursive: true });
  }
  writeFileSync(resolve(evidenceDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(resolve(evidenceDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

  console.log(
    JSON.stringify(
      {
        evidenceDir,
        qa18All100kPassed: all100kPassed,
        results100k: Object.fromEntries(
          Object.entries(persistentResults['100000']).map(([name, entry]) => [
            name,
            {
              p50Ms: Number(entry.p50Ms.toFixed(2)),
              p95Ms: Number(entry.p95Ms.toFixed(2)),
              candlesPerSecP95: Math.round(entry.candlesPerSecP95),
              tradeCount: entry.tradeCount,
              deterministic: entry.deterministic,
              accountingMaxDelta: entry.accountingMaxDelta,
              qa18Passed: entry.qa18Passed,
            },
          ]),
        ),
        coldCompiledWorker100k: Object.fromEntries(
          Object.entries(coldSpawnOverhead).map(([name, entry]) => [
            name,
            {
              p50Ms: Number(entry.p50Ms.toFixed(2)),
              p95Ms: Number(entry.p95Ms.toFixed(2)),
              estimatedSpawnOverheadP50Ms: Number(entry.estimatedSpawnOverheadP50Ms.toFixed(2)),
            },
          ]),
        ),
      },
      null,
      2,
    ),
  );

  if (!all100kPassed) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli();
}
