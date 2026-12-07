import {
  executableStrategyDefinitionSchema,
  newsAssetSchema,
  searchJobPayloadSchema,
  type EngineNewsSentimentItem,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import type { WorkerNewsRepository } from '../repositories/worker-news.repository';
import type {
  WorkerSearchRepository,
  SearchAttemptOutcomeInput,
} from '../repositories/worker-search.repository';
import type { WorkerSearchPermitRepository } from '../repositories/worker-search-permit.repository';
import type { SearchArtifactLoader } from '../search/artifact-loader';
import type {
  SearchThreadPool,
  SearchThreadOutcome,
  SearchThreadStopProof,
} from '../search/search-thread-pool';
const SEARCH_PERMIT_WAIT_MS = 1_000;

export type SearchEvaluateResult = 'completed' | 'waiting' | 'fenced' | 'ignored';
export interface SearchEvaluateHandlerDependencies {
  repository: Pick<WorkerSearchRepository, 'startAttempt' | 'recordCompletion'>;
  permits: Pick<WorkerSearchPermitRepository, 'acquirePermit' | 'releasePermit'>;
  dispatch: { deferEvaluate(input: { dispatchId: string; delayMs: number }): Promise<void> };
  artifactLoader: Pick<SearchArtifactLoader, 'load'>;
  threadPool: Pick<SearchThreadPool, 'run'>;
  snapshotCandles: { load(snapshotId: string, candleDigest: string): Promise<Float64Array> };
  newsSentimentSource?: Pick<WorkerNewsRepository, 'listSentimentForBacktest'>;
  newsSentimentVersion?: { model: string; promptVersion: string };
  liveness: { processIncarnation: string; hostId: string; isFenced(): boolean };
  wake(sessionId: string): void;
  now?: () => number;
  logger: Logger;
}

const MAX_SENTIMENT_CACHE_ENTRIES = 32;

function extractNewsLookbackHours(rawDefinition: unknown): number[] {
  const parsed = executableStrategyDefinitionSchema.safeParse(rawDefinition);

  if (!parsed.success) return [];
  const definition = parsed.data;
  const blocks = definition.kind === 'composite' ? definition.blocks : [definition];

  return blocks.flatMap((block) => (block.kind === 'news_sentiment' ? [block.lookbackHours] : []));
}

function completion(
  outcome: Exclude<SearchThreadOutcome, { kind: 'cancelled' }>,
): SearchAttemptOutcomeInput {
  if (outcome.kind === 'success') return outcome;

  if (outcome.kind === 'timeout')
    return {
      kind: 'failure',
      failure: 'timeout',
      code: 'CANDIDATE_TIMEOUT',
      message: 'The candidate evaluation reached the time limit.',
    };

  return { ...outcome, failure: outcome.code === 'THREAD_CRASHED' ? 'transient' : 'deterministic' };
}

export function createSearchEvaluateHandler(
  d: SearchEvaluateHandlerDependencies,
): (payload: unknown) => Promise<SearchEvaluateResult> {
  const activeAttempts = new Set<string>();
  const sentimentCache = new Map<string, Promise<EngineNewsSentimentItem[]>>();

  async function loadNewsItems(input: {
    snapshotId: string;
    pair: string;
    candles: Float64Array;
    lookbacks: number[];
  }): Promise<EngineNewsSentimentItem[] | undefined> {
    if (input.lookbacks.length === 0 || !d.newsSentimentSource || input.candles.length < 6) {
      return undefined;
    }
    const assetParsed = newsAssetSchema.safeParse(input.pair.replace(/USDT$/, ''));

    if (!assetParsed.success) return [];
    const firstOpenTime = input.candles[0];
    const lastOpenTime = input.candles[input.candles.length - 6];

    if (firstOpenTime === undefined || lastOpenTime === undefined) return [];
    const fromMs = firstOpenTime - Math.max(...input.lookbacks) * 3_600_000;
    const toMs = lastOpenTime;
    const key = `${input.snapshotId}:${assetParsed.data}:${String(fromMs)}:${String(toMs)}`;
    let pending = sentimentCache.get(key);

    if (!pending) {
      if (sentimentCache.size >= MAX_SENTIMENT_CACHE_ENTRIES) {
        const oldest = sentimentCache.keys().next().value;

        if (oldest !== undefined) sentimentCache.delete(oldest);
      }
      pending = d.newsSentimentSource.listSentimentForBacktest({
        asset: assetParsed.data,
        fromMs,
        toMs,
        ...(d.newsSentimentVersion ?? {}),
      });
      sentimentCache.set(key, pending);
    }

    try {
      return await pending;
    } catch (error) {
      sentimentCache.delete(key);
      throw error;
    }
  }

  return async (payload) => {
    const parsed = searchJobPayloadSchema.safeParse(payload);

    if (!parsed.success || parsed.data.kind !== 'evaluate') return 'ignored';
    const p = parsed.data;

    if (activeAttempts.has(p.attemptToken)) return 'fenced';
    activeAttempts.add(p.attemptToken);

    try {
      if (d.liveness.isFenced()) return 'fenced';
      const permit = await d.permits.acquirePermit({
        attemptToken: p.attemptToken,
        processIncarnation: d.liveness.processIncarnation,
        hostId: d.liveness.hostId,
      });

      if (permit.kind === 'wait') {
        await d.dispatch.deferEvaluate({
          dispatchId: p.dispatchId,
          delayMs: SEARCH_PERMIT_WAIT_MS,
        });

        return 'waiting';
      }

      if (permit.kind === 'fenced') return 'fenced';
      let proof: SearchThreadStopProof = 'thread_idle';
      let run: ReturnType<SearchThreadPool['run']> | undefined;
      let stopped = false;
      const input = { attemptToken: p.attemptToken, coordinatorEpoch: BigInt(p.coordinatorEpoch) };

      try {
        const started = await d.repository.startAttempt(input);

        if (started.kind === 'fenced') return 'fenced';
        let artifact: Awaited<ReturnType<SearchArtifactLoader['load']>>;

        try {
          artifact = await d.artifactLoader.load(started.buildDigest);
        } catch {
          await d.repository.recordCompletion({
            ...input,
            outcome: {
              kind: 'failure',
              failure: 'deterministic',
              code: 'ARTIFACT_UNAVAILABLE',
              message: 'The Search artifact could not load.',
            },
          });
          d.wake(p.sessionId);

          return 'completed';
        }

        if (d.liveness.isFenced()) return 'fenced';
        let candles: Float64Array;

        try {
          candles = await d.snapshotCandles.load(started.snapshotId, started.candleDigest);
        } catch {
          await d.repository.recordCompletion({
            ...input,
            outcome: {
              kind: 'failure',
              failure: 'deterministic',
              code: 'SNAPSHOT_INVALID',
              message: 'The Search snapshot is invalid.',
            },
          });
          d.wake(p.sessionId);

          return 'completed';
        }

        if (d.liveness.isFenced()) return 'fenced';
        const { pair, timeframe, capitalUsd, feePercent, slippageBps } = started.evaluation;
        const newsLookbacks = extractNewsLookbackHours(started.definition);
        const newsItems = await loadNewsItems({
          snapshotId: started.snapshotId,
          pair,
          candles,
          lookbacks: newsLookbacks,
        });

        if (d.liveness.isFenced()) return 'fenced';

        run = d.threadPool.run({
          artifactPath: artifact.path,
          definition: started.definition,
          config: {
            pair,
            timeframe,
            capitalUsd,
            feePercent,
            slippageBps,
            warmupCount: started.warmupCount,
            maxCandles: 500000,
            maxMissingRatio: 0.05,
          },
          candles,
          ...(newsItems ? { newsItems } : {}),
          timeoutMs: Math.max(0, started.deadlineAt.getTime() - (d.now ?? Date.now)()),
        });
        const result = await run.result;

        stopped = true;
        proof = result.stopProof;

        if (result.outcome.kind === 'cancelled') return 'fenced';
        const recorded = await d.repository.recordCompletion({
          ...input,
          outcome: completion(result.outcome),
        });

        if (recorded !== 'recorded') return 'fenced';
      } finally {
        if (run && !stopped) {
          run.cancel();
          proof = (await run.result).stopProof;
        }
        await d.permits.releasePermit({
          attemptToken: p.attemptToken,
          processIncarnation: d.liveness.processIncarnation,
          proof,
        });
      }
      d.wake(p.sessionId);
      d.logger.info(
        { dispatchId: p.dispatchId, candidateId: p.candidateId, result: 'completed' },
        'The Search evaluation finished.',
      );

      return 'completed';
    } finally {
      activeAttempts.delete(p.attemptToken);
    }
  };
}
