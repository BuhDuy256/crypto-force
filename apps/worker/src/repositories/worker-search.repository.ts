import { createHash, randomUUID } from 'node:crypto';
import {
  SEARCH_CANDIDATE_TIMEOUT_MS,
  SEARCH_PAUSED_TTL_MS,
  applyAcceptance,
  collectStopReasons,
  decideAdmission,
  decideCandidateRetry,
  decideDrain,
  searchActiveMs,
  searchCandidateName,
  type SearchLoopContext,
  type SearchLoopState,
  type SearchLoopTransition,
} from '@crypto-force/engine';
import {
  searchActivitySchema,
  searchEvaluationContextSchema,
  searchInputStateSchema,
  searchStatusSchema,
  type ExecutableStrategyDefinition,
  type SearchActivity,
  type SearchConfiguration,
  type SearchEvaluationContext,
  type SearchStatus,
} from '@crypto-force/shared';
import type { Pool, PoolClient } from 'pg';
import type { EncodedCandleSnapshot } from '../search/candle-snapshot-codec';

export type SearchAttemptOutcomeInput =
  | {
      kind: 'success';
      metrics: {
        score: number;
        netReturnPercent: number;
        maxDrawdownPercent: number;
        winRatePercent: number;
        totalTrades: number;
        profitFactor: number | null;
        sharpeRatio: number | null;
      };
    }
  | {
      kind: 'failure';
      failure: 'transient' | 'deterministic' | 'timeout' | 'permission';
      code: string;
      message: string;
    };

export interface SearchCoordinatorView {
  sessionId: string;
  userId: string;
  status: SearchStatus;
  activity: SearchActivity;
  commandRevision: bigint;
  eventRevision: bigint;
  coordinatorEpoch: bigint;
  configuration: SearchConfiguration;
  evaluation: SearchEvaluationContext;
  snapshotId: string;
  inputState: 'loading' | 'ready' | 'failed';
  buildDigest: string;
  nodeMajor: number;
  requiredWarmupBars: number;
  domainSize: bigint;
  emitted: number;
  acceptedSequence: number;
  unfinished: number;
  infraRetryCount: number;
}

type SearchAdmissionResult =
  | { kind: 'admitted'; candidateId: string; attemptToken: string; dispatchId: string }
  | { kind: 'replayed' }
  | { kind: 'mismatch' }
  | { kind: 'fenced' }
  | {
      kind: 'rejected';
      reason:
        'stopped' | 'domain_exhausted' | 'budget' | 'safety_cap' | 'round_full' | 'input_not_ready';
    };

interface StartedSearchAttempt {
  kind: 'started';
  sessionId: string;
  userId: string;
  candidateId: string;
  attemptNo: number;
  coordinatorEpoch: bigint;
  deadlineAt: Date;
  definition: unknown;
  snapshotId: string;
  buildDigest: string;
  evaluation: SearchEvaluationContext;
  warmupCount: number;
  candleDigest: string;
}

export interface WorkerSearchRepository {
  acquireLease(input: {
    sessionId: string;
    coordinatorId: string;
  }): Promise<
    { kind: 'acquired'; coordinatorEpoch: bigint } | { kind: 'held' } | { kind: 'ended' }
  >;
  renewLease(input: {
    sessionId: string;
    coordinatorId: string;
    coordinatorEpoch: bigint;
  }): Promise<'renewed' | 'lost'>;
  loadCoordinatorView(sessionId: string): Promise<SearchCoordinatorView | null>;
  publishInput(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
    snapshot: EncodedCandleSnapshot;
    warmupCount: number;
  }): Promise<'published' | 'fenced'>;
  failSession(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
    failureCode: string;
  }): Promise<'failed' | 'fenced'>;
  admitCandidate(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
    candidate: { sequence: number; identity: string; definition: ExecutableStrategyDefinition };
  }): Promise<SearchAdmissionResult>;
  startAttempt(input: {
    attemptToken: string;
    coordinatorEpoch: bigint;
  }): Promise<StartedSearchAttempt | { kind: 'fenced' }>;
  recordCompletion(input: {
    attemptToken: string;
    coordinatorEpoch: bigint;
    outcome: SearchAttemptOutcomeInput;
  }): Promise<'recorded' | 'duplicate' | 'fenced'>;
  applyAcceptedPrefix(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
  }): Promise<{ applied: number; transition: SearchLoopTransition | { kind: 'fenced' } }>;
  settleSession(input: {
    sessionId: string;
    coordinatorEpoch: bigint;
    inputLoading: boolean;
  }): Promise<'running' | 'pausing' | 'paused' | 'completed' | 'fenced'>;
}

