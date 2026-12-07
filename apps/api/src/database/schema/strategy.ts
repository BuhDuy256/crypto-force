// Strategy Library tables (ADR-016): `strategies` keeps the mutable metadata of each item and
// `strategy_versions` keeps one immutable row for each save. Soft-deleted rows stay for the short
// Undo window; the partial unique indexes therefore apply to active rows only.
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const strategies = pgTable(
  'strategies',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text().notNull(),
    name: text().notNull(),
    source: text().notNull(),
    tags: jsonb().$type<string[]>().notNull(),
    currentVersion: text().notNull(),
    revision: integer().notNull().default(1),
    isSignalSource: boolean().notNull().default(false),
    deletedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check('chk_strategies_kind', sql`${table.kind} in ('strategy', 'composite')`),
    uniqueIndex('uq_strategies_user_name_active')
      .on(table.userId, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} is null`),
    uniqueIndex('uq_strategies_user_signal_source')
      .on(table.userId)
      .where(sql`${table.isSignalSource} = true and ${table.deletedAt} is null`),
    index('idx_strategies_user_updated_at_active')
      .on(table.userId, table.updatedAt.desc())
      .where(sql`${table.deletedAt} is null`),
  ],
);

export const strategyVersions = pgTable(
  'strategy_versions',
  {
    id: uuid().primaryKey().defaultRandom(),
    strategyId: uuid()
      .notNull()
      .references(() => strategies.id, { onDelete: 'cascade' }),
    version: text().notNull(),
    inputMode: text(),
    prompt: text(),
    url: text(),
    rulesJson: jsonb().$type<string[]>().notNull(),
    executableDefinitionJson: jsonb().$type<Record<string, unknown>>(),
    blocksJson: jsonb().$type<string[]>(),
    voteMethod: text(),
    weightsJson: jsonb().$type<number[]>(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('uq_strategy_versions_strategy_version').on(table.strategyId, table.version)],
);
