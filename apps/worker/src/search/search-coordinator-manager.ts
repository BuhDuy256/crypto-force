import type { Logger } from 'pino';
import type { SearchEventBus } from '@crypto-force/shared';
import type { WorkerSearchRepository } from '../repositories/worker-search.repository';
import type { WorkerSearchRecoveryRepository } from '../repositories/worker-search-recovery.repository';
import type { WorkerSearchPermitRepository } from '../repositories/worker-search-permit.repository';
import type { SearchSessionCoordinator } from './search-session-coordinator';
const SEARCH_COORDINATOR_TICK_MS = 1_000;
const SEARCH_LEASE_RENEW_MS = 5_000;
const SEARCH_LEASE_SCAN_LIMIT = 10;

export interface SearchCoordinatorManager {
  tick(): Promise<void>;
  wake(sessionId: string): void;
  start(): void;
  stop(): Promise<void>;
  ownedSessions(): string[];
}
export function createSearchCoordinatorManager(options: {
  repository: Pick<WorkerSearchRepository, 'acquireLease' | 'renewLease'>;
  recovery: Pick<WorkerSearchRecoveryRepository, 'listCoordinatorCandidates'>;
  permits: Pick<WorkerSearchPermitRepository, 'releasePermitsOfDeadProcesses'>;
  coordinator: Pick<SearchSessionCoordinator, 'step' | 'forget' | 'drainInputLoads'>;
  liveness: { processIncarnation: string; isFenced(): boolean };
  monotonicNow?: () => number;
  logger: Logger;
}): SearchCoordinatorManager {
  const owned = new Map<string, { epoch: bigint; renewedAt: number }>();
  const woken = new Set<string>();
  const now = options.monotonicNow ?? (() => performance.now());
  let active: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let wakeTimer: ReturnType<typeof setImmediate> | undefined;
  let stopped = false;
  const forget = (id: string) => {
    owned.delete(id);
    options.coordinator.forget(id);
  };

  async function run(): Promise<void> {
    if (options.liveness.isFenced()) {
      for (const id of owned.keys()) forget(id);
      woken.clear();

      return;
    }
    await options.permits.releasePermitsOfDeadProcesses();
    const candidates = new Set([
      ...(await options.recovery.listCoordinatorCandidates(SEARCH_LEASE_SCAN_LIMIT)),
      ...woken,
    ]);

    woken.clear();

    for (const sessionId of candidates) {
      if (owned.has(sessionId)) continue;

      try {
        const result = await options.repository.acquireLease({
          sessionId,
          coordinatorId: options.liveness.processIncarnation,
        });

        if (result.kind === 'acquired')
          owned.set(sessionId, { epoch: result.coordinatorEpoch, renewedAt: now() });
      } catch {
        options.logger.error({ sessionId }, 'The Search lease request failed.');
      }
    }

    for (const [sessionId, lease] of owned) {
      try {
        if (options.liveness.isFenced()) {
          forget(sessionId);
          continue;
        }

        if (now() - lease.renewedAt >= SEARCH_LEASE_RENEW_MS) {
          const result = await options.repository.renewLease({
            sessionId,
            coordinatorId: options.liveness.processIncarnation,
            coordinatorEpoch: lease.epoch,
          });

          if (result === 'lost') {
            forget(sessionId);
            continue;
          }
          lease.renewedAt = now();
        }

        if (
          (await options.coordinator.step({ sessionId, coordinatorEpoch: lease.epoch })) === 'ended'
        )
          forget(sessionId);
      } catch {
        options.logger.error({ sessionId }, 'The Search coordinator step failed.');
      }
    }
  }

  function scheduleWake(): void {
    if (stopped || active || wakeTimer || woken.size === 0) return;
    wakeTimer = setImmediate(() => {
      wakeTimer = undefined;
      void tick().catch(() => {
        options.logger.error('The Search coordinator tick failed.');
      });
    });
  }

  function tick(): Promise<void> {
    if (stopped) return Promise.resolve();
    active ??= run().finally(() => {
      active = undefined;
      scheduleWake();
    });

    return active;
  }

  return {
    tick,
    ownedSessions() {
      return [...owned.keys()];
    },
    wake(id) {
      if (!stopped) {
        woken.add(id);
        scheduleWake();
      }
    },
    start() {
      stopped = false;
      timer ??= setInterval(() => {
        void tick().catch(() => {
          options.logger.error('The Search coordinator tick failed.');
        });
      }, SEARCH_COORDINATOR_TICK_MS);
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      timer = undefined;

      if (wakeTimer) {
        clearImmediate(wakeTimer);
        wakeTimer = undefined;
      }
      await active;
      await options.coordinator.drainInputLoads();

      for (const id of owned.keys()) forget(id);
      woken.clear();
    },
  };
}
export function createChangedPublisher(options: {
  repository: Pick<WorkerSearchRepository, 'loadCoordinatorView'>;
  bus: Pick<SearchEventBus, 'publish'>;
}): (sessionId: string) => Promise<void> {
  return async (sessionId) => {
    const view = await options.repository.loadCoordinatorView(sessionId);

    if (!view) return;
    await options.bus.publish({
      kind: 'changed',
      userId: view.userId,
      sessionId,
      eventRevision: String(view.eventRevision),
      commandRevision: String(view.commandRevision),
      eventId: null,
    });
  };
}