type Row = Record<string, unknown>;

function textOf(row: Row, column: string): string {
  const value = row[column];

  if (typeof value !== 'string') throw new Error(`The Search ledger column ${column} is not text.`);

  return value;
}

function optionalTextOf(row: Row, column: string): string | null {
  const value = row[column];

  if (value === null || value === undefined) return null;

  if (typeof value !== 'string') throw new Error(`The Search ledger column ${column} is not text.`);

  return value;
}

function numericOf(value: unknown): number {
  const result =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;

  if (!Number.isFinite(result)) {
    throw new Error('The Search ledger numeric value is not a finite number.');
  }

  return result;
}

function optionalNumericOf(value: unknown): number | null {
  if (value === null || value === undefined) return null;

  return numericOf(value);
}

function countOf(row: Row, column: string): number {
  const result = numericOf(row[column]);

  if (!Number.isSafeInteger(result)) {
    throw new Error(`The Search ledger column ${column} is not an integer count.`);
  }

  return result;
}

function bigintOf(value: unknown): bigint {
  if (typeof value === 'bigint') return value;

  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);

  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  throw new Error('The Search ledger counter is not a nonnegative integer.');
}

function dateOf(row: Row, column: string): Date {
  const value = row[column];

  if (!(value instanceof Date))
    throw new Error(`The Search ledger column ${column} is not a timestamp.`);

  return value;
}

function optionalDateOf(row: Row, column: string): Date | null {
  const value = row[column];

  if (value === null || value === undefined) return null;

  if (!(value instanceof Date)) {
    throw new Error(`The Search ledger column ${column} is not a timestamp.`);
  }

  return value;
}

function nodeMajorOf(manifest: unknown): number {
  if (typeof manifest !== 'object' || manifest === null) {
    throw new Error('The snapshot build manifest is not an object.');
  }
  const value = (manifest as Row).nodeMajor;

  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error('The snapshot build manifest has no Node major.');
  }

  return value;
}

function loopStateOf(row: Row, now: Date): SearchLoopState {
  return {
    emitted: countOf(row, 'emitted_count'),
    acceptedSequence: countOf(row, 'accepted_sequence'),
    evaluated: countOf(row, 'evaluated_count'),
    failed: countOf(row, 'failed_count'),
    reserved: countOf(row, 'reserved_count'),
    roundNumber: countOf(row, 'round_number'),
    roundAdmitted: countOf(row, 'round_admitted'),
    roundApplied: countOf(row, 'round_applied'),
    roundBestScore: optionalNumericOf(row.round_best_score),
    bestScore: optionalNumericOf(row.best_score),
    stagnantRounds: countOf(row, 'stagnant_rounds'),
    failureStreak: countOf(row, 'failure_streak'),
    activeMsAtNow: searchActiveMs({
      activeMs: countOf(row, 'active_ms'),
      activeSince: optionalDateOf(row, 'active_since'),
      now,
    }),
  };
}

function loopContextOf(configuration: SearchConfiguration, domainSize: string): SearchLoopContext {
  if (!/^\d+$/.test(domainSize)) throw new Error('The snapshot domain size is not an integer.');

  return { stopConditions: configuration.stopConditions, domainSize: BigInt(domainSize) };
}

function configurationOf(value: unknown): SearchConfiguration {
  if (typeof value !== 'object' || value === null) {
    throw new Error('The snapshot configuration is not an object.');
  }

  return value as SearchConfiguration;
}

function isRunning(status: SearchStatus): boolean {
  return status === 'running' || status === 'pausing';
}

async function inTransaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await run(client);

    await client.query('COMMIT');

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function databaseNow(client: PoolClient): Promise<Date> {
  const result = await client.query<{ now: Date }>('SELECT statement_timestamp() AS now');
  const row = result.rows[0];

  if (!row) throw new Error('The database did not return a timestamp.');

  return row.now;
}

async function lockUserForSession(client: PoolClient, sessionId: string): Promise<void> {
  await client.query(
    `SELECT 1 FROM "user" u JOIN search_sessions s ON s.user_id = u.id
     WHERE s.id = $1 FOR KEY SHARE OF u`,
    [sessionId],
  );
}

