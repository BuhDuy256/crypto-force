// Data access for the API rate limit (SEC-04). The Better Auth table `rate_limit` is shared, so
// every application key carries its own `api:preview:` or `api:backtest:` prefix. One atomic
// upsert owns the fixed window: the first request of a window sets `count = 1`, later requests
// increment it, and an expired window starts again. This module returns plain numbers; the
// service maps a rejection to an HTTP response.
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../database/client';
import { rateLimit } from '../database/schema/auth';

export interface RateLimitConsumeResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimitRepository {
  consume(
    key: string,
    windowMs: number,
    maxRequests: number,
    nowMs: number,
  ): Promise<RateLimitConsumeResult>;
}

export function createRateLimitRepository(db: Database): RateLimitRepository {
  return {
    async consume(key, windowMs, maxRequests, nowMs) {
      const windowStartMs = nowMs - windowMs;
      const [row] = await db
        .insert(rateLimit)
        .values({ id: randomUUID(), key, count: 1, lastRequest: nowMs })
        .onConflictDoUpdate({
          target: rateLimit.key,
          set: {
            count: sql<number>`case
              when ${rateLimit.lastRequest} <= ${windowStartMs} then 1
              else ${rateLimit.count} + 1
            end`,
            lastRequest: sql<number>`case
              when ${rateLimit.lastRequest} <= ${windowStartMs} then ${nowMs}
              else ${rateLimit.lastRequest}
            end`,
          },
        })
        .returning({ count: rateLimit.count, lastRequest: rateLimit.lastRequest });

      if (!row) throw new Error('The rate limit upsert returned no row.');

      if (row.count <= maxRequests) {
        return { allowed: true, retryAfterSec: 0 };
      }

      const remainingMs = Math.max(0, row.lastRequest + windowMs - nowMs);

      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)) };
    },
  };
}
