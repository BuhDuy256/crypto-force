import { openSearchStream } from '../../../../packages/engine/dist/search-engine-artifact.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { generateSeededCandles } from '../strategy-backtest/candles-fixture.mjs';

export function percentile(values, p) {
  if (
    values.length === 0 ||
    values.some((value) => !Number.isFinite(value)) ||
    !Number.isFinite(p) ||
    p <= 0 ||
    p > 100
  ) {
    throw new RangeError(
      'Percentiles require finite samples and a percentile above zero through 100.',
    );
  }
  const sorted = [...values].sort((left, right) => left - right);

  return sorted[Math.ceil((p / 100) * sorted.length) - 1];
}

export function buildDiscoveryBenchmarkCandidates(seed) {
  const blocks = [
    {
      kind: 'ma_crossover',
      parameters: {
        fastPeriod: [20],
        slowPeriod: [50],
        maType: ['sma'],
        signalMode: ['crossover'],
      },
    },
    { kind: 'rsi', parameters: { period: [14], oversold: [30], overbought: [70] } },
    {
      kind: 'bollinger_bands',
      parameters: { period: [20], stdDevMultiplier: [2], mode: ['reversion'] },
    },
    {
      kind: 'support_resistance',
      parameters: { lookback: [20], tolerancePercent: [0.5], mode: ['reversion'] },
    },
  ];
  const profiles = [];

  function select(method, selectedBlocks, voteMethod) {
    const stream = openSearchStream({
      configuration: {
        method,
        seed,
        space: {
          blocks: selectedBlocks,
          voteMethods: [voteMethod],
          risk: { allowShort: true, stopLossPercent: 2, takeProfitPercent: 4 },
        },
        stopConditions: { candidates: 10, timeMinutes: null, stagnantRounds: null },
        topK: 10,
      },
    });

    for (let candidate = stream.next(); candidate; candidate = stream.next()) {
      const count =
        candidate.definition.kind === 'composite' ? candidate.definition.blocks.length : 1;

      if (count !== selectedBlocks.length) continue;
      profiles.push({
        name: count === 1 ? selectedBlocks[0].kind : `${method}_${count}_${voteMethod}`,
        generatorId: stream.generatorId,
        generatorVersion: stream.generatorVersion,
        blockCount: count,
        identity: candidate.identity,
        definition: candidate.definition,
        requiredWarmupBars: stream.requiredWarmupBars,
      });

      return;
    }
    throw new Error('The compiled generator did not emit the required profile.');
  }

  for (const block of blocks) select('random', [block], 'majority');
  for (const count of [2, 3, 4]) {
    for (const method of count < 3 ? ['random'] : ['random', 'domain_guided']) {
      for (const vote of ['majority', 'weighted']) select(method, blocks.slice(0, count), vote);
    }
  }

  return profiles;
}

export function evaluateArtifactThroughputGate(results) {
  const qa18Profiles = results.filter((result) => result.blockCount <= 3);
  const qa18UpTo3BlocksPassed =
    qa18Profiles.length > 0 &&
    qa18Profiles.every(
      (result) =>
        Number.isFinite(result.p95Ms) &&
        result.p95Ms < 1000 &&
        result.deterministic &&
        result.failures === 0,
    );
  const integrityPassed =
    results.length > 0 && results.every((result) => result.deterministic && result.failures === 0);

  return {
    passed: qa18UpTo3BlocksPassed && integrityPassed,
    qa18UpTo3BlocksPassed,
    integrityPassed,
  };
}

