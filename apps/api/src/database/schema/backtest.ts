// Backtest tables (ADR-017): `backtest_runs` keeps the immutable snapshot and progress of each run,
// `backtest_trades` keeps one row per trade for pagination, and `backtest_run_series` keeps the
// chart payload outside the list queries. Prices, fees, and P/L use unbounded `numeric` so the
// engine result keeps its precision until display time.
import { sql } from 'drizzle-orm';
import type { BacktestPriceCandle } from '@crypto-force/shared';
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { strategies } from './strategy';

export const backtestRuns = pgTable(
  'backtest_runs',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    runNumber: integer().notNull(),
    origin: text().notNull(),
    status: text().notNull(),
    progressPercent: integer().notNull(),
    strategyId: uuid().references(() => strategies.id, { onDelete: 'set null' }),
    strategyOrigin: text().notNull(),
    strategyNameSnapshot: text().notNull(),
    strategyVersionSnapshot: text().notNull(),
    strategyKindSnapshot: text().notNull(),
    rulesSnapshot: jsonb().$type<string[]>().notNull(),
    executableDefinitionSnapshot: jsonb().$type<Record<string, unknown>>(),
    engineVersion: text().notNull(),
    pair: text().notNull(),
    timeframe: text().notNull(),
    fromDate: date().notNull(),
    toDate: date().notNull(),
    capitalUsd: numeric().notNull(),
    feePercent: numeric().notNull(),
    slippageBps: integer().notNull(),
    candleFirstTime: bigint({ mode: 'number' }),
    candleLastTime: bigint({ mode: 'number' }),
    candleCount: integer(),
    missingCandleCount: integer(),
    netReturnUsd: numeric(),
    netReturnPercent: numeric(),
    maxDrawdownUsd: numeric(),
    maxDrawdownPercent: numeric(),
    winRatePercent: numeric(),
    winningTrades: integer(),
    totalTrades: integer(),
    score: numeric(),
    profitFactor: numeric(),
    sharpeRatio: numeric(),
    grossPnlUsd: numeric(),
    totalFeeUsd: numeric(),
    totalSlippageUsd: numeric(),
    netPnlUsd: numeric(),
    buyAndHoldPercent: numeric(),
    failureCode: text(),
    failureReason: text(),
    cancelRequestedAt: timestamp({ withTimezone: true }),
    lastHeartbeatAt: timestamp({ withTimezone: true }),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    check(
      'chk_backtest_runs_strategy_origin',
      sql`${table.strategyOrigin} in ('builtin', 'library', 'unsaved')`,
    ),
    check(
      'chk_backtest_runs_status',
      sql`${table.status} in ('running', 'completed', 'failed', 'cancelled')`,
    ),
    check('chk_backtest_runs_progress_percent', sql`${table.progressPercent} between 0 and 100`),
    unique('uq_backtest_runs_user_run_number').on(table.userId, table.runNumber),
    uniqueIndex('uq_backtest_runs_active_manual')
      .on(table.userId)
      .where(sql`${table.status} = 'running' and ${table.origin} = 'manual'`),
    index('idx_backtest_runs_user_started_at').on(table.userId, table.startedAt.desc()),
    index('idx_backtest_runs_user_strategy_started_at').on(
      table.userId,
      table.strategyId,
      table.startedAt.desc(),
    ),
  ],
);

export const backtestTrades = pgTable(
  'backtest_trades',
  {
    id: uuid().primaryKey().defaultRandom(),
    runId: uuid()
      .notNull()
      .references(() => backtestRuns.id, { onDelete: 'cascade' }),
    tradeIndex: integer().notNull(),
    side: text().notNull(),
    openedTimeSec: bigint({ mode: 'number' }).notNull(),
    closedTimeSec: bigint({ mode: 'number' }).notNull(),
    entryPrice: numeric().notNull(),
    exitPrice: numeric().notNull(),
    stopLoss: numeric(),
    takeProfit: numeric(),
    quantity: numeric().notNull(),
    grossPnlUsd: numeric().notNull(),
    feeUsd: numeric().notNull(),
    slippageUsd: numeric().notNull(),
    netPnlUsd: numeric().notNull(),
    pnlPercent: numeric().notNull(),
    closeReason: text().notNull(),
  },
  (table) => [unique('uq_backtest_trades_run_trade_index').on(table.runId, table.tradeIndex)],
);

export const backtestRunSeries = pgTable('backtest_run_series', {
  runId: uuid()
    .primaryKey()
    .references(() => backtestRuns.id, { onDelete: 'cascade' }),
  equityCurveJson: jsonb().$type<unknown[]>().notNull(),
  priceSeriesJson: jsonb().$type<BacktestPriceCandle[]>().notNull().default([]),
  assumptionsJson: jsonb().$type<string[]>().notNull(),
  supportLevel: numeric().notNull(),
  resistanceLevel: numeric().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
