// Search ledger storage and row constraints (ADR-025).
// Repository transactions enforce invariants that span multiple rows.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const searchEngineArtifacts = pgTable(
  'search_engine_artifacts',
  {
    digest: text().primaryKey(),
    abiVersion: integer().notNull(),
    engineVersion: text().notNull(),
    byteSize: integer().notNull(),
    bytes: bytea().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('search_engine_artifacts_digest_check', sql`${t.digest} ~ '^[0-9a-f]{64}$'`),
    check('search_engine_artifacts_abi_check', sql`${t.abiVersion} > 0`),
    check('search_engine_artifacts_size_check', sql`${t.byteSize} = octet_length(${t.bytes})`),
  ],
);

export const searchSnapshots = pgTable(
  'search_snapshots',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    inputState: text().notNull(),
    inputStartedAt: timestamp({ withTimezone: true }).notNull(),
    readyAt: timestamp({ withTimezone: true }),
    configurationJson: jsonb().notNull(),
    evaluationJson: jsonb().notNull(),
    generatorId: text().notNull(),
    generatorVersion: text().notNull(),
    engineVersion: text().notNull(),
    scoreVersion: text().notNull(),
    strategyVersionsJson: jsonb().notNull(),
    buildDigest: text()
      .notNull()
      .references(() => searchEngineArtifacts.digest, { onDelete: 'no action' }),
    buildManifestJson: jsonb().notNull(),
    candleDigest: text(),
    candleFormat: text(),
    candleCount: bigint({ mode: 'bigint' }),
    warmupCount: bigint({ mode: 'bigint' }),
    firstOpenTimeMs: bigint({ mode: 'bigint' }),
    lastOpenTimeMs: bigint({ mode: 'bigint' }),
    domainSize: numeric().notNull(),
    excludedCount: numeric().notNull(),
    requiredWarmupBars: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('search_snapshots_user_id_id_unique').on(t.userId, t.id),
    check(
      'search_snapshots_input_state_check',
      sql`${t.inputState} in ('loading', 'ready', 'failed')`,
    ),
    check(
      'search_snapshots_ready_check',
      sql`${t.inputState} <> 'ready' or (
    ${t.readyAt} is not null and ${t.candleDigest} is not null and ${t.candleFormat} is not null
    and ${t.candleCount} is not null and ${t.warmupCount} is not null
    and ${t.firstOpenTimeMs} is not null and ${t.lastOpenTimeMs} is not null)`,
    ),
    check(
      'search_snapshots_candles_check',
      sql`(${t.candleCount} is null or ${t.candleCount} > 0)
    and (${t.warmupCount} is null or ${t.warmupCount} >= 0)
    and (${t.warmupCount} is null or ${t.candleCount} is null or ${t.warmupCount} < ${t.candleCount})
    and ${t.requiredWarmupBars} >= 0`,
    ),
    check(
      'search_snapshots_domain_check',
      sql`${t.domainSize} >= 0 and ${t.domainSize} = trunc(${t.domainSize})
    and ${t.domainSize} not in ('NaN', 'Infinity', '-Infinity')
    and ${t.excludedCount} >= 0 and ${t.excludedCount} = trunc(${t.excludedCount})
    and ${t.excludedCount} not in ('NaN', 'Infinity', '-Infinity')`,
    ),
  ],
);

export const searchCandleChunks = pgTable(
  'search_candle_chunks',
  {
    snapshotId: uuid()
      .notNull()
      .references(() => searchSnapshots.id, { onDelete: 'cascade' }),
    chunkIndex: integer().notNull(),
    payload: bytea().notNull(),
    candleCount: integer().notNull(),
    payloadDigest: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.snapshotId, t.chunkIndex] }),
    check('search_candle_chunks_counts_check', sql`${t.chunkIndex} >= 0 and ${t.candleCount} > 0`),
  ],
);

