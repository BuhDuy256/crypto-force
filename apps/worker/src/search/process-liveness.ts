import { randomUUID } from 'node:crypto';
import { setTimeout as waitFor } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { Logger } from 'pino';

const SEARCH_HEARTBEAT_INTERVAL_MS = 5_000;
const SEARCH_SELF_FENCE_MS = 15_000;
const SEARCH_FENCE_STOP_TIMEOUT_MS = 10_000;

export interface ProcessLiveness {
  readonly processIncarnation: string;
  register(): Promise<void>;
  tick(): Promise<'renewed' | 'failed' | 'fenced'>;
  start(): void;
  stop(): Promise<void>;
  isFenced(): boolean;
}

export function createProcessLiveness(options: {
  pool: Pick<Pool, 'query'>;
  hostId: string;
  logger: Logger;
  stopSearchThreads: () => Promise<void>;
  exit: (code: number) => void;
  monotonicNow?: () => number;
  wait?: (ms: number) => Promise<void>;
}): ProcessLiveness {
  const processIncarnation = randomUUID();
  const now = options.monotonicNow ?? (() => performance.now());
  const wait = options.wait ?? waitFor;
  let lastRenewal = now();
  let fenced = false;
  let fenceWork: Promise<void> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  let inFlight: Promise<'renewed' | 'failed' | 'fenced'> | undefined;
  let signalFence!: () => void;
  const fenceSignal = new Promise<void>((resolve) => {
    signalFence = resolve;
  });

  function clearTimers(): void {
    clearInterval(heartbeat);
    clearInterval(watchdog);
    heartbeat = undefined;
    watchdog = undefined;
  }

  function fence(restart = true): Promise<void> {
    if (fenceWork) return fenceWork;
    fenced = true;
    clearTimers();
    signalFence();
    fenceWork = (async () => {
      const controller = new AbortController();
      const stopped = options.stopSearchThreads().then(
        () => true,
        (error: unknown) => {
          options.logger.error({ err: error }, 'Search threads did not stop.');

          return false;
        },
      );
      const deadline = options.wait
        ? wait(SEARCH_FENCE_STOP_TIMEOUT_MS)
        : waitFor(SEARCH_FENCE_STOP_TIMEOUT_MS, undefined, { signal: controller.signal });
      const finished = await Promise.race([stopped, deadline.then(() => false)]);

      controller.abort();

      if (restart || !finished) {
        options.logger.error('The Search process must restart after its threads stop.');
        options.exit(1);
      }
    })();

    return fenceWork;
  }

  async function renew(): Promise<'renewed' | 'failed' | 'fenced'> {
    try {
      const row = await options.pool.query(
        `UPDATE search_worker_processes SET heartbeat_at = statement_timestamp()
         WHERE process_incarnation = $1 AND stopped_at IS NULL`,
        [processIncarnation],
      );

      if (fenced) return 'fenced';

      if (row.rowCount === 1) {
        lastRenewal = now();

        return 'renewed';
      }
      await fence();

      return 'fenced';
    } catch (error) {
      if (fenced) return 'fenced';
      options.logger.warn({ err: error }, 'Search heartbeat renewal failed.');

      if (now() - lastRenewal < SEARCH_SELF_FENCE_MS) return 'failed';
      await fence();

      return 'fenced';
    }
  }

  async function tick(): Promise<'renewed' | 'failed' | 'fenced'> {
    if (fenced) {
      await fenceWork;

      return 'fenced';
    }
    inFlight ??= renew().finally(() => {
      inFlight = undefined;
    });

    return Promise.race([
      inFlight,
      fenceSignal.then(async () => {
        await fenceWork;

        return 'fenced' as const;
      }),
    ]);
  }

  return {
    processIncarnation,
    async register() {
      if (fenced) throw new Error('The Search process is fenced.');
      await options.pool.query(
        'INSERT INTO search_worker_processes (process_incarnation, host_id) VALUES ($1, $2)',
        [processIncarnation, options.hostId],
      );
    },
    tick,
    start() {
      if (fenced || heartbeat) return;
      heartbeat = setInterval(() => {
        void tick();
      }, SEARCH_HEARTBEAT_INTERVAL_MS);
      watchdog = setInterval(() => {
        if (now() - lastRenewal >= SEARCH_SELF_FENCE_MS) void fence();
      }, 100);
    },
    async stop() {
      clearTimers();
      await fence(false);
    },
    isFenced: () => fenced,
  };
}
