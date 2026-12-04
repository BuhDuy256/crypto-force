import { decideInfrastructureRetry } from '@crypto-force/engine';
import type { Pool, PoolClient } from 'pg';

export interface WorkerSearchRecoveryRepository {
  listCoordinatorCandidates(limit: number): Promise<string[]>;
  recoverAttempts(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
  }): Promise<
    { kind: 'fenced' } | { kind: 'done'; moved: number; superseded: number; failed: boolean }
  >;
  scheduleDueRetries(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
  }): Promise<{ kind: 'fenced' } | { kind: 'done'; scheduled: number }>;
}

interface RecoverySession {
  status: string;
  coordinator_epoch: string;
  infra_retry_count: string;
}

interface Attempt {
  candidate_id: string;
  attempt_no: number;
}

interface RetrySchedule {
  created_at: Date;
  retry_at: Date;
}

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await work(client);

    await client.query('COMMIT');

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function lockSession(
  client: PoolClient,
  sessionId: string,
  epoch: bigint,
): Promise<RecoverySession | null> {
  await client.query(
    'SELECT id FROM "user" WHERE id = (SELECT user_id FROM search_sessions WHERE id = $1) FOR KEY SHARE',
    [sessionId],
  );
  const row = (
    await client.query<RecoverySession>(
      'SELECT status, coordinator_epoch, infra_retry_count FROM search_sessions WHERE id = $1 FOR UPDATE',
      [sessionId],
    )
  ).rows[0];

  if (
    !row ||
    !['running', 'pausing'].includes(row.status) ||
    BigInt(row.coordinator_epoch) !== epoch
  )
    return null;
  await client.query(
    'SELECT id FROM search_candidates WHERE session_id = $1 ORDER BY id FOR UPDATE',
    [sessionId],
  );
  await client.query(
    'SELECT a.candidate_id FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id WHERE c.session_id = $1 ORDER BY a.candidate_id, a.attempt_no FOR UPDATE OF a',
    [sessionId],
  );

  return row;
}

async function insertRetry(
  client: PoolClient,
  sessionId: string,
  epoch: bigint,
  attempt: Attempt,
  kind: 'candidate' | 'infrastructure',
  delayMs: number,
  schedule: RetrySchedule | null = null,
): Promise<void> {
  const number = attempt.attempt_no + 1;

  await client.query(
    `INSERT INTO search_attempts (candidate_id, attempt_no, coordinator_epoch, attempt_token, state, retry_kind, created_at, retry_at)
     VALUES ($1, $2, $3, gen_random_uuid(), 'pending', $4,
       COALESCE($6::timestamptz, statement_timestamp()),
       COALESCE($7::timestamptz, statement_timestamp() + ($5::integer * interval '1 millisecond')))`,
    [
      attempt.candidate_id,
      number,
      String(epoch),
      kind,
      delayMs,
      schedule?.created_at ?? null,
      schedule?.retry_at ?? null,
    ],
  );
  await client.query('UPDATE search_candidates SET current_attempt_no = $2 WHERE id = $1', [
    attempt.candidate_id,
    number,
  ]);
  await client.query(
    `INSERT INTO search_dispatch (session_id, candidate_id, attempt_no, kind, dedup_key, state, available_at)
     SELECT $1, candidate_id, attempt_no, 'evaluate', $4, 'pending', retry_at
     FROM search_attempts WHERE candidate_id = $2 AND attempt_no = $3`,
    [sessionId, attempt.candidate_id, number, `evaluate:${attempt.candidate_id}:${number}`],
  );
}

