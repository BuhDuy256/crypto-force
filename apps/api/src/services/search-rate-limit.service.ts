import type { RateLimitRepository } from '../repositories/rate-limit.repository';
import { searchFailure } from '../errors/search-error';

export type SearchRateBucket = 'preflight' | 'start' | 'mutation' | 'read';

export function createSearchRateLimitService({
  repository,
  now = Date.now,
}: {
  repository: RateLimitRepository;
  now?: () => number;
}) {
  const limits = { preflight: 10, start: 10, mutation: 60, read: 300 };

  return {
    async assertWithinLimit(bucket: SearchRateBucket, userId: string): Promise<void> {
      const result = await repository.consume(
        `api:search:${bucket}:${userId}`,
        60000,
        limits[bucket],
        now(),
      );

      if (!result.allowed)
        throw searchFailure('RATE_LIMITED', { retryAfterSeconds: result.retryAfterSec });
    },
  };
}
