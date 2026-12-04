import type { Pool } from 'pg';
import type { Logger } from 'pino';
import type { SearchJobQueue, SearchEventBus } from '@crypto-force/shared';
import { createWorkerSearchDispatchRepository } from '../repositories/worker-search-dispatch.repository';
const SEARCH_DISPATCH_POLL_MS = 250;
const SEARCH_DISPATCH_BATCH = 50;

export interface SearchDispatcher {
  dispatchOnce(): Promise<number>;
  start(): void;
  stop(): Promise<void>;
}
export function createSearchDispatcher(options: {
  pool: Pool;
  queue: Pick<SearchJobQueue, 'enqueue'>;
  bus: Pick<SearchEventBus, 'publish'>;
  logger: Logger;
}): SearchDispatcher {
  const repository = createWorkerSearchDispatchRepository(options.pool);
  let active: Promise<number> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function dispatch(): Promise<number> {
    const rows = await repository.claim(SEARCH_DISPATCH_BATCH);
    let sent = 0;

    for (const row of rows) {
      try {
        const payload = await repository.payload(row);

        if (!payload) {
          await repository.finish(row, 'cancelled');
          continue;
        }

        if ('eventRevision' in payload) await options.bus.publish(payload);
        else await options.queue.enqueue(payload);
        await repository.finish(row, 'sent');
        sent += 1;
      } catch {
        const code = row.kind === 'notify' ? 'PUBLISH_FAILED' : 'ENQUEUE_FAILED';

        await repository.retry(row, code);
        options.logger.warn({ dispatchId: row.id, code }, 'The Search dispatch failed.');
      }
    }

    return sent;
  }

  function dispatchOnce(): Promise<number> {
    active ??= dispatch().finally(() => {
      active = undefined;
    });

    return active;
  }

  return {
    dispatchOnce,
    start() {
      timer ??= setInterval(() => {
        void dispatchOnce().catch(() => {
          options.logger.error('The Search dispatch poll failed.');
        });
      }, SEARCH_DISPATCH_POLL_MS);
    },
    async stop() {
      clearInterval(timer);
      timer = undefined;
      await active;
    },
  };
}
