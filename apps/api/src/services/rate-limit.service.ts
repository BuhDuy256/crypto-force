// Application rate limit for the write endpoints (SEC-04). Each account gets a fixed one-minute
// window per bucket, stored in the shared Better Auth `rate_limit` table under an `api:` prefix so
// the keys cannot collide with the library's own keys. A rejection becomes a `429 RATE_LIMITED`
// error that carries `retryAfterSec` for the `X-Retry-After` header.
import { AppError } from '../errors/app-error';
import type { RateLimitRepository } from '../repositories/rate-limit.repository';

export type RateLimitBucket = 'preview' | 'backtest';

export interface RateLimitService {
  assertWithinLimit(bucket: RateLimitBucket, userId: string): Promise<void>;
}

/** A 429 that the error handler can read without a cast. */
export class RateLimitError extends AppError {
  constructor(readonly retryAfterSec: number) {
    super(429, 'RATE_LIMITED', `Too many requests. Try again in ${retryAfterSec} seconds.`);
    this.name = 'RateLimitError';
  }
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10;

const KEY_PREFIX: Record<RateLimitBucket, string> = {
  preview: 'api:preview:',
  backtest: 'api:backtest:',
};

export function createRateLimitService({
  repository,
  now = Date.now,
}: {
  repository: RateLimitRepository;
  now?: () => number;
}): RateLimitService {
  return {
    async assertWithinLimit(bucket, userId) {
      const result = await repository.consume(
        `${KEY_PREFIX[bucket]}${userId}`,
        WINDOW_MS,
        MAX_REQUESTS,
        now(),
      );

      if (result.allowed) return;
      throw new RateLimitError(result.retryAfterSec);
    },
  };
}
