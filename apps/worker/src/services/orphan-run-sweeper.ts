import type { BacktestProgressBus } from '@crypto-force/shared';
import type { Logger } from 'pino';
import type { WorkerBacktestRepository } from '../repositories/worker-backtest.repository';

export function createOrphanRunSweeper({
  repository,
  hasActiveQueueJob,
  progressBus,
  logger,
  now,
  intervalMs = 30_000,
  staleHeartbeatMs = 60_000,
  maxRunMs = 600_000,
}: {
  repository: WorkerBacktestRepository;
  hasActiveQueueJob: (runId: string) => Promise<boolean>;
  progressBus: BacktestProgressBus;
  logger: Logger;
  now: () => Date;
  intervalMs?: number;
  staleHeartbeatMs?: number;
  maxRunMs?: number;
}) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<number> | undefined;

  async function sweep(): Promise<number> {
    const current = now();
    const candidates = await repository.findOrphanedRunningRuns(
      new Date(current.getTime() - staleHeartbeatMs),
      new Date(current.getTime() - maxRunMs),
    );
    let recovered = 0;

    for (const candidate of candidates) {
      const active = await hasActiveQueueJob(candidate.run.id);

      if (active && !candidate.heartbeatStale && !candidate.runtimeExceeded) continue;

      if (
        !(await repository.commitFailed(
          candidate.run.id,
          'WORKER_CRASHED',
          'The worker stopped before the run finished.',
          current,
          {
            staleBefore: new Date(current.getTime() - staleHeartbeatMs),
            maxStartedBefore: new Date(current.getTime() - maxRunMs),
            queueMissing: !active,
          },
        ))
      )
        continue;
      recovered += 1;
      const run = await repository.loadRun(candidate.run.id);

      if (run)
        await progressBus.publish({ type: 'failed', runId: run.id, userId: candidate.userId, run });
      logger.warn(
        {
          event: 'backtest.failed',
          runId: candidate.run.id,
          userId: candidate.userId,
          failureCode: 'WORKER_CRASHED',
        },
        'Recovered an orphaned Backtest run.',
      );
    }

    return recovered;
  }

  function sweepOnce(): Promise<number> {
    pending ??= sweep().finally(() => {
      pending = undefined;
    });

    return pending;
  }

  return {
    sweepOnce,
    start() {
      timer ??= setInterval(() => {
        void sweepOnce().catch((error: unknown) => {
          logger.error({ err: error }, 'The orphan sweep failed.');
        });
      }, intervalMs);
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await pending;
    },
  };
}