async function lockSession(client: PoolClient, sessionId: string): Promise<Row | null> {
  const result = await client.query<Row>('SELECT * FROM search_sessions WHERE id = $1 FOR UPDATE', [
    sessionId,
  ]);

  return result.rows[0] ?? null;
}

async function lockCandidate(client: PoolClient, candidateId: string): Promise<Row | null> {
  const result = await client.query<Row>(
    'SELECT * FROM search_candidates WHERE id = $1 FOR UPDATE',
    [candidateId],
  );

  return result.rows[0] ?? null;
}

async function lockAttempt(client: PoolClient, attemptToken: string): Promise<Row | null> {
  const result = await client.query<Row>(
    'SELECT * FROM search_attempts WHERE attempt_token = $1 FOR UPDATE',
    [attemptToken],
  );

  return result.rows[0] ?? null;
}

async function attemptContext(
  client: PoolClient,
  attemptToken: string,
): Promise<{ sessionId: string; candidateId: string } | null> {
  const result = await client.query<Row>(
    `SELECT c.session_id, a.candidate_id
     FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id
     WHERE a.attempt_token = $1`,
    [attemptToken],
  );
  const row = result.rows[0];

  if (!row) return null;

  return { sessionId: textOf(row, 'session_id'), candidateId: textOf(row, 'candidate_id') };
}

async function loadSnapshot(
  client: PoolClient,
  snapshotId: string,
  lock: boolean,
): Promise<Row | null> {
  const result = await client.query<Row>(
    `SELECT * FROM search_snapshots WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [snapshotId],
  );

  return result.rows[0] ?? null;
}

async function finishSession(
  client: PoolClient,
  sessionId: string,
  status: 'completed' | 'failed',
  reasons: readonly string[],
  failureCode: string | null,
): Promise<void> {
  await client.query('SELECT search_finish_session($1, $2, $3::jsonb, $4)', [
    sessionId,
    status,
    JSON.stringify(reasons),
    failureCode,
  ]);
}

async function updateCandidateSuccess(
  client: PoolClient,
  candidateId: string,
  attemptNo: number,
  metrics: {
    score: number;
    netReturnPercent: number;
    maxDrawdownPercent: number;
    winRatePercent: number;
    totalTrades: number;
    profitFactor: number | null;
    sharpeRatio: number | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE search_candidates SET
       state = 'accepted_success', accepted_attempt_no = $2, accepted_at = statement_timestamp(),
       budget_reserved = false, score = $3, net_return_percent = $4, max_drawdown_percent = $5,
       win_rate_percent = $6, total_trades = $7, metrics_json = $8::jsonb
     WHERE id = $1`,
    [
      candidateId,
      attemptNo,
      String(metrics.score),
      String(metrics.netReturnPercent),
      String(metrics.maxDrawdownPercent),
      String(metrics.winRatePercent),
      String(metrics.totalTrades),
      JSON.stringify(metrics),
    ],
  );
}

async function updateCandidateFailure(
  client: PoolClient,
  candidateId: string,
  attemptNo: number,
  code: string,
  reason: string,
): Promise<void> {
  await client.query(
    `UPDATE search_candidates SET
       state = 'accepted_failure', accepted_attempt_no = $2, accepted_at = statement_timestamp(),
       budget_reserved = false, failure_code = $3, failure_reason = $4
     WHERE id = $1`,
    [candidateId, attemptNo, code, reason],
  );
}

function successMetricsFrom(value: unknown): {
  score: number;
  totalTrades: number;
  metrics: Extract<SearchAttemptOutcomeInput, { kind: 'success' }>['metrics'];
} {
  if (typeof value !== 'object' || value === null) {
    throw new Error('The completed Search attempt has no metrics.');
  }
  const row = value as Row;
  const metrics = {
    score: numericOf(row.score),
    netReturnPercent: numericOf(row.netReturnPercent),
    maxDrawdownPercent: numericOf(row.maxDrawdownPercent),
    winRatePercent: numericOf(row.winRatePercent),
    totalTrades: countOf(row, 'totalTrades'),
    profitFactor: optionalNumericOf(row.profitFactor),
    sharpeRatio: optionalNumericOf(row.sharpeRatio),
  };

  return { score: metrics.score, totalTrades: metrics.totalTrades, metrics };
}

