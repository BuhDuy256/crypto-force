// Tests the Worker snapshot candle cache with PostgreSQL and a counting query wrapper around the real pool.
// Expected values come from Task 40 root cause 3 (one read per concurrent miss; one retained entry per configured slot).
// Fault evidence: removing in-flight coalescing failed test 1 (2 reads, expected 1); capping eviction at 2 slots failed test 2 (8 reads, expected 4).
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/snapshot-candles.test.ts
import type pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createSnapshotCandleCache } from '../../src/search/snapshot-candles';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
}, 60_000);
afterAll(async () => {
  await pool.end();
});

async function snapshot(): Promise<{ snapshotId: string; digest: string }> {
  const s = await insertSearchSession(pool);
  const row = (
    await pool.query<{ candle_digest: string }>(
      'SELECT candle_digest FROM search_snapshots WHERE id = $1',
      [s.snapshotId],
    )
  ).rows[0];

  if (!row) throw new Error('The fixture snapshot is missing.');

  return { snapshotId: s.snapshotId, digest: row.candle_digest };
}

function countedPool() {
  const query = vi.fn((text: string, values: unknown[]) => pool.query(text, values));

  return { pool: { query } as unknown as pg.Pool, query };
}

it('reads a snapshot one time for concurrent misses', async () => {
  const s = await snapshot();
  const counted = countedPool();
  const cache = createSnapshotCandleCache({ pool: counted.pool, capacity: 2 });

  await Promise.all([cache.load(s.snapshotId, s.digest), cache.load(s.snapshotId, s.digest)]);

  expect(counted.query).toHaveBeenCalledTimes(1);
}, 60_000);
it('keeps one snapshot for each slot of its capacity', async () => {
  const snapshots = [await snapshot(), await snapshot(), await snapshot(), await snapshot()];
  const counted = countedPool();
  const cache = createSnapshotCandleCache({ pool: counted.pool, capacity: 4 });

  for (const s of snapshots) await cache.load(s.snapshotId, s.digest);

  for (const s of snapshots) await cache.load(s.snapshotId, s.digest);
  expect(counted.query).toHaveBeenCalledTimes(4);
}, 60_000);
