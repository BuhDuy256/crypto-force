import { toCompositeStrategyDefinition } from '@crypto-force/shared';

export function seedDiscoveryCandidates() {
  return Array.from({ length: 10 }, (_, index) => {
    const blocks =
      index % 2 === 0
        ? (['MA', 'RSI', 'Support / Resistance'] as const)
        : (['MA', 'Bollinger Bands'] as const);

    return {
      id: `candidate-${index + 1}`,
      name: index === 0 ? 'MA + RSI + S/R' : `Discovery composite ${index + 1}`,
      returnPct: 24.2 - index * 1.3,
      winRatePct: 52 + index,
      maxDrawdownPct: -(7.1 + index * 0.4),
      score: 84 - index * 2.1,
      trades: index === 1 ? 32 : 81 + index * 4,
      rules: [
        `${blocks.join(', ')} each vote BUY, SELL or HOLD on every candle`,
        'Majority vote decides the signal; ties hold',
      ],
      definition: toCompositeStrategyDefinition({
        blocks: [...blocks],
        voteMethod: 'majority',
        weights: blocks.map(() => 1),
      }),
    };
  });
}
import {
  createDefaultSearchConfiguration,
  searchDetailResponseSchema,
  type SearchDetailResponse,
} from '@crypto-force/shared';

export function createSearchMockBundle(revision: string, evaluated = '0'): SearchDetailResponse {
  const id = '00000000-0000-4000-8000-000000000001';
  const asOf = '2026-01-01T00:00:00.000Z';
  const configuration = createDefaultSearchConfiguration(7);

  return searchDetailResponseSchema.parse({
    session: {
      id,
      retryOfSessionId: null,
      status: 'running',
      activity: 'loading_input',
      commandRevision: '1',
      eventRevision: revision,
      configuration,
      evaluation: {
        pair: 'BTCUSDT',
        timeframe: '1h',
        from: '2026-01-01',
        to: '2026-01-02',
        capitalUsd: 10000,
        feePercent: 0.1,
        slippageBps: 5,
      },
      input: {
        state: 'loading',
        mode: 'initial',
        snapshotId: '00000000-0000-4000-8000-000000000002',
        domainSize: '1000',
        excludedCount: '0',
        requiredWarmupBars: 30,
        versions: {
          generatorId: 'random',
          generatorVersion: '1.0.0',
          engineVersion: '1.1.0',
          buildDigest: 'b'.repeat(64),
          scoreVersion: `sha256:${'b'.repeat(64)}`,
          strategyVersions: { rsi: `sha256:${'b'.repeat(64)}` },
        },
        candle: null,
      },
      progress: {
        emitted: '0',
        acceptedSequence: '0',
        evaluated,
        failed: '0',
        reserved: '0',
        rounds: '0',
        roundAdmitted: '0',
        roundApplied: '0',
        stagnantRounds: '0',
        activeMs: '0',
        asOf,
      },
      best: null,
      stopReasons: [],
      failure: null,
      retryInputMode: null,
      createdAt: asOf,
      endedAt: null,
      expiresAt: null,
      pausedExpiresAt: null,
    },
    leaderboard: {
      sessionId: id,
      eventRevision: revision,
      items: [],
      topK: configuration.topK,
      sort: 'score',
      nextCursor: null,
      asOf,
    },
    candidate: null,
    asOf,
  });
}
