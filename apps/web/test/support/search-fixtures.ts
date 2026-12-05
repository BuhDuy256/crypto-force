import {
  createDefaultSearchConfiguration,
  searchDetailResponseSchema,
  type SearchDetailResponse,
} from '@crypto-force/shared';

export function searchBundle(revision: string, evaluated = '0'): SearchDetailResponse {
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