export const searchSessions = pgTable(
  'search_sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    snapshotId: uuid().notNull(),
    retryOfSessionId: uuid(),
    inputMode: text().notNull(),
    status: text().notNull(),
    activity: text(),
    commandRevision: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    eventRevision: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    coordinatorEpoch: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    coordinatorId: text(),
    leaseUntil: timestamp({ withTimezone: true }),
    emittedCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    acceptedSequence: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    evaluatedCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    failedCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    reservedCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    roundNumber: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    roundAdmitted: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    roundApplied: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    roundBestScore: numeric(),
    stagnantRounds: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    failureStreak: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    bestScore: numeric(),
    activeMs: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    activeSince: timestamp({ withTimezone: true }),
    pausedAt: timestamp({ withTimezone: true }),
    pausedExpiresAt: timestamp({ withTimezone: true }),
    infraRetryCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    infraRetryAt: timestamp({ withTimezone: true }),
    domainExhausted: boolean().notNull().default(false),
    stopReasonsJson: jsonb().notNull().default([]),
    failureCode: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('search_sessions_user_id_id_unique').on(t.userId, t.id),
    foreignKey({
      columns: [t.userId, t.snapshotId],
      foreignColumns: [searchSnapshots.userId, searchSnapshots.id],
    }).onDelete('no action'),
    check(
      'search_sessions_status_check',
      sql`${t.status} in ('running', 'pausing', 'paused', 'completed', 'stopped', 'failed')`,
    ),
    check(
      'search_sessions_input_mode_check',
      sql`${t.inputMode} in ('initial', 'retained_snapshot', 'reload_input')`,
    ),
    check(
      'search_sessions_activity_check',
      sql`${t.activity} is null or (
    ${t.activity} in ('waiting_for_capacity', 'loading_input', 'recovering') and ${t.status} in ('running', 'pausing'))`,
    ),
    check(
      'search_sessions_counters_check',
      sql`${t.commandRevision} >= 0 and ${t.eventRevision} >= 0
    and ${t.coordinatorEpoch} >= 0 and ${t.emittedCount} >= 0 and ${t.acceptedSequence} >= 0
    and ${t.evaluatedCount} >= 0 and ${t.failedCount} >= 0 and ${t.reservedCount} >= 0
    and ${t.roundNumber} >= 0 and ${t.roundAdmitted} >= 0 and ${t.roundApplied} >= 0
    and ${t.stagnantRounds} >= 0 and ${t.failureStreak} >= 0 and ${t.activeMs} >= 0 and ${t.infraRetryCount} >= 0
    and ${t.acceptedSequence} <= ${t.emittedCount}
    and ${t.evaluatedCount} + ${t.failedCount} = ${t.acceptedSequence}
    and ${t.reservedCount} <= ${t.emittedCount} - ${t.acceptedSequence}
    and ${t.roundApplied} <= ${t.roundAdmitted}`,
    ),
    check(
      'search_sessions_clock_check',
      sql`(
    ${t.status} in ('running', 'pausing') and ${t.activeSince} is not null
    and ${t.pausedAt} is null and ${t.pausedExpiresAt} is null and ${t.endedAt} is null and ${t.expiresAt} is null
  ) or (
    ${t.status} = 'paused' and ${t.activeSince} is null and ${t.pausedAt} is not null
    and ${t.pausedExpiresAt} is not null and ${t.endedAt} is null and ${t.expiresAt} is null
  ) or (
    ${t.status} in ('completed', 'stopped', 'failed') and ${t.activeSince} is null
    and ${t.pausedAt} is null and ${t.pausedExpiresAt} is null and ${t.endedAt} is not null and ${t.expiresAt} is not null
  )`,
    ),
    uniqueIndex('search_sessions_active_user_uidx')
      .on(t.userId)
      .where(sql`${t.status} in ('running', 'pausing', 'paused')`),
    index('search_sessions_user_created_idx').on(t.userId, t.createdAt.desc(), t.id.desc()),
    index('search_sessions_expires_idx')
      .on(t.expiresAt, t.id)
      .where(sql`${t.expiresAt} is not null`),
    index('search_sessions_paused_expires_idx')
      .on(t.pausedExpiresAt, t.id)
      .where(sql`${t.status} = 'paused'`),
    index('search_sessions_lease_idx')
      .on(t.leaseUntil, t.id)
      .where(sql`${t.status} in ('running', 'pausing')`),
    index('search_sessions_snapshot_idx').on(t.snapshotId),
  ],
);

