import { Readable } from 'node:stream';
import type { SearchCandleRepository } from '../repositories/search-action.repository';
import type { SearchConnectionRegistry } from './search-connection-registry';
import { searchFailure } from '../errors/search-error';

export interface SearchCandleStreamService {
  download(input: {
    userId: string;
    sessionId: string;
    authSessionId: string;
    signal: AbortSignal;
  }): Promise<{
    digest: string;
    filename: string;
    body: AsyncIterable<Uint8Array>;
    release(): void;
  }>;
}

export function createSearchCandleStreamService({
  repository,
  registry,
  now = Date.now,
}: {
  repository: SearchCandleRepository;
  registry: SearchConnectionRegistry;
  now?: () => number;
}): SearchCandleStreamService {
  return {
    async download(input) {
      const source = await repository.open(input.userId, input.sessionId, input.authSessionId);
      const slot = await registry.acquire(input.userId, 'download', 2);

      if (!slot) throw searchFailure('RATE_LIMITED', { retryAfterSeconds: 1 });
      const abort = new AbortController();
      const lost = () => {
        abort.abort();
      };

      input.signal.addEventListener('abort', lost, { once: true });
      let checking = false;
      let released = false;

      function release() {
        if (released) return;
        released = true;
        clearInterval(timer);
        input.signal.removeEventListener('abort', lost);
        slot?.();
      }

      const timer = setInterval(() => {
        if (checking || released) return;

        if (source.expiresAt !== null && source.expiresAt.getTime() <= now()) {
          lost();

          return;
        }
        checking = true;
        void repository
          .canRead(input.userId, input.sessionId, input.authSessionId)
          .then((ok) => {
            if (!ok) lost();
          })
          .catch(lost)
          .finally(() => {
            checking = false;
          });
      }, 1000);
      const check = () => {
        if (
          input.signal.aborted ||
          abort.signal.aborted ||
          (source.expiresAt !== null && source.expiresAt.getTime() <= now())
        )
          throw searchFailure('SEARCH_UNAVAILABLE');
      };
      const body: AsyncIterable<Uint8Array> = {
        async *[Symbol.asyncIterator]() {
          try {
            check();
            yield Buffer.from(`${source.format}\0`, 'utf8');

            for (let i = 0; i < source.chunkCount; i++) {
              check();

              if (!(await repository.canRead(input.userId, input.sessionId, input.authSessionId)))
                throw searchFailure('SEARCH_UNAVAILABLE');
              const bytes = await repository.chunk(source.snapshotId, i);

              if (!bytes) throw searchFailure('SEARCH_UNAVAILABLE');
              check();
              yield bytes;
            }
          } finally {
            release();
          }
        },
      };

      abort.signal.addEventListener('abort', release, { once: true });

      return {
        digest: source.digest,
        filename: `search-${input.sessionId}.bin`,
        body: Readable.from(body, { signal: abort.signal }),
        release,
      };
    },
  };
}
