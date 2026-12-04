// Data access for Backtest runs (ADR-017). `backtest_runs` keeps the immutable snapshot and
// progress of each run, `backtest_trades` keeps one row per trade for pagination, and
// `backtest_run_series` keeps the chart payload outside the list queries. The partial unique
// index `uq_backtest_runs_active_manual` owns the single manual-run guard, every terminal update
// filters on `status = 'running'` (BT-112), and the detail query computes Library drift (BT-28).
// This module returns plain records and typed errors; the service maps them to HTTP responses.
import { and, asc, count, desc, eq, isNull, max, sql } from 'drizzle-orm';
import type { Database } from '../database/client';
import { backtestRuns, backtestRunSeries, backtestTrades } from '../database/schema/index';
import { strategies } from '../database/schema/strategy';

export type BacktestRepositoryErrorCode = 'RUN_NOT_FOUND' | 'BACKTEST_ALREADY_RUNNING';

export class BacktestRepositoryError extends Error {
  readonly activeRun?: BacktestRunRow;

  constructor(
    readonly code: BacktestRepositoryErrorCode,
    message: string,
    options?: ErrorOptions & { activeRun?: BacktestRunRow },
  ) {
    super(message, options);
    this.name = 'BacktestRepositoryError';

    if (options?.activeRun !== undefined) this.activeRun = options.activeRun;
  }
}

export type BacktestRunRow = typeof backtestRuns.$inferSelect;
export type BacktestTradeRow = typeof backtestTrades.$inferSelect;
export type BacktestRunSeriesRow = typeof backtestRunSeries.$inferSelect;

export interface BacktestRunDrift {
  deletedFromLibrary: boolean;
  currentName: string | null;
  currentVersion: string | null;
}

export interface BacktestRunDetailRow {
  run: BacktestRunRow;
  series: BacktestRunSeriesRow | null;
  drift: BacktestRunDrift;
}

/** Snapshot and configuration written once when a manual run starts. */
export interface CreateRunningBacktestRowInput {
  strategyId: string | null;
  strategyOrigin: 'builtin' | 'library' | 'unsaved';
  strategyNameSnapshot: string;
  strategyVersionSnapshot: string;
  strategyKindSnapshot: 'builtin' | 'strategy' | 'composite';
  rulesSnapshot: string[];
  executableDefinitionSnapshot: Record<string, unknown> | null;
  engineVersion: string;
  pair: string;
  timeframe: string;
  fromDate: string;
  toDate: string;
  capitalUsd: string;
  feePercent: string;
  slippageBps: number;
}

export interface BacktestListFilters {
  strategyId?: string;
  limit?: number;
}

export interface BacktestTradesPageRow {
  items: BacktestTradeRow[];
  total: number;
}

export interface BacktestRepository {
  createRunningRun(userId: string, input: CreateRunningBacktestRowInput): Promise<BacktestRunRow>;
  findActiveByUser(userId: string): Promise<BacktestRunRow | null>;
  listByUser(userId: string, filters?: BacktestListFilters): Promise<BacktestRunRow[]>;
  findDetailByIdForUser(userId: string, runId: string): Promise<BacktestRunDetailRow | null>;
  listTradesPage(
    userId: string,
    runId: string,
    page: number,
    pageSize: number,
  ): Promise<BacktestTradesPageRow | null>;
  requestCancel(userId: string, runId: string): Promise<BacktestRunRow | null>;
  clearCancelRequest(userId: string, runId: string): Promise<void>;
  markEnqueueFailed(runId: string, failureCode: string, failureReason: string): Promise<void>;
  findByIdForUser(userId: string, runId: string): Promise<BacktestRunRow | null>;
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const ALREADY_RUNNING_MESSAGE = 'A backtest is already running for your account.';

/** Node-postgres errors arrive inside Drizzle wrappers, so walk the `cause` chain. */
function postgresError(error: unknown): { code: string; constraint?: string } | undefined {
  let current: unknown = error;

  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return undefined;
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };

    if (typeof code === 'string') {
      return typeof constraint === 'string' ? { code, constraint } : { code };
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

async function lockUser(tx: Transaction, userId: string): Promise<void> {
  // Serializes the run-number allocation for one account. The partial unique index still owns
  // the single-running-run rule, so the lock cannot hide a conflict.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

async function selectRun(
  executor: Pick<Database, 'select'>,
  userId: string,
  runId: string,
): Promise<BacktestRunRow | undefined> {
  const [row] = await executor
    .select()
    .from(backtestRuns)
    .where(and(eq(backtestRuns.userId, userId), eq(backtestRuns.id, runId)));

  return row;
}

async function selectActiveRun(db: Database, userId: string): Promise<BacktestRunRow | null> {
  const [row] = await db
    .select()
    .from(backtestRuns)
    .where(
      and(
        eq(backtestRuns.userId, userId),
        eq(backtestRuns.status, 'running'),
        eq(backtestRuns.origin, 'manual'),
      ),
    )
    .orderBy(desc(backtestRuns.startedAt), desc(backtestRuns.id))
    .limit(1);

  return row ?? null;
}

async function insertRunningRun(
  db: Database,
  userId: string,
  input: CreateRunningBacktestRowInput,
  now: () => Date,
): Promise<BacktestRunRow> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);

    const [allocated] = await tx
      .select({ value: max(backtestRuns.runNumber) })
      .from(backtestRuns)
      .where(eq(backtestRuns.userId, userId));
    const runNumber = (allocated?.value ?? 0) + 1;

    const [row] = await tx
      .insert(backtestRuns)
      .values({
        userId,
        runNumber,
        origin: 'manual',
        status: 'running',
        progressPercent: 0,
        strategyId: input.strategyId,
        strategyOrigin: input.strategyOrigin,
        strategyNameSnapshot: input.strategyNameSnapshot,
        strategyVersionSnapshot: input.strategyVersionSnapshot,
        strategyKindSnapshot: input.strategyKindSnapshot,
        rulesSnapshot: input.rulesSnapshot,
        executableDefinitionSnapshot: input.executableDefinitionSnapshot,
        engineVersion: input.engineVersion,
        pair: input.pair,
        timeframe: input.timeframe,
        fromDate: input.fromDate,
        toDate: input.toDate,
        capitalUsd: input.capitalUsd,
        feePercent: input.feePercent,
        slippageBps: input.slippageBps,
        startedAt: now(),
      })
      .returning();

    if (!row) throw new Error('Insert into backtest_runs returned no row.');

    return row;
  });
}

