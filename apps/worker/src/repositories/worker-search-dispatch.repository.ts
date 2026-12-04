import type { Pool } from 'pg';
import type { SearchBusEvent, SearchJobPayload } from '@crypto-force/shared';

interface DispatchRow {
  id: string;
  session_id: string;
  candidate_id: string | null;
  attempt_no: number | null;
  kind: 'evaluate' | 'coordinate' | 'notify';
  claim_token: string;
}

interface Context {
  user_id: string;
  coordinator_epoch: string;
  command_revision: string;
  attempt_state: string | null;
  attempt_token: string | null;
  attempt_epoch: string | null;
  event_id: string | null;
  event_revision: string | null;
}

export function createWorkerSearchDispatchRepository(pool: Pool) {
  return {
    async claim(limit: number): Promise<DispatchRow[]> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');
        const rows = await client.query<DispatchRow>(
          `WITH due AS (
          SELECT id FROM search_dispatch WHERE
          (state = 'pending' AND available_at <= statement_timestamp()) OR
          (state = 'claimed' AND claim_until < statement_timestamp())
          ORDER BY available_at, id LIMIT $1 FOR UPDATE SKIP LOCKED
        ) UPDATE search_dispatch d SET state = 'claimed', claim_token = gen_random_uuid(),
          claim_until = statement_timestamp() + interval '30 seconds', send_count = send_count + 1
          FROM due WHERE d.id = due.id RETURNING d.*`,
          [limit],
        );

        await client.query('COMMIT');

        return rows.rows;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async payload(row: DispatchRow): Promise<SearchJobPayload | SearchBusEvent | null> {
      const context = (
        await pool.query<Context>(
          `SELECT s.user_id, s.coordinator_epoch, s.command_revision,
        a.state AS attempt_state, a.attempt_token, a.coordinator_epoch AS attempt_epoch,
        n.event_id, n.event_revision
        FROM search_dispatch d JOIN search_sessions s ON s.id = d.session_id
        JOIN "user" u ON u.id = s.user_id
        LEFT JOIN search_attempts a ON a.candidate_id = d.candidate_id AND a.attempt_no = d.attempt_no
        LEFT JOIN search_notifications n ON n.session_id = s.id
        WHERE d.id = $1 AND d.state = 'claimed' AND d.claim_token = $2`,
          [row.id, row.claim_token],
        )
      ).rows[0];

      if (!context) return null;
      const common = { sessionId: row.session_id, userId: context.user_id };

      if (row.kind === 'notify') {
        if (!context.event_id || !context.event_revision) return null;

        return {
          ...common,
          kind: 'terminal',
          eventId: context.event_id,
          eventRevision: context.event_revision,
          commandRevision: context.command_revision,
        };
      }
      const job = { ...common, dispatchId: row.id, enqueuedAt: new Date().toISOString() };

      if (row.kind === 'coordinate')
        return { ...job, kind: 'coordinate', coordinatorEpoch: context.coordinator_epoch };

      if (
        context.attempt_state !== 'pending' ||
        !context.attempt_token ||
        !context.attempt_epoch ||
        !row.candidate_id ||
        row.attempt_no === null
      )
        return null;

      return {
        ...job,
        kind: 'evaluate',
        coordinatorEpoch: context.attempt_epoch,
        candidateId: row.candidate_id,
        attemptNo: row.attempt_no,
        attemptToken: context.attempt_token,
      };
    },
    async finish(row: DispatchRow, state: 'sent' | 'cancelled'): Promise<void> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE search_dispatch SET state = $3, claim_token = NULL, claim_until = NULL
          WHERE id = $1 AND claim_token = $2 AND state = 'claimed'`,
          [row.id, row.claim_token, state],
        );

        if (result.rowCount && state === 'sent' && row.kind === 'notify')
          await client.query(
            `UPDATE search_notifications SET delivered_at = statement_timestamp(), delivery_count = delivery_count + 1 WHERE session_id = $1`,
            [row.session_id],
          );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async retry(row: DispatchRow, code: string): Promise<void> {
      await pool.query(
        `UPDATE search_dispatch SET state = 'pending', available_at = statement_timestamp() + interval '1 second', last_error = $3, claim_token = NULL, claim_until = NULL WHERE id = $1 AND claim_token = $2 AND state = 'claimed'`,
        [row.id, row.claim_token, code],
      );
    },
    async deferEvaluate({
      dispatchId,
      delayMs,
    }: {
      dispatchId: string;
      delayMs: number;
    }): Promise<void> {
      await pool.query(
        `UPDATE search_dispatch SET state = 'pending', available_at = statement_timestamp() + $2 * interval '1 millisecond', claim_token = NULL, claim_until = NULL WHERE id = $1 AND kind = 'evaluate' AND state <> 'cancelled'`,
        [dispatchId, delayMs],
      );
    },
  };
}
