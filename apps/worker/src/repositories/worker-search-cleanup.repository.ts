import type { Pool } from 'pg';

export function createWorkerSearchCleanupRepository(
  pool: Pool,
  protectedDigest: string,
): { sweep(limit: number): Promise<number> } {
  return {
    async sweep(limit) {
      const result = await pool.query<{ deleted: number }>(
        'SELECT search_cleanup_expired($1,$2) AS deleted',
        [limit, protectedDigest],
      );
      const row = result.rows[0];

      if (!row) throw new Error('The Search cleanup result is missing.');

      return row.deleted;
    },
  };
}
