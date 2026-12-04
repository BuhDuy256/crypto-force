import {
  SEARCH_COORDINATE_QUEUE_NAME,
  SEARCH_EVALUATE_QUEUE_NAME,
  searchJobPayloadSchema,
  type SearchJobQueue,
} from '@crypto-force/shared';
import type { PgBoss } from 'pg-boss';

export function createPgBossSearchJobQueue({ boss }: { boss: PgBoss }): SearchJobQueue {
  return {
    async start() {
      await boss.createQueue(SEARCH_COORDINATE_QUEUE_NAME, { retryLimit: 0 });
      await boss.createQueue(SEARCH_EVALUATE_QUEUE_NAME, { retryLimit: 0, expireInSeconds: 900 });
    },
    async enqueue(payload) {
      const parsed = searchJobPayloadSchema.parse(payload);
      const name =
        parsed.kind === 'evaluate' ? SEARCH_EVALUATE_QUEUE_NAME : SEARCH_COORDINATE_QUEUE_NAME;
      const options =
        parsed.kind === 'evaluate' ? { retryLimit: 0, expireInSeconds: 900 } : { retryLimit: 0 };
      const jobId = await boss.send(name, parsed, options);

      if (!jobId) throw new Error('The Search job was not queued.');

      return { jobId };
    },
    stop() {
      return Promise.resolve();
    },
  };
}