export const searchCandidates = pgTable(
  'search_candidates',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull(),
    sessionId: uuid().notNull(),
    sequence: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    roundNumber: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    identity: text().notNull(),
    identityDigest: text().notNull(),
    definitionJson: jsonb().notNull(),
    nameSnapshot: text().notNull(),
    state: text().notNull(),
    currentAttemptNo: integer().notNull().default(0),
    acceptedAttemptNo: integer(),
    budgetReserved: boolean().notNull(),
    score: numeric(),
    netReturnPercent: numeric(),
    maxDrawdownPercent: numeric(),
    winRatePercent: numeric(),
    totalTrades: bigint({ mode: 'bigint' }),
    metricsJson: jsonb(),
    failureCode: text(),
    failureReason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('search_candidates_session_id_id_unique').on(t.sessionId, t.id),
    unique('search_candidates_session_sequence_unique').on(t.sessionId, t.sequence),
    unique('search_candidates_session_identity_unique').on(t.sessionId, t.identityDigest),
    foreignKey({
      columns: [t.userId, t.sessionId],
      foreignColumns: [searchSessions.userId, searchSessions.id],
    }).onDelete('cascade'),
    check(
      'search_candidates_counts_check',
      sql`${t.sequence} > 0 and ${t.roundNumber} >= 0
    and ${t.currentAttemptNo} >= 0 and (${t.acceptedAttemptNo} is null or ${t.acceptedAttemptNo} > 0)
    and (${t.totalTrades} is null or ${t.totalTrades} >= 0)`,
    ),
    check(
      'search_candidates_state_check',
      sql`${t.state} in ('pending', 'completed', 'accepted_success', 'accepted_failure', 'discarded')`,
    ),
    check(
      'search_candidates_budget_check',
      sql`not ${t.budgetReserved} or ${t.state} in ('pending', 'completed')`,
    ),
    check(
      'search_candidates_accepted_check',
      sql`(${t.state} in ('accepted_success', 'accepted_failure')) =
    (${t.acceptedAt} is not null and ${t.acceptedAttemptNo} is not null)`,
    ),
    check(
      'search_candidates_success_check',
      sql`${t.state} <> 'accepted_success' or (
    ${t.score} is not null and ${t.score} not in ('NaN', 'Infinity', '-Infinity')
    and ${t.netReturnPercent} is not null and ${t.netReturnPercent} not in ('NaN', 'Infinity', '-Infinity')
    and ${t.maxDrawdownPercent} is not null and ${t.maxDrawdownPercent} not in ('NaN', 'Infinity', '-Infinity')
    and ${t.winRatePercent} is not null and ${t.winRatePercent} not in ('NaN', 'Infinity', '-Infinity')
    and ${t.totalTrades} is not null)`,
    ),
    check(
      'search_candidates_failure_check',
      sql`${t.state} <> 'accepted_failure' or (
    ${t.failureCode} is not null and ${t.score} is null and ${t.netReturnPercent} is null
    and ${t.maxDrawdownPercent} is null and ${t.winRatePercent} is null and ${t.totalTrades} is null)`,
    ),
    index('search_candidates_top_k_idx')
      .on(
        t.sessionId,
        t.score.desc(),
        t.maxDrawdownPercent.desc(),
        t.netReturnPercent.desc(),
        t.sequence.asc(),
      )
      .where(sql`${t.state} = 'accepted_success' and ${t.totalTrades} > 0`),
    index('search_candidates_unapplied_idx')
      .on(t.sessionId, t.sequence)
      .where(sql`${t.state} in ('pending', 'completed')`),
  ],
);

export const searchAttempts = pgTable(
  'search_attempts',
  {
    candidateId: uuid()
      .notNull()
      .references(() => searchCandidates.id, { onDelete: 'cascade' }),
    attemptNo: integer().notNull(),
    coordinatorEpoch: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    attemptToken: uuid().notNull().unique(),
    state: text().notNull(),
    retryKind: text(),
    retryAt: timestamp({ withTimezone: true }),
    startedAt: timestamp({ withTimezone: true }),
    deadlineAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    outcome: text(),
    metricsJson: jsonb(),
    failureCode: text(),
    failureReason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.candidateId, t.attemptNo] }),
    check('search_attempts_counts_check', sql`${t.attemptNo} > 0 and ${t.coordinatorEpoch} >= 0`),
    check(
      'search_attempts_state_check',
      sql`${t.state} in ('pending', 'running', 'completed', 'superseded', 'cancelled')`,
    ),
    check(
      'search_attempts_outcome_check',
      sql`${t.outcome} is null or ${t.outcome} in ('success', 'transient_failure', 'final_failure')`,
    ),
    check(
      'search_attempts_retry_kind_check',
      sql`${t.retryKind} is null or ${t.retryKind} in ('candidate', 'infrastructure')`,
    ),
    check(
      'search_attempts_running_check',
      sql`${t.state} <> 'running' or (${t.startedAt} is not null and ${t.deadlineAt} is not null)`,
    ),
    check(
      'search_attempts_completed_check',
      sql`${t.state} <> 'completed' or (${t.completedAt} is not null and ${t.outcome} is not null)`,
    ),
    index('search_attempts_retry_idx')
      .on(t.retryAt, t.candidateId)
      .where(sql`${t.state} = 'completed' and ${t.outcome} = 'transient_failure'`),
    index('search_attempts_deadline_idx')
      .on(t.deadlineAt, t.candidateId)
      .where(sql`${t.state} = 'running'`),
  ],
);