function isActiveRunConflict(error: unknown): boolean {
  const postgres = postgresError(error);

  return postgres?.code === '23505' && postgres.constraint === 'uq_backtest_runs_active_manual';
}

export function createBacktestRepository(
  db: Database,
  options?: { now?: () => Date },
): BacktestRepository {
  const now = options?.now ?? (() => new Date());

  return {
    async createRunningRun(userId, input) {
      let conflict: unknown;

      // A conflicting run can finish between the unique violation and the lookup below. That
      // leaves no active run for the conflict response, so try the insert one more time.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await insertRunningRun(db, userId, input, now);
        } catch (error) {
          if (!isActiveRunConflict(error)) throw error;
          const activeRun = await selectActiveRun(db, userId);

          if (activeRun !== null) {
            throw new BacktestRepositoryError('BACKTEST_ALREADY_RUNNING', ALREADY_RUNNING_MESSAGE, {
              cause: error,
              activeRun,
            });
          }
          conflict = error;
        }
      }

      throw new BacktestRepositoryError(
        'BACKTEST_ALREADY_RUNNING',
        ALREADY_RUNNING_MESSAGE,
        conflict === undefined ? undefined : { cause: conflict },
      );
    },

    async findActiveByUser(userId) {
      return selectActiveRun(db, userId);
    },

    async listByUser(userId, filters) {
      const strategyFilter =
        filters?.strategyId === undefined
          ? undefined
          : eq(backtestRuns.strategyId, filters.strategyId);
      const ordered = db
        .select()
        .from(backtestRuns)
        .where(and(eq(backtestRuns.userId, userId), strategyFilter))
        .orderBy(desc(backtestRuns.startedAt), asc(backtestRuns.id));

      if (filters?.limit === undefined) return await ordered;

      return await ordered.limit(filters.limit);
    },

    async findDetailByIdForUser(userId, runId) {
      const [record] = await db
        .select({
          run: backtestRuns,
          series: backtestRunSeries,
          currentStrategyId: strategies.id,
          currentName: strategies.name,
          currentVersion: strategies.currentVersion,
        })
        .from(backtestRuns)
        .leftJoin(backtestRunSeries, eq(backtestRunSeries.runId, backtestRuns.id))
        .leftJoin(
          strategies,
          and(
            eq(strategies.id, backtestRuns.strategyId),
            eq(strategies.userId, backtestRuns.userId),
            isNull(strategies.deletedAt),
          ),
        )
        .where(and(eq(backtestRuns.userId, userId), eq(backtestRuns.id, runId)));

      if (!record) return null;

      return {
        run: record.run,
        series: record.series,
        drift: {
          // A run from an unsaved or builtin configuration never had a Library item to lose.
          deletedFromLibrary:
            record.run.strategyOrigin === 'library' && record.currentStrategyId === null,
          currentName: record.currentName,
          currentVersion: record.currentVersion,
        },
      };
    },

    async listTradesPage(userId, runId, page, pageSize) {
      const run = await selectRun(db, userId, runId);

      if (!run) return null;

      const [totalRow] = await db
        .select({ value: count() })
        .from(backtestTrades)
        .where(eq(backtestTrades.runId, runId));
      const items = await db
        .select()
        .from(backtestTrades)
        .where(eq(backtestTrades.runId, runId))
        .orderBy(asc(backtestTrades.tradeIndex))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      return { items, total: totalRow?.value ?? 0 };
    },

    async requestCancel(userId, runId) {
      await db
        .update(backtestRuns)
        .set({ cancelRequestedAt: now() })
        .where(
          and(
            eq(backtestRuns.userId, userId),
            eq(backtestRuns.id, runId),
            eq(backtestRuns.status, 'running'),
          ),
        );

      return (await selectRun(db, userId, runId)) ?? null;
    },

    async clearCancelRequest(userId, runId) {
      await db
        .update(backtestRuns)
        .set({ cancelRequestedAt: null })
        .where(
          and(
            eq(backtestRuns.userId, userId),
            eq(backtestRuns.id, runId),
            eq(backtestRuns.status, 'running'),
          ),
        );
    },

    async markEnqueueFailed(runId, failureCode, failureReason) {
      await db
        .update(backtestRuns)
        .set({ status: 'failed', failureCode, failureReason, endedAt: now() })
        .where(and(eq(backtestRuns.id, runId), eq(backtestRuns.status, 'running')));
    },

    async findByIdForUser(userId, runId) {
      return (await selectRun(db, userId, runId)) ?? null;
    },
  };
}
