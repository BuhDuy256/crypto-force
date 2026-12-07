import {
  executableStrategyDefinitionSchema,
  type EngineCandle,
  type SearchEngineArtifactModule,
  type SearchEvaluationContext,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import type {
  WorkerSearchRepository,
  SearchCoordinatorView,
} from '../repositories/worker-search.repository';
import type { WorkerSearchRecoveryRepository } from '../repositories/worker-search-recovery.repository';
import { assertSameNodeMajor, type SearchArtifactLoader } from './artifact-loader';
import { encodeCandleSnapshot } from './candle-snapshot-codec';

export interface SearchSessionCoordinatorDependencies {
  repository: WorkerSearchRepository;
  recovery: WorkerSearchRecoveryRepository;
  artifactLoader: Pick<SearchArtifactLoader, 'load'>;
  loadCandles(input: {
    evaluation: SearchEvaluationContext;
    warmupCount: number;
    signal: AbortSignal;
  }): Promise<{ candles: EngineCandle[]; tradingStartTimeMs: number }>;
  publishChanged(sessionId: string): Promise<void>;
  logger: Logger;
}
export interface SearchSessionCoordinator {
  step(input: { sessionId: string; coordinatorEpoch: bigint }): Promise<'continue' | 'ended'>;
  drainInputLoads(): Promise<void>;
  forget(sessionId: string): void;
}

type Stream = ReturnType<SearchEngineArtifactModule['openSearchStream']>;

interface CachedStream {
  epoch: bigint;
  stream: Stream;
  pending: ReturnType<Stream['next']>;
}

export function createSearchSessionCoordinator(
  d: SearchSessionCoordinatorDependencies,
): SearchSessionCoordinator {
  const streams = new Map<string, CachedStream>();
  const loads = new Map<string, { controller: AbortController; done: Promise<void> }>();
  const pendingLoads = new Set<Promise<void>>();

  async function publish(sessionId: string): Promise<void> {
    try {
      await d.publishChanged(sessionId);
    } catch {
      d.logger.warn({ sessionId }, 'The Search change hint failed.');
    }
  }

  async function loadInput(
    view: SearchCoordinatorView,
    controller: AbortController,
  ): Promise<void> {
    const aborted = () => controller.signal.aborted;
    let code = 'ARTIFACT_UNAVAILABLE';

    try {
      await d.artifactLoader.load(view.buildDigest);
      assertSameNodeMajor(view.nodeMajor);

      if (aborted()) return;
      code = 'INPUT_LOAD_FAILED';
      const input = await d.loadCandles({
        evaluation: view.evaluation,
        warmupCount: view.requiredWarmupBars,
        signal: controller.signal,
      });

      if (aborted()) return;
      const snapshot = encodeCandleSnapshot(input.candles);
      const warmupCount = input.candles.filter((c) => c.openTime < input.tradingStartTimeMs).length;

      await d.repository.publishInput({
        sessionId: view.sessionId,
        coordinatorEpoch: view.coordinatorEpoch,
        snapshot,
        warmupCount,
      });
    } catch {
      if (aborted()) return;
      await d.repository.failSession({
        sessionId: view.sessionId,
        coordinatorEpoch: view.coordinatorEpoch,
        failureCode: code,
      });
    }
    await publish(view.sessionId);
  }

  return {
    async step(input) {
      const view = await d.repository.loadCoordinatorView(input.sessionId);

      if (
        !view ||
        !['running', 'pausing'].includes(view.status) ||
        view.coordinatorEpoch !== input.coordinatorEpoch
      )
        return 'ended';
      let changed = false;

      try {
        const recovered = await d.recovery.recoverAttempts(input);

        if (recovered.kind === 'fenced') return 'ended';
        changed = recovered.moved > 0 || recovered.superseded > 0 || recovered.failed;

        if (recovered.failed) return 'ended';

        if (view.inputState === 'loading') {
          if (!loads.has(input.sessionId)) {
            const controller = new AbortController();
            const done = loadInput(view, controller)
              .catch(() => {
                d.logger.error({ sessionId: input.sessionId }, 'The Search input load failed.');
              })
              .finally(() => {
                pendingLoads.delete(done);

                if (loads.get(input.sessionId)?.done === done) loads.delete(input.sessionId);
              });

            loads.set(input.sessionId, { controller, done });
            pendingLoads.add(done);
          }
          const settled = await d.repository.settleSession({ ...input, inputLoading: true });

          changed ||= settled !== 'running' && settled !== 'pausing' && settled !== 'fenced';

          return settled === 'running' || settled === 'pausing' ? 'continue' : 'ended';
        }
        const applied = await d.repository.applyAcceptedPrefix(input);

        changed ||= applied.applied > 0;

        if (['fenced', 'completed', 'failed', 'paused'].includes(applied.transition.kind))
          return 'ended';
        const settled = await d.repository.settleSession({ ...input, inputLoading: false });

        changed ||= settled !== 'running' && settled !== 'pausing' && settled !== 'fenced';

        if (settled !== 'running' && settled !== 'pausing') return 'ended';
        const retries = await d.recovery.scheduleDueRetries(input);

        if (retries.kind === 'fenced') return 'ended';
        changed ||= retries.scheduled > 0;

        if (settled !== 'running') return 'continue';
        let cached = streams.get(input.sessionId);

        if (!cached || cached.epoch !== input.coordinatorEpoch) {
          let stream: Stream;

          try {
            const artifact = await d.artifactLoader.load(view.buildDigest);

            assertSameNodeMajor(view.nodeMajor);
            stream = artifact.module.openSearchStream({ configuration: view.configuration });
          } catch {
            await d.repository.failSession({ ...input, failureCode: 'ARTIFACT_UNAVAILABLE' });
            changed = true;

            return 'ended';
          }

          for (let i = 0; i < view.emitted - 1; i += 1) stream.next();

          if (view.emitted > 0) {
            const replay = stream.next();

            if (!replay) {
              const failed = await d.repository.failSession({
                ...input,
                failureCode: 'REPLAY_MISMATCH',
              });

              changed ||= failed === 'failed';

              return 'ended';
            }
            const replayed = await d.repository.admitCandidate({
              ...input,
              candidate: {
                ...replay,
                definition: executableStrategyDefinitionSchema.parse(replay.definition),
              },
            });

            if (replayed.kind !== 'replayed') {
              changed ||= replayed.kind === 'mismatch';

              return 'ended';
            }
          }
          cached = { epoch: input.coordinatorEpoch, stream, pending: null };
          streams.set(input.sessionId, cached);
        }

        for (;;) {
          cached.pending ??= cached.stream.next();

          if (!cached.pending) break;
          const result = await d.repository.admitCandidate({
            ...input,
            candidate: {
              ...cached.pending,
              definition: executableStrategyDefinitionSchema.parse(cached.pending.definition),
            },
          });

          if (result.kind === 'rejected') break;

          if (result.kind === 'mismatch' || result.kind === 'fenced') {
            changed ||= result.kind === 'mismatch';

            return 'ended';
          }
          changed ||= result.kind === 'admitted';
          cached.pending = null;
        }

        return 'continue';
      } catch (error) {
        streams.delete(input.sessionId);
        throw error;
      } finally {
        if (changed) await publish(input.sessionId);
      }
    },
    async drainInputLoads() {
      await Promise.all(pendingLoads);
    },
    forget(sessionId) {
      loads.get(sessionId)?.controller.abort();
      loads.delete(sessionId);
      streams.delete(sessionId);
    },
  };
}
