import type { ConnectionOptions } from 'bullmq';

export function parseRedisConnectionOptions(
  redisUrl: string,
  mode: 'producer' | 'worker',
): ConnectionOptions {
  const url = new URL(redisUrl);

  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:')
    throw new Error('The Redis protocol is invalid.');
  const db = Number(url.pathname.slice(1) || 0);

  if (!Number.isInteger(db) || db < 0) throw new Error('The Redis database is invalid.');

  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    db,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    ...(mode === 'worker'
      ? { maxRetriesPerRequest: null }
      : { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 3000 }),
  };
}