export function createWorkerSearchRepository(pool: Pool): WorkerSearchRepository {
  return {
    async acquireLease({ sessionId, coordinatorId }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session) return { kind: 'ended' } as const;
        const status = searchStatusSchema.parse(session.status);

        if (!isRunning(status)) return { kind: 'ended' } as const;
        const leaseUntil = optionalDateOf(session, 'lease_until');
        const now = await databaseNow(client);

        if (leaseUntil !== null && leaseUntil.getTime() > now.getTime()) {
          return { kind: 'held' } as const;
        }
        const coordinatorEpoch = bigintOf(session.coordinator_epoch) + 1n;

        await client.query(
          `UPDATE search_sessions SET coordinator_epoch = $2::bigint, coordinator_id = $3,
             lease_until = statement_timestamp() + interval '30 seconds'
           WHERE id = $1`,
          [sessionId, String(coordinatorEpoch), coordinatorId],
        );

        return { kind: 'acquired', coordinatorEpoch } as const;
      });
    },

    async renewLease({ sessionId, coordinatorId, coordinatorEpoch }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session) return 'lost';

        if (!isRunning(searchStatusSchema.parse(session.status))) return 'lost';

        if (optionalTextOf(session, 'coordinator_id') !== coordinatorId) return 'lost';

        if (bigintOf(session.coordinator_epoch) !== coordinatorEpoch) return 'lost';
        await client.query(
          `UPDATE search_sessions SET lease_until = statement_timestamp() + interval '30 seconds'
           WHERE id = $1`,
          [sessionId],
        );

        return 'renewed';
      });
    },

    async loadCoordinatorView(sessionId) {
      const result = await pool.query<Row>(
        `SELECT s.id, s.user_id, s.status, s.activity, s.command_revision, s.event_revision,
                s.coordinator_epoch, s.emitted_count, s.accepted_sequence, s.infra_retry_count,
                sn.id AS snapshot_id, sn.input_state, sn.build_digest, sn.build_manifest_json,
                sn.required_warmup_bars, sn.domain_size, sn.configuration_json, sn.evaluation_json,
                (SELECT count(*) FROM search_candidates c
                  WHERE c.session_id = s.id AND c.state IN ('pending', 'completed')) AS unfinished
         FROM search_sessions s
         JOIN search_snapshots sn ON sn.id = s.snapshot_id
         WHERE s.id = $1`,
        [sessionId],
      );
      const row = result.rows[0];

      if (!row) return null;

      return {
        sessionId: textOf(row, 'id'),
        userId: textOf(row, 'user_id'),
        status: searchStatusSchema.parse(row.status),
        activity: searchActivitySchema.parse(row.activity),
        commandRevision: bigintOf(row.command_revision),
        eventRevision: bigintOf(row.event_revision),
        coordinatorEpoch: bigintOf(row.coordinator_epoch),
        configuration: configurationOf(row.configuration_json),
        evaluation: searchEvaluationContextSchema.parse(row.evaluation_json),
        snapshotId: textOf(row, 'snapshot_id'),
        inputState: searchInputStateSchema.parse(row.input_state),
        buildDigest: textOf(row, 'build_digest'),
        nodeMajor: nodeMajorOf(row.build_manifest_json),
        requiredWarmupBars: countOf(row, 'required_warmup_bars'),
        domainSize: BigInt(textOf(row, 'domain_size')),
        emitted: countOf(row, 'emitted_count'),
        acceptedSequence: countOf(row, 'accepted_sequence'),
        unfinished: countOf(row, 'unfinished'),
        infraRetryCount: countOf(row, 'infra_retry_count'),
      };
    },

    async publishInput({ sessionId, coordinatorEpoch, snapshot, warmupCount }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session) return 'fenced';

        if (bigintOf(session.coordinator_epoch) !== coordinatorEpoch) return 'fenced';

        if (!isRunning(searchStatusSchema.parse(session.status))) return 'fenced';
        const snapshotId = textOf(session, 'snapshot_id');
        const stored = await loadSnapshot(client, snapshotId, true);

        if (!stored || stored.input_state !== 'loading') return 'fenced';

        for (const chunk of snapshot.chunks) {
          await client.query(
            `INSERT INTO search_candle_chunks
               (snapshot_id, chunk_index, payload, candle_count, payload_digest)
             VALUES ($1, $2, $3, $4, $5)`,
            [snapshotId, chunk.chunkIndex, chunk.payload, chunk.candleCount, chunk.payloadDigest],
          );
        }
        await client.query(
          `UPDATE search_snapshots SET input_state = 'ready', ready_at = statement_timestamp(),
             candle_digest = $2, candle_format = $3, candle_count = $4, warmup_count = $5,
             first_open_time_ms = $6, last_open_time_ms = $7
           WHERE id = $1 AND input_state = 'loading'`,
          [
            snapshotId,
            snapshot.digest,
            snapshot.format,
            snapshot.count,
            warmupCount,
            snapshot.firstOpenTimeMs,
            snapshot.lastOpenTimeMs,
          ],
        );
        await client.query(
          `UPDATE search_sessions SET activity = NULL, event_revision = event_revision + 1
           WHERE id = $1`,
          [sessionId],
        );

        return 'published';
      });
    },

    async failSession({ sessionId, coordinatorEpoch, failureCode }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session || bigintOf(session.coordinator_epoch) !== coordinatorEpoch) {
          return 'fenced';
        }
        const status = searchStatusSchema.parse(session.status);

        if (status !== 'running' && status !== 'pausing' && status !== 'paused') {
          return 'fenced';
        }
        await finishSession(client, sessionId, 'failed', [], failureCode);

        return 'failed';
      });
    },

    async admitCandidate({ sessionId, coordinatorEpoch, candidate }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session) return { kind: 'fenced' } as const;

        if (bigintOf(session.coordinator_epoch) !== coordinatorEpoch) {
          return { kind: 'fenced' } as const;
        }

        if (searchStatusSchema.parse(session.status) !== 'running') {
          return { kind: 'fenced' } as const;
        }
        const emitted = countOf(session, 'emitted_count');

        if (candidate.sequence <= emitted) {
          const stored = await client.query<Row>(
            'SELECT identity FROM search_candidates WHERE session_id = $1 AND sequence = $2',
            [sessionId, candidate.sequence],
          );

          if (stored.rows[0]?.identity === candidate.identity) return { kind: 'replayed' } as const;
          await finishSession(client, sessionId, 'failed', [], 'REPLAY_MISMATCH');

          return { kind: 'mismatch' } as const;
        }

        if (candidate.sequence > emitted + 1) {
          throw new Error('Search admission sequence gap.');
        }

        const snapshot = await loadSnapshot(client, textOf(session, 'snapshot_id'), false);

        if (!snapshot) throw new Error('The Search snapshot is missing.');

        if (snapshot.input_state !== 'ready') {
          return { kind: 'rejected', reason: 'input_not_ready' } as const;
        }
        const configuration = configurationOf(snapshot.configuration_json);
        const context = loopContextOf(configuration, textOf(snapshot, 'domain_size'));
        const now = await databaseNow(client);
        const decision = decideAdmission(loopStateOf(session, now), context);

        if (!decision.admit) return { kind: 'rejected', reason: decision.reason } as const;

        const candidateId = randomUUID();
        const attemptToken = randomUUID();

        await client.query(
          `INSERT INTO search_candidates
             (id, user_id, session_id, sequence, round_number, identity, identity_digest,
              definition_json, name_snapshot, state, current_attempt_no, budget_reserved)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, 'pending', 1, true)`,
          [
            candidateId,
            textOf(session, 'user_id'),
            sessionId,
            candidate.sequence,
            decision.roundNumber,
            candidate.identity,
            createHash('sha256').update(candidate.identity, 'utf8').digest('hex'),
            JSON.stringify(candidate.definition),
            searchCandidateName(candidate.definition),
          ],
        );
        await client.query(
          `INSERT INTO search_attempts
             (candidate_id, attempt_no, coordinator_epoch, attempt_token, state)
           VALUES ($1, 1, $2::bigint, $3, 'pending')`,
          [candidateId, String(coordinatorEpoch), attemptToken],
        );
        const dispatch = await client.query<Row>(
          `INSERT INTO search_dispatch (session_id, candidate_id, attempt_no, kind, dedup_key, state)
           VALUES ($1, $2, 1, 'evaluate', $3, 'pending') RETURNING id`,
          [sessionId, candidateId, `evaluate:${candidateId}:1`],
        );

        await client.query(
          `UPDATE search_sessions SET emitted_count = $2, reserved_count = $3, round_number = $4,
             round_admitted = $5, event_revision = event_revision + 1
           WHERE id = $1`,
          [
            sessionId,
            decision.state.emitted,
            decision.state.reserved,
            decision.state.roundNumber,
            decision.state.roundAdmitted,
          ],
        );

        return {
          kind: 'admitted',
          candidateId,
          attemptToken,
          dispatchId: textOf(dispatch.rows[0] ?? {}, 'id'),
        } as const;
      });
    },

    async startAttempt({ attemptToken, coordinatorEpoch }) {
      return inTransaction(pool, async (client) => {
        const context = await attemptContext(client, attemptToken);

        if (!context) return { kind: 'fenced' } as const;
        await lockUserForSession(client, context.sessionId);
        const session = await lockSession(client, context.sessionId);

        if (!session) return { kind: 'fenced' } as const;
        const candidate = await lockCandidate(client, context.candidateId);

        if (!candidate) return { kind: 'fenced' } as const;
        const attempt = await lockAttempt(client, attemptToken);

        if (!attempt) return { kind: 'fenced' } as const;

        if (optionalTextOf(attempt, 'state') !== 'pending') return { kind: 'fenced' } as const;

        if (bigintOf(attempt.coordinator_epoch) !== coordinatorEpoch) {
          return { kind: 'fenced' } as const;
        }

        if (!isRunning(searchStatusSchema.parse(session.status))) {
          return { kind: 'fenced' } as const;
        }

        if (bigintOf(session.coordinator_epoch) !== coordinatorEpoch) {
          return { kind: 'fenced' } as const;
        }

        const started = await client.query<Row>(
          `UPDATE search_attempts SET state = 'running', started_at = statement_timestamp(),
             deadline_at = statement_timestamp() + ($3::integer * interval '1 millisecond')
           WHERE candidate_id = $1 AND attempt_no = $2
           RETURNING started_at, deadline_at`,
          [context.candidateId, countOf(attempt, 'attempt_no'), SEARCH_CANDIDATE_TIMEOUT_MS],
        );
        const attemptRow = started.rows[0];

        if (!attemptRow) throw new Error('The Search attempt did not start.');
        await client.query(
          `UPDATE search_sessions SET activity = NULL, event_revision = event_revision + 1
           WHERE id = $1 AND activity IN ('waiting_for_capacity', 'recovering')`,
          [context.sessionId],
        );
        const snapshot = await loadSnapshot(client, textOf(session, 'snapshot_id'), false);

        if (!snapshot) throw new Error('The Search snapshot is missing.');

        return {
          kind: 'started',
          sessionId: context.sessionId,
          userId: textOf(session, 'user_id'),
          candidateId: context.candidateId,
          attemptNo: countOf(attempt, 'attempt_no'),
          coordinatorEpoch,
          deadlineAt: dateOf(attemptRow, 'deadline_at'),
          definition: candidate.definition_json,
          snapshotId: textOf(session, 'snapshot_id'),
          buildDigest: textOf(snapshot, 'build_digest'),
          evaluation: searchEvaluationContextSchema.parse(snapshot.evaluation_json),
          warmupCount: countOf(snapshot, 'warmup_count'),
          candleDigest: textOf(snapshot, 'candle_digest'),
        } as const;
      });
    },

    async recordCompletion({ attemptToken, coordinatorEpoch, outcome }) {
      return inTransaction(pool, async (client) => {
        const context = await attemptContext(client, attemptToken);

        if (!context) return 'fenced';
        await lockUserForSession(client, context.sessionId);
        const session = await lockSession(client, context.sessionId);

        if (!session) return 'fenced';
        const candidate = await lockCandidate(client, context.candidateId);

        if (!candidate) return 'fenced';
        const attempt = await lockAttempt(client, attemptToken);

        if (!attempt) return 'fenced';

        if (optionalTextOf(attempt, 'state') === 'completed') return 'duplicate';

        if (optionalTextOf(attempt, 'state') !== 'running') return 'fenced';

        if (optionalTextOf(candidate, 'state') !== 'pending') return 'fenced';

        if (bigintOf(attempt.coordinator_epoch) !== coordinatorEpoch) return 'fenced';

        if (bigintOf(session.coordinator_epoch) !== coordinatorEpoch) return 'fenced';

        const candidateId = context.candidateId;
        const attemptNo = countOf(attempt, 'attempt_no');

        if (outcome.kind === 'success') {
          const metrics = outcome.metrics;
          const finite = [
            metrics.score,
            metrics.netReturnPercent,
            metrics.maxDrawdownPercent,
            metrics.winRatePercent,
            metrics.totalTrades,
            ...(metrics.profitFactor === null ? [] : [metrics.profitFactor]),
            ...(metrics.sharpeRatio === null ? [] : [metrics.sharpeRatio]),
          ].every(Number.isFinite);

          if (!finite || !Number.isSafeInteger(metrics.totalTrades)) {
            await client.query(
              `UPDATE search_attempts SET state = 'completed', completed_at = statement_timestamp(),
                 outcome = 'final_failure', failure_code = $3, failure_reason = $4
               WHERE candidate_id = $1 AND attempt_no = $2`,
              [
                candidateId,
                attemptNo,
                'INVALID_METRICS',
                'The engine returned non-finite metrics.',
              ],
            );
            await client.query(
              `UPDATE search_candidates SET state = 'completed', failure_code = $2,
                 failure_reason = $3 WHERE id = $1`,
              [candidateId, 'INVALID_METRICS', 'The engine returned non-finite metrics.'],
            );

            return 'recorded';
          }
          await client.query(
            `UPDATE search_attempts SET state = 'completed', completed_at = statement_timestamp(),
               outcome = 'success', metrics_json = $3::jsonb
             WHERE candidate_id = $1 AND attempt_no = $2`,
            [candidateId, attemptNo, JSON.stringify(metrics)],
          );
          await client.query("UPDATE search_candidates SET state = 'completed' WHERE id = $1", [
            candidateId,
          ]);

          return 'recorded';
        }

        const retry = decideCandidateRetry(attemptNo, outcome.failure);

        if (retry.retry) {
          await client.query(
            `UPDATE search_attempts SET state = 'completed', completed_at = statement_timestamp(),
               outcome = 'transient_failure', retry_kind = 'candidate',
               retry_at = statement_timestamp() + ($4::integer * interval '1 millisecond'),
               failure_code = $3, failure_reason = $5
             WHERE candidate_id = $1 AND attempt_no = $2`,
            [candidateId, attemptNo, outcome.code, retry.delayMs, outcome.message],
          );

          return 'recorded';
        }
        await client.query(
          `UPDATE search_attempts SET state = 'completed', completed_at = statement_timestamp(),
             outcome = 'final_failure', failure_code = $3, failure_reason = $4
           WHERE candidate_id = $1 AND attempt_no = $2`,
          [candidateId, attemptNo, outcome.code, outcome.message],
        );
        await client.query(
          `UPDATE search_candidates SET state = 'completed', failure_code = $2, failure_reason = $3
           WHERE id = $1`,
          [candidateId, outcome.code, outcome.message],
        );

        return 'recorded';
      });
    },

    async applyAcceptedPrefix({ sessionId, coordinatorEpoch }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session || bigintOf(session.coordinator_epoch) !== coordinatorEpoch) {
          return { applied: 0, transition: { kind: 'fenced' as const } };
        }

        if (!isRunning(searchStatusSchema.parse(session.status))) {
          return { applied: 0, transition: { kind: 'fenced' as const } };
        }
        const snapshot = await loadSnapshot(client, textOf(session, 'snapshot_id'), false);

        if (!snapshot) throw new Error('The Search snapshot is missing.');
        const configuration = configurationOf(snapshot.configuration_json);
        const context = loopContextOf(configuration, textOf(snapshot, 'domain_size'));
        const now = await databaseNow(client);

        let state = loopStateOf(session, now);
        let applied = 0;
        let acceptedSuccess = false;
        let transition: SearchLoopTransition = { kind: 'continue' };

        for (;;) {
          const candidateResult = await client.query<Row>(
            `SELECT id, sequence FROM search_candidates
             WHERE session_id = $1 AND sequence = $2 AND state = 'completed' FOR UPDATE`,
            [sessionId, state.acceptedSequence + 1],
          );
          const candidate = candidateResult.rows[0];

          if (!candidate) break;
          const candidateId = textOf(candidate, 'id');
          const attemptResult = await client.query<Row>(
            `SELECT attempt_no, outcome, metrics_json, failure_code, failure_reason
             FROM search_attempts
             WHERE candidate_id = $1 AND state = 'completed' AND outcome IS NOT NULL
             ORDER BY attempt_no DESC LIMIT 1 FOR UPDATE`,
            [candidateId],
          );
          const attempt = attemptResult.rows[0];

          if (!attempt) throw new Error('A completed Search candidate has no completed attempt.');
          const attemptNo = countOf(attempt, 'attempt_no');

          if (optionalTextOf(attempt, 'outcome') === 'success') {
            const success = successMetricsFrom(attempt.metrics_json);
            const result = applyAcceptance(
              state,
              { kind: 'success', score: success.score, totalTrades: success.totalTrades },
              context,
            );

            if (result.applied) {
              await updateCandidateSuccess(client, candidateId, attemptNo, success.metrics);
              state = result.state;
              applied += 1;
              acceptedSuccess = true;
            }
            transition = result.transition;
          } else {
            const result = applyAcceptance(state, { kind: 'failure' }, context);

            if (result.applied) {
              await updateCandidateFailure(
                client,
                candidateId,
                attemptNo,
                optionalTextOf(attempt, 'failure_code') ?? 'CANDIDATE_FAILURE',
                optionalTextOf(attempt, 'failure_reason') ?? 'The candidate evaluation failed.',
              );
              state = result.state;
              applied += 1;
            }
            transition = result.transition;
          }

          if (transition.kind !== 'continue') break;
        }

        if (applied > 0) {
          await client.query(
            `UPDATE search_sessions SET
               emitted_count = $2, accepted_sequence = $3, evaluated_count = $4, failed_count = $5,
               reserved_count = $6, round_number = $7, round_admitted = $8, round_applied = $9,
               round_best_score = $10, best_score = $11, stagnant_rounds = $12, failure_streak = $13,
               infra_retry_count = CASE WHEN $14 THEN 0 ELSE infra_retry_count END,
               event_revision = event_revision + 1
             WHERE id = $1`,
            [
              sessionId,
              state.emitted,
              state.acceptedSequence,
              state.evaluated,
              state.failed,
              state.reserved,
              state.roundNumber,
              state.roundAdmitted,
              state.roundApplied,
              state.roundBestScore === null ? null : String(state.roundBestScore),
              state.bestScore === null ? null : String(state.bestScore),
              state.stagnantRounds,
              state.failureStreak,
              acceptedSuccess,
            ],
          );
        }

        if (transition.kind === 'completed') {
          await finishSession(client, sessionId, 'completed', transition.reasons, null);
        } else if (transition.kind === 'failed') {
          await finishSession(client, sessionId, 'failed', [], 'CANDIDATE_FAILURE_STREAK');
        }

        return { applied, transition };
      });
    },

    async settleSession({ sessionId, coordinatorEpoch, inputLoading }) {
      return inTransaction(pool, async (client) => {
        await lockUserForSession(client, sessionId);
        const session = await lockSession(client, sessionId);

        if (!session || bigintOf(session.coordinator_epoch) !== coordinatorEpoch) {
          return 'fenced';
        }
        const status = searchStatusSchema.parse(session.status);

        if (status !== 'running' && status !== 'pausing' && status !== 'paused') return 'fenced';
        const snapshot = await loadSnapshot(client, textOf(session, 'snapshot_id'), false);

        if (!snapshot) throw new Error('The Search snapshot is missing.');
        const configuration = configurationOf(snapshot.configuration_json);
        const context = loopContextOf(configuration, textOf(snapshot, 'domain_size'));
        const now = await databaseNow(client);
        const state = loopStateOf(session, now);

        const reasons = collectStopReasons(state, context);

        if (reasons.length > 0) {
          await finishSession(client, sessionId, 'completed', reasons, null);

          return 'completed';
        }

        if (status === 'paused') return 'paused';

        if (status === 'running') return 'running';

        const unfinished = await client.query<{ count: string }>(
          `SELECT count(*) AS count FROM search_candidates
           WHERE session_id = $1 AND state IN ('pending', 'completed')`,
          [sessionId],
        );
        const decision = decideDrain(state, context, {
          inputLoading,
          unfinished: Number(unfinished.rows[0]?.count ?? '0'),
        });

        if (decision.kind === 'wait') return 'pausing';

        if (decision.kind === 'completed') {
          await finishSession(client, sessionId, 'completed', decision.reasons, null);

          return 'completed';
        }
        await client.query(
          `UPDATE search_sessions SET
             status = 'paused',
             active_ms = active_ms + GREATEST(0, floor(extract(epoch FROM
               (statement_timestamp() - active_since)) * 1000))::bigint,
             active_since = NULL, paused_at = statement_timestamp(),
             paused_expires_at = statement_timestamp() + ($2::integer * interval '1 millisecond'),
             activity = NULL, lease_until = NULL, coordinator_id = NULL,
             command_revision = command_revision + 1, event_revision = event_revision + 1
           WHERE id = $1`,
          [sessionId, SEARCH_PAUSED_TTL_MS],
        );

        return 'paused';
      });
    },
  };
}
