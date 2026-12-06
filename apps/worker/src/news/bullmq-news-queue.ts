import { createHash } from 'node:crypto';
import { Queue } from 'bullmq';
import type { Logger } from 'pino';
import {
  NEWS_COLLECT_QUEUE_NAME,
  NEWS_ANALYZE_QUEUE_NAME,
  newsCollectJobPayloadSchema,
  newsAnalyzeJobPayloadSchema,
  type NewsQueue,
} from '@crypto-force/shared';
import { parseRedisConnectionOptions } from './bullmq-connection';

export function createWorkerBullMqNewsQueue(options: {
  redisUrl: string;
  logger: Logger;
}): NewsQueue {
  const connection = parseRedisConnectionOptions(options.redisUrl, 'producer');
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

  for (const queue of [collect, analyze])
    queue.on('error', (error: Error) => {
      options.logger.error({ err: error, queue: queue.name }, 'The News queue connection failed.');
    });

  return {
    async start() {
      await Promise.all([collect.waitUntilReady(), analyze.waitUntilReady()]);
    },
    async enqueueCollect(payload) {
      const job = await collect.add('collect', newsCollectJobPayloadSchema.parse(payload));

      if (!job.id) throw new Error('The collect job has no ID.');

      return { jobId: job.id };
    },
    async enqueueAnalyze(payload) {
      const data = newsAnalyzeJobPayloadSchema.parse(payload);
      const job = await analyze.add('analyze', data, {
        jobId: `news-${createHash('sha256')
          .update(JSON.stringify([data.newsId, data.model, data.promptVersion]))
          .digest('hex')}`,
      });

      if ((await job.getState()) === 'failed') {
        try {
          await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
        } catch (error) {
          const state = await job.getState();

          if (state === 'failed' || state === 'unknown') throw error;
        }
      }

      if (!job.id) throw new Error('The analyze job has no ID.');

      return { jobId: job.id };
    },
    async scheduleRecurringCollect(input) {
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
    },
    async removeRecurringCollect(sourceKey) {
      await collect.removeJobScheduler(`news-collect-${sourceKey}`);
    },
    async stop() {
      await Promise.all([collect.close(), analyze.close()]);
    },
  };
}
