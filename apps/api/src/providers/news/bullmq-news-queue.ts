import { createHash } from 'node:crypto';
import {
  NEWS_ANALYZE_QUEUE_NAME,
  NEWS_COLLECT_QUEUE_NAME,
  newsAnalyzeJobPayloadSchema,
  newsCollectJobPayloadSchema,
  type NewsQueue,
} from '@crypto-force/shared';
import { Queue } from 'bullmq';
import type { Logger } from 'pino';

export function createBullMqNewsQueue(options: { redisUrl: string; logger: Logger }): NewsQueue {
  const url = new URL(options.redisUrl);
  const database = Number(url.pathname.slice(1) || 0);

  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    !Number.isInteger(database) ||
    database < 0
  ) {
    throw new Error('The Redis connection configuration is invalid.');
  }
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: database,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 3000,
    retryStrategy: () => null,
  };

  function createQueues() {
    const collect = new Queue(NEWS_COLLECT_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    });
    const analyze = new Queue(NEWS_ANALYZE_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    });

    for (const queue of [collect, analyze]) {
      queue.on('error', () => {
        options.logger.error(
          { event: 'news.queue_connection_failed', queue: queue.name },
          'The News queue connection failed.',
        );
      });
    }

    return { collect, analyze };
  }

  let queues: ReturnType<typeof createQueues> | undefined;

  async function execute<T>(
    action: (pair: ReturnType<typeof createQueues>) => Promise<T>,
  ): Promise<T> {
    const pair = (queues ??= createQueues());

    try {
      await Promise.all([pair.collect.waitUntilReady(), pair.analyze.waitUntilReady()]);

      return await action(pair);
    } catch (error) {
      if (queues === pair) queues = undefined;
      // BullMQ removes error listeners on close. Both connections must settle first.
      await Promise.allSettled([pair.collect.waitUntilReady(), pair.analyze.waitUntilReady()]);
      await Promise.allSettled([pair.collect.close(), pair.analyze.close()]);
      throw error;
    }
  }

  return {
    start() {
      return execute(() => Promise.resolve());
    },
    enqueueCollect(payload) {
      const data = newsCollectJobPayloadSchema.parse(payload);

      return execute(async ({ collect }) => {
        const job = await collect.add('collect', data);

        if (!job.id) throw new Error('The collect job has no ID.');

        return { jobId: job.id };
      });
    },
    enqueueAnalyze(payload) {
      const data = newsAnalyzeJobPayloadSchema.parse(payload);

      return execute(async ({ analyze }) => {
        const job = await analyze.add('analyze', data, {
          jobId: `news-${createHash('sha256')
            .update(JSON.stringify([data.newsId, data.model, data.promptVersion]))
            .digest('hex')}`,
        });

        if (!job.id) throw new Error('The analyze job has no ID.');

        return { jobId: job.id };
      });
    },
    scheduleRecurringCollect(input) {
      return execute(async ({ collect }) => {
        await collect.upsertJobScheduler(
          `news-collect-${input.sourceKey}`,
          { every: input.intervalMinutes * 60_000 },
          {
            name: 'collect',
            data: newsCollectJobPayloadSchema.parse({
              sourceKey: input.sourceKey,
              triggeredBy: 'schedule',
              requestedAt: new Date().toISOString(),
            }),
          },
        );
      });
    },
    removeRecurringCollect(sourceKey) {
      return execute(async ({ collect }) => {
        await collect.removeJobScheduler(`news-collect-${sourceKey}`);
      });
    },
    async stop() {
      const pair = queues;

      queues = undefined;

      if (pair) await Promise.all([pair.collect.close(), pair.analyze.close()]);
    },
  };
}
