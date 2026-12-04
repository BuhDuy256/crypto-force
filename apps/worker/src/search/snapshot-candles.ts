import type { Pool } from 'pg';
import { decodeCandleSnapshot } from './candle-snapshot-codec';
import { packSearchCandles } from './search-thread-pool';

interface ChunkRow {
  chunk_index: number;
  payload: Buffer;
  candle_count: number;
  payload_digest: string;
}

export function createSnapshotCandleCache({
  pool,
  capacity = 2,
}: {
  pool: Pool;
  capacity?: number;
}): { load(snapshotId: string, candleDigest: string): Promise<Float64Array> } {
  const cache = new Map<string, { digest: string; candles: Float64Array }>();

  return {
    async load(snapshotId, candleDigest) {
      const cached = cache.get(snapshotId);

      if (cached?.digest === candleDigest) {
        cache.delete(snapshotId);
        cache.set(snapshotId, cached);

        return cached.candles;
      }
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
    },
  };
}