export function createWorkerSearchRecoveryRepository(pool: Pool): WorkerSearchRecoveryRepository {
  return {
    async listCoordinatorCandidates(limit) {
      const result = await pool.query<{ id: string }>(
        `SELECT id FROM search_sessions WHERE status IN ('running', 'pausing')
         AND (lease_until IS NULL OR lease_until < statement_timestamp())
         ORDER BY lease_until NULLS FIRST, id LIMIT $1`,
        [limit],
      );

      return result.rows.map((row) => row.id);
    },
    async recoverAttempts({ sessionId, coordinatorEpoch }) {
      return transaction(pool, async (client) => {
        const session = await lockSession(client, sessionId, coordinatorEpoch);

        if (!session) return { kind: 'fenced' } as const;
        const pending = await client.query<Attempt>(
          `UPDATE search_attempts a SET coordinator_epoch = $2, attempt_token = gen_random_uuid()
           FROM search_candidates c WHERE c.id = a.candidate_id AND c.session_id = $1
           AND a.state = 'pending' AND a.coordinator_epoch < $2 RETURNING a.candidate_id, a.attempt_no`,
          [sessionId, String(coordinatorEpoch)],
        );

        for (const attempt of pending.rows) {
          await client.query(
            `UPDATE search_dispatch SET state = 'pending', available_at = statement_timestamp(), claim_token = NULL, claim_until = NULL
             WHERE dedup_key = $1`,
            [`evaluate:${attempt.candidate_id}:${attempt.attempt_no}`],
          );
        }
        const recoverable = await client.query<Attempt>(
          `SELECT a.candidate_id, a.attempt_no FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
           WHERE c.session_id = $1 AND a.state = 'running'
           AND NOT EXISTS (SELECT 1 FROM search_permits p WHERE p.attempt_token = a.attempt_token AND p.state IN ('held', 'quarantined'))
           AND (a.coordinator_epoch < $2 OR EXISTS (SELECT 1 FROM search_permits p WHERE p.attempt_token = a.attempt_token AND p.state = 'released'))`,
          [sessionId, String(coordinatorEpoch)],
        );

        if (recoverable.rows.length === 0)
          return {
            kind: 'done',
            moved: pending.rows.length,
            superseded: 0,
            failed: false,
          } as const;
        const retry = decideInfrastructureRetry(Number(session.infra_retry_count));

        if (!retry.retry) {
          await client.query(
            "SELECT search_finish_session($1, 'failed', '[]'::jsonb, 'INFRASTRUCTURE_RETRY_EXHAUSTED')",
            [sessionId],
          );

          return { kind: 'done', moved: pending.rows.length, superseded: 0, failed: true } as const;
        }
        const schedule = (
          await client.query<RetrySchedule>(
            `SELECT statement_timestamp() AS created_at,
            statement_timestamp() + ($1::integer * interval '1 millisecond') AS retry_at`,
            [retry.delayMs],
          )
        ).rows[0];

        if (!schedule) throw new Error('The Search retry schedule is missing.');

        for (const attempt of recoverable.rows) {
          await client.query(
            "UPDATE search_attempts SET state = 'superseded' WHERE candidate_id = $1 AND attempt_no = $2",
            [attempt.candidate_id, attempt.attempt_no],
          );
          await insertRetry(
            client,
            sessionId,
            coordinatorEpoch,
            attempt,
            'infrastructure',
            retry.delayMs,
            schedule,
          );
        }
        await client.query(
          `UPDATE search_sessions SET infra_retry_count = infra_retry_count + 1,
           infra_retry_at = $2::timestamptz,
           activity = 'recovering', event_revision = event_revision + 1 WHERE id = $1`,
          [sessionId, schedule.retry_at],
        );

        return {
          kind: 'done',
          moved: pending.rows.length,
          superseded: recoverable.rows.length,
          failed: false,
        } as const;
      });
    },
    async scheduleDueRetries({ sessionId, coordinatorEpoch }) {
      return transaction(pool, async (client) => {
        if (!(await lockSession(client, sessionId, coordinatorEpoch)))
          return { kind: 'fenced' } as const;
        const due = await client.query<Attempt>(
          `SELECT a.candidate_id, a.attempt_no FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
           WHERE c.session_id = $1 AND c.state = 'pending' AND c.current_attempt_no = a.attempt_no
           AND a.state = 'completed' AND a.outcome = 'transient_failure' AND a.retry_at <= statement_timestamp()
           AND NOT EXISTS (SELECT 1 FROM search_permits p WHERE p.attempt_token = a.attempt_token AND p.state IN ('held', 'quarantined'))`,
          [sessionId],
        );

        for (const attempt of due.rows)
          await insertRetry(client, sessionId, coordinatorEpoch, attempt, 'candidate', 0);

        return { kind: 'done', scheduled: due.rows.length } as const;
      });
    },
  };
}
