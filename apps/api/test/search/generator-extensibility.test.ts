/**
 * Checks generated candidates through artifact execution, the Worker ledger, and API Top-K reads.
 * Runs with the real PostgreSQL test database rebuilt by the API global setup.
 * No external service uses a test double.
 * Fault proof: removal of the public generator export made both fixtures fail.
 * The sinusoidal fixture has three scores of 98.8 and unequal drawdowns.
 * Its expected sequence order is 1, 3, 2. Alternating prices give complete metric ties.
 * Run: pnpm db:up, then pnpm --filter @crypto-force/api exec vitest run test/search/generator-extensibility.test.ts
 * Expected ordering: score, drawdown, and return descending, then sequence ascending.
 * Source: docs/architecture/15-search.md, Top-K Leaderboard.
 */
import { randomUUID } from 'node:crypto';
import { createSearchSpace, StratifiedGenerator } from '@crypto-force/engine';
import { createDefaultSearchConfiguration } from '@crypto-force/shared';
import { afterAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { createSearchReadRepository } from '../../src/repositories/search-read.repository';
import { createSearchWriteRepository } from '../../src/repositories/search-write.repository';
import {
  defaultSearchEngineArtifactPath,
  loadSearchEngineArtifactFile,
} from '../../src/providers/search/search-engine-artifact';
import { createWorkerSearchRepository } from '../../../worker/src/repositories/worker-search.repository';
import { encodeCandleSnapshot } from '../../../worker/src/search/candle-snapshot-codec';
import { getTestDatabaseUrl } from '../test-database';

const database = createDatabase(getTestDatabaseUrl().testUrl);
const pool = database.pool;
const read = createSearchReadRepository(database.db);
const write = createSearchWriteRepository(database.db);
const worker = createWorkerSearchRepository(pool);

afterAll(async () => {
  await pool.end();
});

it.each([
  { name: 'score and drawdown', fast: [1, 2], slow: [3], alternating: false, order: [1, 3, 2] },
  {
    name: 'sequence for complete metric ties',
    fast: [1],
    slow: [2, 3],
    alternating: true,
    order: [1, 2, 3],
  },
])(
  'persists compiled generator results and ranks by $name',
  async ({ fast, slow, alternating, order }) => {
    const artifact = await loadSearchEngineArtifactFile(defaultSearchEngineArtifactPath());

    await pool.query(
      'INSERT INTO search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes) VALUES ($1, 1, $2, $3, $4) ON CONFLICT DO NOTHING',
      [artifact.digest, artifact.engineVersion, artifact.bytes.length, artifact.bytes],
    );
    const userId = randomUUID();

    await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)', [
      userId,
      `${userId}@example.test`,
    ]);
    const configuration = {
      ...createDefaultSearchConfiguration(42),
      space: {
        blocks: [
          {
            kind: 'ma_crossover' as const,
            parameters: {
              fastPeriod: fast,
              slowPeriod: slow,
              maType: ['sma' as const, 'ema' as const],
              signalMode: ['trend' as const],
            },
          },
        ],
        voteMethods: ['majority' as const],
        risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
      },
      stopConditions: { candidates: 10, timeMinutes: null, stagnantRounds: null },
      topK: 3,
    };
    const space = createSearchSpace(configuration.space, 'random');
    const generator = new StratifiedGenerator(space, 42);
    const evaluation = {
      pair: 'BTCUSDT' as const,
      timeframe: '1h' as const,
      from: '2026-01-01',
      to: '2026-01-25',
      capitalUsd: 1000,
      feePercent: 0.1,
      slippageBps: 5,
    };
    const description = artifact.module.describeArtifact();
    const started = await write.reserveStart({
      userId,
      operationKeyDigest: randomUUID(),
      requestDigest: 'extensibility',
      preflight: {
        configuration,
        evaluation,
        domainSize: space.size.toString(),
        excludedCount: '0',
        requiredWarmupBars: space.requiredWarmupBars,
        versions: {
          generatorId: generator.id,
          generatorVersion: generator.version,
          strategyVersions: {},
          engineVersion: artifact.engineVersion,
          scoreVersion: artifact.digest,
          buildDigest: artifact.digest,
        },
        buildManifest: {
          abiVersion: 1,
          artifactDigest: artifact.digest,
          nodeMajor: Number(process.versions.node.split('.')[0]),
          engineVersion: artifact.engineVersion,
          generatorVersions: description.generatorVersions,
        },
      },
    });

    if (!started.ok) throw new Error('The Search session did not start.');
    const sessionId = started.sessionId;
    const lease = await worker.acquireLease({ sessionId, coordinatorId: 'extensibility' });

    if (lease.kind !== 'acquired') throw new Error('The coordinator lease is not available.');
    const coordinatorEpoch = lease.coordinatorEpoch;
    const candles = Array.from({ length: 600 }, (_, index) => {
      const close = alternating ? (index % 2 === 0 ? 90 : 110) : 100 + 10 * Math.sin(index / 12);

      return {
        openTime: 1767225600000 + index * 3600000,
        open: close - 0.5,
        high: close + 1,
        low: close - 1.5,
        close,
        volume: 10,
        isClosed: true,
      };
    });
    const packed = Float64Array.from(
      candles.flatMap((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume]),
    );

    expect(
      await worker.publishInput({
        sessionId,
        coordinatorEpoch,
        snapshot: encodeCandleSnapshot(candles),
        warmupCount: space.requiredWarmupBars,
      }),
    ).toBe('published');
    const config = {
      pair: 'BTCUSDT',
      timeframe: '1h',
      capitalUsd: 1000,
      feePercent: 0.1,
      slippageBps: 5,
      warmupCount: space.requiredWarmupBars,
      maxCandles: 500000,
      maxMissingRatio: 0,
    };

    for (let candidate = generator.next(); candidate; candidate = generator.next()) {
      const outcome = artifact.module.evaluateSearchCandidate({
        definition: candidate.definition,
        config,
        candles: packed,
      });

      expect(outcome.kind).toBe('success');

      if (outcome.kind !== 'success') throw new Error('The candidate evaluation failed.');
      const admission = await worker.admitCandidate({ sessionId, coordinatorEpoch, candidate });

      if (admission.kind !== 'admitted') throw new Error('The candidate admission failed.');
      expect(
        (await worker.startAttempt({ attemptToken: admission.attemptToken, coordinatorEpoch }))
          .kind,
      ).toBe('started');
      expect(
        await worker.recordCompletion({
          attemptToken: admission.attemptToken,
          coordinatorEpoch,
          outcome,
        }),
      ).toBe('recorded');
    }
    expect((await worker.applyAcceptedPrefix({ sessionId, coordinatorEpoch })).applied).toBe(4);
    const detail = await read.detail({
      userId,
      sessionId,
      sort: 'score',
      limit: 25,
      candidateId: null,
    });

    expect(detail?.session.progress.evaluated).toBe('4');

    expect(detail?.leaderboard.topK).toBe(3);
    expect(detail?.leaderboard.items).toHaveLength(3);

    if (alternating) {
      expect(
        new Set(
          detail?.leaderboard.items.map((candidate) =>
            JSON.stringify([
              candidate.score,
              candidate.maxDrawdownPercent,
              candidate.netReturnPercent,
            ]),
          ),
        ).size,
      ).toBe(1);
    } else {
      expect(detail?.leaderboard.items.map((candidate) => candidate.score)).toEqual([
        98.8, 98.8, 98.8,
      ]);
    }
    expect(detail?.leaderboard.items.map((candidate) => candidate.sequence)).toEqual(order);
  },
  60_000,
);
