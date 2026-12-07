/**
 * Verify deterministic artifact bytes, isolated execution, candidate replay, and source parity.
 * Run on Node.js without a database. The bundle loads from a temporary folder.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-artifact.test.ts
 * Expected results: docs/architecture/21-database.md, Snapshot bất biến và Retry.
 * Fault checks: the timestamp banner failed byte equality. A stride of seven failed metrics and failures.
 * ABI version two failed metadata. Empty streams failed both generator tests.
 * Candidate vectors use the finite seeded fixtures. Metrics use a fixed regression baseline.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { SearchConfiguration } from '@crypto-force/shared';
import type * as ArtifactEntry from '../src/artifact/entry';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createSearchSpace,
  DomainGuidedGenerator,
  RandomGenerator,
  runBacktest,
} from '../src/index';

const engineRoot = fileURLToPath(new URL('..', import.meta.url));
const outA = mkdtempSync(join(tmpdir(), 'search-artifact-a-'));
const outB = mkdtempSync(join(tmpdir(), 'search-artifact-b-'));

function build(outDir: string) {
  execFileSync(process.execPath, ['scripts/build-search-artifact.mjs', outDir], {
    cwd: engineRoot,
  });

  return readFileSync(join(outDir, 'search-engine-artifact.mjs'));
}

type Artifact = typeof ArtifactEntry;

let artifact: Artifact;
let bytes: Buffer;

beforeAll(async () => {
  bytes = build(outA);
  const isolated = mkdtempSync(join(tmpdir(), 'search-artifact-'));

  copyFileSync(join(outA, 'search-engine-artifact.mjs'), join(isolated, 'artifact.mjs'));
  artifact = (await import(pathToFileURL(join(isolated, 'artifact.mjs')).href)) as Artifact;
}, 60_000);

const candles = Array.from({ length: 600 }, (_, index) => {
  const close = 100 + 10 * Math.sin(index / 12);

  return {
    openTime: 1767225600000 + index * 3_600_000,
    open: close - 0.5,
    high: close + 1,
    low: close - 1.5,
    close,
    volume: 10 + index,
    isClosed: true,
  };
});
const packed = Float64Array.from(
  candles.flatMap((item) => [
    item.openTime,
    item.open,
    item.high,
    item.low,
    item.close,
    item.volume,
  ]),
);
const definition = {
  kind: 'rsi' as const,
  period: 14,
  oversold: 30,
  overbought: 70,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};
const config = {
  pair: 'BTCUSDT' as const,
  timeframe: '1h' as const,
  capitalUsd: 1000,
  feePercent: 0.1,
  slippageBps: 5,
  warmupCount: 50,
  maxCandles: 500_000,
  maxMissingRatio: 0.05,
};

describe('Search engine artifact', () => {
  it('builds the same bytes and digest two times', () => {
    expect(build(outB)).toEqual(bytes);
    const manifest = JSON.parse(
      readFileSync(join(outB, 'search-engine-artifact.json'), 'utf8'),
    ) as { digest: string; abiVersion: number; byteSize: number };

    expect(manifest).toMatchObject({
      digest: createHash('sha256').update(bytes).digest('hex'),
      abiVersion: 1,
      byteSize: bytes.length,
    });
  }, 60_000);
  it('runs from a folder without node_modules and describes ABI version 1', () => {
    expect(Object.keys(artifact).sort()).toEqual([
      'SEARCH_ENGINE_ABI_VERSION',
      'describeArtifact',
      'evaluateSearchCandidate',
      'openSearchStream',
    ]);
    expect(artifact.SEARCH_ENGINE_ABI_VERSION).toBe(1);
    expect(artifact.describeArtifact()).toEqual({
      abiVersion: 1,
      engineVersion: '1.1.0',
      generatorVersions: { random: '1.0.0', domain_guided: '1.0.0' },
    });
  });
  it('replays the complete random candidate stream as the engine source', () => {
    const configuration: SearchConfiguration = {
      method: 'random',
      seed: 42,
      space: {
        blocks: [
          { kind: 'rsi', parameters: { period: [2, 3, 4], oversold: [25], overbought: [75] } },
        ],
        voteMethods: ['majority'],
        risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
      },
      stopConditions: { candidates: 10, timeMinutes: null, stagnantRounds: null },
      topK: 10,
    };
    const direct = new RandomGenerator(createSearchSpace(configuration.space, 'random'), 42);
    const stream = artifact.openSearchStream({ configuration });

    expect([
      stream.generatorId,
      stream.generatorVersion,
      stream.domainSize,
      stream.excludedCount,
      stream.requiredWarmupBars,
    ]).toEqual(['random', '1.0.0', '3', '0', 4]);

    for (const generator of [direct, stream]) {
      for (const [index, period] of [2, 4, 3].entries()) {
        expect(structuredClone(generator.next())).toEqual({
          sequence: index + 1,
          identity: `{"allowShort":true,"kind":"rsi","overbought":75,"oversold":25,"period":${period},"stopLossPercent":null,"takeProfitPercent":null}`,
          definition: {
            kind: 'rsi',
            period,
            oversold: 25,
            overbought: 75,
            allowShort: true,
            stopLossPercent: null,
            takeProfitPercent: null,
          },
        });
      }
      expect(generator.next()).toBeNull();
      expect(generator.next()).toBeNull();
    }
  });
  it('replays the finite domain-guided candidate through the engine source and artifact', () => {
    const configuration: SearchConfiguration = {
      method: 'domain_guided',
      seed: 42,
      space: {
        blocks: [
          {
            kind: 'ma_crossover',
            parameters: {
              fastPeriod: [10],
              slowPeriod: [20],
              maType: ['sma'],
              signalMode: ['trend'],
            },
          },
          { kind: 'rsi', parameters: { period: [14], oversold: [25], overbought: [75] } },
          {
            kind: 'bollinger_bands',
            parameters: { period: [20], stdDevMultiplier: [2], mode: ['reversion'] },
          },
        ],
        voteMethods: ['majority'],
        risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
      },
      stopConditions: { candidates: 10, timeMinutes: null, stagnantRounds: null },
      topK: 10,
    };
    const stream = artifact.openSearchStream({ configuration });

    expect([
      stream.generatorId,
      stream.generatorVersion,
      stream.domainSize,
      stream.excludedCount,
      stream.requiredWarmupBars,
    ]).toEqual(['domain_guided', '1.0.0', '1', '0', 19]);
    const direct = new DomainGuidedGenerator(
      createSearchSpace(configuration.space, 'domain_guided'),
      42,
    );

    for (const generator of [direct, stream]) {
      const candidate = structuredClone(generator.next());

      expect(candidate).toMatchObject({
        sequence: 1,
        definition: {
          kind: 'composite',
          voteMethod: 'majority',
          weights: [1, 1, 1],
          blocks: [
            { kind: 'bollinger_bands', period: 20, stdDevMultiplier: 2, mode: 'reversion' },
            {
              kind: 'ma_crossover',
              fastPeriod: 10,
              slowPeriod: 20,
              maType: 'sma',
              signalMode: 'trend',
            },
            { kind: 'rsi', period: 14, oversold: 25, overbought: 75 },
          ],
        },
      });
      expect(generator.next()).toBeNull();
    }
  });
  it('gives the metrics of the engine source for one candidate', () => {
    const summary = runBacktest({
      candles,
      strategy: definition,
      config,
    }).summary;
    const result = artifact.evaluateSearchCandidate({ definition, config, candles: packed });

    expect(result.kind).toBe('success');

    if (result.kind !== 'success') throw new Error('The candidate evaluation failed.');

    for (const metrics of [summary, structuredClone(result.metrics)]) {
      expect(metrics.score).toBeCloseTo(2.6, 10);
      expect(metrics.netReturnPercent).toBeCloseTo(-46.80828950330697, 10);
      expect(metrics.maxDrawdownPercent).toBeCloseTo(-53.68640992262909, 10);
      expect(metrics.winRatePercent).toBeCloseTo(6.666666666666667, 10);
      expect(metrics.totalTrades).toBe(15);
      expect(metrics.profitFactor).toBeCloseTo(0.1360130651347529, 10);
      expect(metrics.sharpeRatio).toBeCloseTo(-1.2822251200960058, 10);
    }
  });
  it('returns failure codes and does not throw', () => {
    expect(
      artifact.evaluateSearchCandidate({
        definition: { kind: 'unknown' },
        config,
        candles: packed,
      }),
    ).toMatchObject({ kind: 'failure', code: 'INVALID_DEFINITION' });
    expect(
      artifact.evaluateSearchCandidate({
        definition,
        config: { ...config, capitalUsd: 0 },
        candles: packed,
      }),
    ).toMatchObject({ kind: 'failure', code: 'INVALID_CONFIG' });
    expect(
      artifact.evaluateSearchCandidate({ definition, config, candles: packed.slice(1) }),
    ).toMatchObject({ kind: 'failure', code: 'INVALID_MARKET_DATA' });
    expect(
      artifact.evaluateSearchCandidate({
        definition,
        config,
        candles: packed,
        cancelFlag: new Int32Array(0),
      }),
    ).toMatchObject({ kind: 'failure', code: 'ENGINE_ERROR' });
    const cancelFlag = new Int32Array(new SharedArrayBuffer(4));

    Atomics.store(cancelFlag, 0, 1);
    expect(
      artifact.evaluateSearchCandidate({ definition, config, candles: packed, cancelFlag }),
    ).toMatchObject({ kind: 'failure', code: 'CANCELLED' });
    expect(() => artifact.openSearchStream({ configuration: { method: 'genetic' } })).toThrow(
      /^INVALID_CONFIGURATION:/,
    );
  });
});
