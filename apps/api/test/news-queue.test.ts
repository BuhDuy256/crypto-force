// Tests the API producer against local Redis on database 14.
// Run: pnpm --filter @crypto-force/api exec vitest run test/news-queue.test.ts
// Task 6 defines job payloads, scheduler IDs, and connection failure behavior.
// Wrong schedule intervals and false readiness each caused a test failure.
// Closing connections before both settled caused unhandled rejections in the recovery test.
import { randomUUID } from 'node:crypto';
import { createConnection, createServer } from 'node:net';
import type { NewsAnalyzeJobPayload } from '@crypto-force/shared';
import { Queue } from 'bullmq';
import pino from 'pino';
import { expect, it } from 'vitest';
import { createBullMqNewsQueue } from '../src/providers/news/bullmq-news-queue';
import { getTestDatabaseUrl } from './test-database';

it('stores collect and analyze jobs and replaces and removes a recurring schedule', async () => {
  getTestDatabaseUrl();
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');

  url.pathname = '/14';
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    db: 14,
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
  const collect = new Queue('news.collect', { connection });
  const analyze = new Queue<NewsAnalyzeJobPayload>('news.analyze', { connection });
  const producer = createBullMqNewsQueue({
    redisUrl: url.toString(),
    logger: pino({ enabled: false }),
  });
  const sourceKey = `test-${randomUUID()}`;
  const requestedAt = '2026-12-06T12:00:00.000Z';
  const articleId = randomUUID();
  const jobIds: { collect?: string; analyze?: string } = {};

  try {
    await producer.start();
    const job = await producer.enqueueCollect({ sourceKey, requestedAt, triggeredBy: 'manual' });

    jobIds.collect = job.jobId;
    expect((await collect.getJob(job.jobId))?.data).toEqual({
      sourceKey,
      requestedAt,
      triggeredBy: 'manual',
    });
    const payload = { newsId: articleId, model: 'test-model', promptVersion: 'v1', requestedAt };
    const analysis = await producer.enqueueAnalyze(payload);

    jobIds.analyze = analysis.jobId;
    expect((await analyze.getJob(analysis.jobId))?.data).toEqual(payload);
    await producer.enqueueAnalyze(payload);
    expect(
      (await analyze.getJobs(['waiting'])).filter((item) => item.data.newsId === articleId),
    ).toHaveLength(1);
    await producer.scheduleRecurringCollect({ sourceKey, intervalMinutes: 2 });
    expect(await collect.getJobScheduler(`news-collect-${sourceKey}`)).toMatchObject({
      every: 120000,
    });
    await producer.scheduleRecurringCollect({ sourceKey, intervalMinutes: 3 });
    expect(await collect.getJobScheduler(`news-collect-${sourceKey}`)).toMatchObject({
      every: 180000,
    });
    await producer.removeRecurringCollect(sourceKey);
    expect(await collect.getJobScheduler(`news-collect-${sourceKey}`)).toBeUndefined();
  } finally {
    await collect.removeJobScheduler(`news-collect-${sourceKey}`);

    if (jobIds.collect) await (await collect.getJob(jobIds.collect))?.remove();

    if (jobIds.analyze) await (await analyze.getJob(jobIds.analyze))?.remove();
    await Promise.all([producer.stop(), collect.close(), analyze.close()]);
  }
});

it('rejects a Redis connection failure and reconnects on a later request', async () => {
  getTestDatabaseUrl();
  const target = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');

  target.pathname = '/14';
  const upstreamAddress = { host: target.hostname, port: Number(target.port || 6379) };
  const server = createServer((socket) => {
    const upstream = createConnection(upstreamAddress);

    socket.pipe(upstream).pipe(socket);
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('The test server has no TCP address.');
  await new Promise<void>((resolve, reject) =>
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    }),
  );
  target.hostname = '127.0.0.1';
  target.port = String(address.port);
  const producer = createBullMqNewsQueue({
    redisUrl: target.toString(),
    logger: pino({ enabled: false }),
  });

  try {
    await expect(producer.start()).rejects.toBeInstanceOf(Error);
    await expect(
      producer.enqueueCollect({
        sourceKey: 'test-source',
        triggeredBy: 'manual',
        requestedAt: '2026-12-06T12:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(Error);
    await new Promise<void>((resolve) => server.listen(address.port, '127.0.0.1', resolve));
    await expect(producer.start()).resolves.toBeUndefined();
    const sourceKey = `recovery-${randomUUID()}`;

    await producer.scheduleRecurringCollect({ sourceKey, intervalMinutes: 2 });
    await expect(producer.removeRecurringCollect(sourceKey)).resolves.toBeUndefined();
  } finally {
    await producer.stop();

    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        }),
      );
  }
});
