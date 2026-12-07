import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

export interface WorkerSearchPermitRepository {
  acquirePermit(input: {
    attemptToken: string;
    processIncarnation: string;
    hostId: string;
  }): Promise<{ kind: 'granted'; permitId: string } | { kind: 'wait' } | { kind: 'fenced' }>;
  releasePermit(input: {
    attemptToken: string;
    processIncarnation: string;
    proof: 'thread_idle' | 'thread_terminated';
  }): Promise<'released' | 'already_released' | 'not_found'>;
  releasePermitsOfDeadProcesses(): Promise<number>;
}

export function createWorkerSearchPermitRepository(pool: Pool): WorkerSearchPermitRepository {
  return {
    async acquirePermit({ attemptToken, processIncarnation, hostId }) {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');
        const result = await (async () => {
          const context = (
            await client.query<{ user_id: string; session_id: string; candidate_id: string }>(
              `SELECT s.user_id, s.id AS session_id, c.id AS candidate_id FROM search_attempts a
             JOIN search_candidates c ON c.id = a.candidate_id JOIN search_sessions s ON s.id = c.session_id
             WHERE a.attempt_token = $1`,
              [attemptToken],
            )
          ).rows[0];

          if (!context) return { kind: 'fenced' } as const;
          const user = await client.query('SELECT id FROM "user" WHERE id = $1 FOR KEY SHARE', [
            context.user_id,
          ]);

          if (!user.rowCount) return { kind: 'fenced' } as const;
          const capacity = (
            await client.query<{ limit_count: number }>(
              'SELECT limit_count FROM search_capacity WHERE id = true FOR UPDATE',
            )
          ).rows[0];

          if (!capacity) throw new Error('The Search capacity row is missing.');
          await client.query(
            'INSERT INTO search_account_schedule (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
            [context.user_id],
          );
          const schedule = (
            await client.query<{ limit_count: number }>(
              'SELECT limit_count FROM search_account_schedule WHERE user_id = $1 FOR UPDATE',
              [context.user_id],
            )
          ).rows[0];

          if (!schedule) throw new Error('The Search account schedule is missing.');
          const session = (
            await client.query<{ status: string; coordinator_epoch: string }>(
              'SELECT status, coordinator_epoch FROM search_sessions WHERE id = $1 FOR UPDATE',
              [context.session_id],
            )
          ).rows[0];

          await client.query('SELECT id FROM search_candidates WHERE id = $1 FOR UPDATE', [
            context.candidate_id,
          ]);
          const attempt = (
            await client.query<{ state: string; coordinator_epoch: string; attempt_no: number }>(
              'SELECT state, coordinator_epoch, attempt_no FROM search_attempts WHERE attempt_token = $1 FOR UPDATE',
              [attemptToken],
            )
          ).rows[0];

          if (
            !session ||
            !attempt ||
            attempt.state !== 'pending' ||
            !['running', 'pausing'].includes(session.status) ||
            attempt.coordinator_epoch !== session.coordinator_epoch
          )
            return { kind: 'fenced' } as const;
          const existing = (
            await client.query<{ id: string; state: string; process_incarnation: string }>(
              'SELECT id, state, process_incarnation FROM search_permits WHERE attempt_token = $1 FOR UPDATE',
              [attemptToken],
            )
          ).rows[0];

          if (existing)
            return existing.state === 'held' && existing.process_incarnation === processIncarnation
              ? ({ kind: 'granted', permitId: existing.id } as const)
              : ({ kind: 'fenced' } as const);
          const process = await client.query(
            `SELECT process_incarnation FROM search_worker_processes WHERE process_incarnation = $1
             AND host_id = $2 AND stopped_at IS NULL
             AND heartbeat_at >= statement_timestamp() - interval '30 seconds' FOR SHARE`,
            [processIncarnation, hostId],
          );

          if (!process.rowCount) return { kind: 'fenced' } as const;
          const owner = createHash('sha256').update(context.user_id).digest('hex');
          const counts = (
            await client.query<{ total: string; account: string }>(
              `SELECT count(*) AS total, count(*) FILTER (WHERE owner_account_digest = $1) AS account
             FROM search_permits WHERE state IN ('held', 'quarantined')`,
              [owner],
            )
          ).rows[0];
          const other = await client.query(
            `SELECT b.user_id FROM search_account_schedule b CROSS JOIN search_account_schedule a
             WHERE a.user_id = $1 AND b.user_id <> a.user_id
             AND b.ready_since >= statement_timestamp() - interval '5 seconds'
             AND (SELECT count(*) FROM search_permits p
               WHERE p.owner_account_digest = encode(sha256(convert_to(b.user_id, 'UTF8')), 'hex')
               AND p.state IN ('held', 'quarantined')) < b.limit_count
             AND (b.last_granted_at IS NOT NULL OR a.last_granted_at IS NOT NULL OR b.user_id < a.user_id)
             AND (a.last_granted_at IS NOT NULL AND b.last_granted_at IS NULL
               OR b.last_granted_at < a.last_granted_at
               OR b.last_granted_at IS NOT DISTINCT FROM a.last_granted_at AND b.user_id < a.user_id)
             LIMIT 1`,
            [context.user_id],
          );

          if (
            Number(counts?.total) >= capacity.limit_count ||
            Number(counts?.account) >= schedule.limit_count ||
            other.rowCount
          ) {
            await client.query(
              'UPDATE search_account_schedule SET ready_since = statement_timestamp() WHERE user_id = $1',
              [context.user_id],
            );
            await client.query(
              "UPDATE search_sessions SET activity = 'waiting_for_capacity', event_revision = event_revision + 1 WHERE id = $1 AND activity IS NULL",
              [context.session_id],
            );

            return { kind: 'wait' } as const;
          }
          const permit = (
            await client.query<{ id: string }>(
              `INSERT INTO search_permits (owner_account_digest, session_id, candidate_id, attempt_no,
              attempt_token, process_incarnation, host_id, state)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'held') RETURNING id`,
              [
                owner,
                context.session_id,
                context.candidate_id,
                attempt.attempt_no,
                attemptToken,
                processIncarnation,
                hostId,
              ],
            )
          ).rows[0];

          if (!permit) throw new Error('The Search permit was not inserted.');
          await client.query(
            'UPDATE search_account_schedule SET last_granted_at = statement_timestamp(), ready_since = NULL WHERE user_id = $1',
            [context.user_id],
          );

          return { kind: 'granted', permitId: permit.id } as const;
        })();

        await client.query('COMMIT');

        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async releasePermit({ attemptToken, processIncarnation, proof }) {
      const updated = await pool.query(
        `UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = $3
         WHERE attempt_token = $1 AND process_incarnation = $2 AND state IN ('held', 'quarantined')`,
        [attemptToken, processIncarnation, proof],
      );

      if (updated.rowCount) return 'released';
      const existing = await pool.query(
        'SELECT id FROM search_permits WHERE attempt_token = $1 AND process_incarnation = $2',
        [attemptToken, processIncarnation],
      );

      return existing.rowCount ? 'already_released' : 'not_found';
    },
    async releasePermitsOfDeadProcesses() {
      const result = await pool.query(
        `WITH dead AS (
           UPDATE search_worker_processes SET stopped_at = statement_timestamp()
           WHERE stopped_at IS NULL AND heartbeat_at < statement_timestamp() - interval '30 seconds'
           RETURNING process_incarnation
         ) UPDATE search_permits SET state = 'released', released_at = statement_timestamp(), release_proof = 'process_dead'
           WHERE state IN ('held', 'quarantined') AND process_incarnation IN (SELECT process_incarnation FROM dead)`,
      );

      return result.rowCount ?? 0;
    },
  };
}
