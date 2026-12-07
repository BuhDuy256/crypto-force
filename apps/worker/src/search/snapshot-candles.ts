import type { Pool } from 'pg';
import { decodeCandleSnapshot } from './candle-snapshot-codec';
import { packSearchCandles } from './search-thread-pool';

interface ChunkRow {
  chunk_index: number;
  payload: Buffer;
  candle_count: number;
  payload_digest: string;
}

/**
 * Keeps decoded snapshot candles in memory, least recently used first out.
 * Give one slot for each concurrent evaluation, because each evaluation can use a different snapshot.
 * Concurrent misses for one snapshot share one database read.
 */
export function createSnapshotCandleCache({
  pool,
  capacity,
}: {
  pool: Pick<Pool, 'query'>;
  capacity: number;
}): { load(snapshotId: string, candleDigest: string): Promise<Float64Array> } {
  const cache = new Map<string, { digest: string; candles: Float64Array }>();
  const loading = new Map<string, { digest: string; promise: Promise<Float64Array> }>();

  async function read(snapshotId: string, candleDigest: string): Promise<Float64Array> {
    const rows = await pool.query<ChunkRow>(
      'SELECT chunk_index, payload, candle_count, payload_digest FROM search_candle_chunks WHERE snapshot_id = $1 ORDER BY chunk_index',
      [snapshotId],
    );
    const chunks = rows.rows.map((r) => ({
      chunkIndex: r.chunk_index,
      payload: r.payload,
      candleCount: r.candle_count,
      payloadDigest: r.payload_digest,
    }));
    const candles = packSearchCandles(decodeCandleSnapshot(chunks, candleDigest));

    cache.set(snapshotId, { digest: candleDigest, candles });

    while (cache.size > Math.max(0, capacity)) {
      const first = cache.keys().next();

      if (first.done) break;
      cache.delete(first.value);
    }

    return candles;
  }

  return {
    load(snapshotId, candleDigest) {
      const cached = cache.get(snapshotId);

      if (cached?.digest === candleDigest) {
        cache.delete(snapshotId);
        cache.set(snapshotId, cached);

        return Promise.resolve(cached.candles);
      }
      const pending = loading.get(snapshotId);

      if (pending?.digest === candleDigest) return pending.promise;
      const promise = read(snapshotId, candleDigest).finally(() => {
        if (loading.get(snapshotId)?.promise === promise) loading.delete(snapshotId);
      });

      loading.set(snapshotId, { digest: candleDigest, promise });

      return promise;
    },
  };
}