function runIteration(worker, input) {
  return new Promise((resolveResult, rejectResult) => {
    const onMessage = (message) => {
      if (message.taskId !== input.taskId) return;
      cleanup();
      resolveResult(message);
    };
    const onError = (error) => {
      cleanup();
      rejectResult(error);
    };
    const onExit = (code) => {
      cleanup();
      rejectResult(new Error(`The benchmark thread exited with code ${code}.`));
    };
    const cleanup = () => {
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    };

    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', onExit);
    worker.postMessage(input);
  });
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

async function runCli() {
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const builtArtifactPath = resolve(root, 'packages/engine/dist/search-engine-artifact.mjs');
  const artifactMetadata = JSON.parse(
    await readFile(resolve(root, 'packages/engine/dist/search-engine-artifact.json'), 'utf8'),
  );
  const artifactBytes = await readFile(builtArtifactPath);
  const artifactDigest = createHash('sha256').update(artifactBytes).digest('hex');

  if (
    artifactDigest !== artifactMetadata.digest ||
    artifactBytes.length !== artifactMetadata.byteSize
  ) {
    throw new Error('The Search artifact digest or byte size does not match its metadata.');
  }
  const cacheDirectory = resolve(root, 'node_modules/.cache/discovery-artifact-benchmark');

  await mkdir(cacheDirectory, { recursive: true });
  const artifactPath = resolve(cacheDirectory, `${artifactDigest}.mjs`);

  await writeFile(artifactPath, artifactBytes);
  const seed = 20261206;
  const candleCount = 100_000;
  const warmupIterations = 5;
  const measuredIterations = 20;
  const profiles = buildDiscoveryBenchmarkCandidates(seed);
  const candles = generateSeededCandles({ count: candleCount, seed });
  const packed = new Float64Array(
    new SharedArrayBuffer(candleCount * 6 * Float64Array.BYTES_PER_ELEMENT),
  );

  candles.forEach((candle, index) =>
    packed.set(
      [candle.openTime, candle.open, candle.high, candle.low, candle.close, candle.volume],
      index * 6,
    ),
  );
  const outputArgument = process.argv.find((argument) => argument.startsWith('--output-dir='));
  const evidenceDir = resolve(
    root,
    outputArgument?.slice('--output-dir='.length) ??
      'docs/testing/evidence/discovery/artifact-throughput-v1',
  );
  const manifest = {
    benchmark: 'discovery-artifact-throughput-v1',
    recordedUtc: new Date().toISOString(),
    gitHead: git(root, ['rev-parse', 'HEAD']),
    dirtyPaths: git(root, ['status', '--short']).split(/\r?\n/).filter(Boolean),
    environment: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model,
      logicalCores: os.cpus().length,
      totalRamBytes: os.totalmem(),
      nodeVersion: process.version,
      pnpmVersion: execFileSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --version'], {
        cwd: root,
        encoding: 'utf8',
      }).trim(),
    },
    artifact: {
      ...artifactMetadata,
      path: 'packages/engine/dist/search-engine-artifact.mjs',
      immutableCopy: `node_modules/.cache/discovery-artifact-benchmark/${artifactDigest}.mjs`,
    },
    sourceDiffSha256: createHash('sha256')
      .update(git(root, ['diff', 'HEAD', '--', 'packages/engine', 'packages/shared']))
      .digest('hex'),
    fixture: {
      seed,
      candleCount,
      pair: 'BTCUSDT',
      timeframe: '1m',
      closed: true,
      startTimeMs: candles[0].openTime,
      encoding: ['openTime', 'open', 'high', 'low', 'close', 'volume'],
    },
    iterations: { warmup: warmupIterations, measured: measuredIterations },
    measurement:
      'One persistent thread. Timing surrounds artifact evaluation after import. Message transport and startup are excluded.',
    profiles,
  };
  const worker = new Worker(new URL(import.meta.url), { execArgv: [] });
  const results = [];
  let nextTaskId = 0;

  try {
    for (const profile of profiles) {
      const config = {
        pair: 'BTCUSDT',
        timeframe: '1m',
        capitalUsd: 10_000,
        feePercent: 0.1,
        slippageBps: 5,
        warmupCount: profile.requiredWarmupBars,
        maxCandles: 500_000,
        maxMissingRatio: 0.05,
      };
      const samples = [];
      const warmupFailures = [];

      for (let iteration = 0; iteration < warmupIterations + measuredIterations; iteration += 1) {
        const response = await runIteration(worker, {
          taskId: ++nextTaskId,
          artifactPath,
          definition: profile.definition,
          config,
          candles: packed,
          cancelBuffer: new SharedArrayBuffer(4),
        });

        if (iteration < warmupIterations) {
          if (response.result.kind !== 'success') warmupFailures.push(response.result);
        } else {
          samples.push({
            iteration: iteration - warmupIterations + 1,
            durationMs: response.durationMs,
            result: response.result,
          });
        }
      }
      const successful = samples.filter((sample) => sample.result.kind === 'success');
      const hashes = successful.map((sample) =>
        createHash('sha256').update(JSON.stringify(sample.result.metrics)).digest('hex'),
      );
      const durations = samples.map((sample) => sample.durationMs);
      const p95Ms = percentile(durations, 95);
      const result = {
        name: profile.name,
        generatorId: profile.generatorId,
        blockCount: profile.blockCount,
        p50Ms: percentile(durations, 50),
        p95Ms,
        maxMs: Math.max(...durations),
        candlesPerSecondP95: (candleCount * 1000) / p95Ms,
        deterministic: successful.length === measuredIterations && new Set(hashes).size === 1,
        identicalMetricsPercent:
          successful.length === measuredIterations && new Set(hashes).size === 1 ? 100 : 0,
        failures: measuredIterations - successful.length + warmupFailures.length,
        metrics: successful[0]?.result.metrics ?? null,
        warmupFailures,
        samples,
      };

      results.push(result);
      console.log(
        JSON.stringify({
          profile: result.name,
          p50Ms: result.p50Ms,
          p95Ms,
          deterministic: result.deterministic,
          failures: result.failures,
        }),
      );
    }
  } finally {
    await worker.terminate();
  }
  const artifactDigestAfterRun = createHash('sha256')
    .update(await readFile(builtArtifactPath))
    .digest('hex');
  const artifactUnchanged = artifactDigestAfterRun === artifactDigest;
  const throughputGate = evaluateArtifactThroughputGate(results);
  const gate = {
    ...throughputGate,
    passed: throughputGate.passed && artifactUnchanged,
    artifactUnchanged,
  };
  const summary = {
    benchmark: manifest.benchmark,
    requirementIds: ['QA-18', 'QA-22'],
    artifactDigest,
    artifactDigestAfterRun,
    thresholdMs: 1000,
    ...gate,
    results,
    fourBlockResults: results
      .filter((result) => result.blockCount === 4)
      .map(({ name, p50Ms, p95Ms, maxMs, deterministic, failures }) => ({
        name,
        p50Ms,
        p95Ms,
        maxMs,
        deterministic,
        failures,
      })),
  };

  await mkdir(evidenceDir, { recursive: true });
  await writeFile(resolve(evidenceDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(resolve(evidenceDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ evidenceDir, ...gate }));
  if (!gate.passed) process.exitCode = 1;
}

if (!isMainThread) {
  const artifacts = new Map();

  parentPort.on('message', async (input) => {
    let artifact = artifacts.get(input.artifactPath);

    if (!artifact) {
      artifact = await import(pathToFileURL(input.artifactPath).href);
      artifacts.set(input.artifactPath, artifact);
    }
    const startedAt = performance.now();
    const result = artifact.evaluateSearchCandidate({
      definition: input.definition,
      config: input.config,
      candles: input.candles,
      cancelFlag: new Int32Array(input.cancelBuffer),
    });
    const durationMs = performance.now() - startedAt;

    parentPort.postMessage({ taskId: input.taskId, result, durationMs });
  });
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli();
}
