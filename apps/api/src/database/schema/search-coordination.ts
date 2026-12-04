import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { searchAttempts, searchCandidates, searchSessions } from './search';

export const searchWorkerProcesses = pgTable(
  'search_worker_processes',
  {
    processIncarnation: text().primaryKey(),
    hostId: text().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    heartbeatAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    stoppedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('search_worker_processes_heartbeat_check', sql`${t.heartbeatAt} >= ${t.startedAt}`),
    check(
      'search_worker_processes_stopped_check',
      sql`${t.stoppedAt} is null or ${t.stoppedAt} >= ${t.startedAt}`,
    ),
    index('search_worker_processes_heartbeat_idx')
      .on(t.heartbeatAt)
      .where(sql`${t.stoppedAt} is null`),
  ],
);

export const searchDispatch = pgTable(
  'search_dispatch',
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid()
      .notNull()
      .references(() => searchSessions.id, { onDelete: 'cascade' }),
    candidateId: uuid(),
    attemptNo: integer(),
    kind: text().notNull(),
    dedupKey: text().notNull().unique(),
    state: text().notNull(),
    availableAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    claimToken: uuid(),
    claimUntil: timestamp({ withTimezone: true }),
    sendCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    lastError: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.sessionId, t.candidateId],
      foreignColumns: [searchCandidates.sessionId, searchCandidates.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.candidateId, t.attemptNo],
      foreignColumns: [searchAttempts.candidateId, searchAttempts.attemptNo],
    }).onDelete('cascade'),
    check('search_dispatch_kind_check', sql`${t.kind} in ('coordinate', 'evaluate', 'notify')`),
    check(
      'search_dispatch_state_check',
      sql`${t.state} in ('pending', 'claimed', 'sent', 'cancelled')`,
    ),
    check(
      'search_dispatch_attempt_check',
      sql`(${t.kind} = 'evaluate' and ${t.candidateId} is not null and ${t.attemptNo} is not null) or (${t.kind} <> 'evaluate' and ${t.candidateId} is null and ${t.attemptNo} is null)`,
    ),
    check('search_dispatch_send_count_check', sql`${t.sendCount} >= 0`),
    index('search_dispatch_available_idx')
      .on(t.availableAt, t.id)
      .where(sql`${t.state} = 'pending'`),
    index('search_dispatch_claim_idx')
      .on(t.claimUntil, t.id)
      .where(sql`${t.state} = 'claimed'`),
  ],
);

export const searchNotifications = pgTable(
  'search_notifications',
  {
    sessionId: uuid().primaryKey(),
    userId: text().notNull(),
    eventId: uuid().notNull().unique(),
    terminalStatus: text().notNull(),
    eventRevision: bigint({ mode: 'bigint' }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp({ withTimezone: true }),
    deliveredAt: timestamp({ withTimezone: true }),
    deliveryCount: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    nextDeliveryAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.userId, t.sessionId],
      foreignColumns: [searchSessions.userId, searchSessions.id],
    }).onDelete('cascade'),
    check(
      'search_notifications_terminal_status_check',
      sql`${t.terminalStatus} in ('completed', 'stopped', 'failed')`,
    ),
    check(
      'search_notifications_counts_check',
      sql`${t.eventRevision} >= 0 and ${t.deliveryCount} >= 0`,
    ),
    index('search_notifications_user_created_idx').on(t.userId, t.createdAt.desc()),
    index('search_notifications_delivery_idx')
      .on(t.nextDeliveryAt)
      .where(sql`${t.deliveredAt} is null`),
  ],
);

export const searchOperations = pgTable(
  'search_operations',
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    operationKeyDigest: text().notNull(),
    requestDigest: text().notNull(),
    operationKind: text().notNull(),
    resourceId: uuid().notNull(),
    sessionId: uuid().references(() => searchSessions.id, { onDelete: 'set null' }),
    state: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.operationKeyDigest] }),
    check('search_operations_kind_check', sql`${t.operationKind} in ('start', 'retry')`),
    check('search_operations_state_check', sql`${t.state} in ('live', 'expired')`),
    check(
      'search_operations_live_session_check',
      sql`${t.state} <> 'live' or ${t.sessionId} is not null`,
    ),
  ],
);

export const searchCapacity = pgTable(
  'search_capacity',
  {
    id: boolean().primaryKey(),
    limitCount: integer().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('search_capacity_singleton_check', sql`${t.id} = true`),
    check('search_capacity_limit_check', sql`${t.limitCount} > 0`),
  ],
);

export const searchAccountSchedule = pgTable(
  'search_account_schedule',
  {
    userId: text()
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    lastGrantedAt: timestamp({ withTimezone: true }),
    readySince: timestamp({ withTimezone: true }),
    limitCount: integer().notNull().default(2),
  },
  (t) => [check('search_account_schedule_limit_check', sql`${t.limitCount} > 0`)],
);

export const searchPermits = pgTable(
  'search_permits',
  {
    id: uuid().primaryKey().defaultRandom(),
    ownerAccountDigest: text(),
    sessionId: uuid().references(() => searchSessions.id, { onDelete: 'set null' }),
    candidateId: uuid().references(() => searchCandidates.id, { onDelete: 'set null' }),
    attemptNo: integer(),
    attemptToken: uuid().notNull().unique(),
    processIncarnation: text()
      .notNull()
      .references(() => searchWorkerProcesses.processIncarnation, { onDelete: 'no action' }),
    hostId: text().notNull(),
    state: text().notNull(),
    acquiredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    quarantinedAt: timestamp({ withTimezone: true }),
    releasedAt: timestamp({ withTimezone: true }),
    releaseProof: text(),
  },
  (t) => [
    check('search_permits_state_check', sql`${t.state} in ('held', 'quarantined', 'released')`),
    check(
      'search_permits_release_check',
      sql`(${t.state} = 'released' and ${t.releasedAt} is not null and ${t.releaseProof} is not null) or (${t.state} in ('held', 'quarantined') and ${t.releasedAt} is null)`,
    ),
    index('search_permits_account_idx')
      .on(t.ownerAccountDigest, t.state)
      .where(sql`${t.state} in ('held', 'quarantined')`),
  ],
);
