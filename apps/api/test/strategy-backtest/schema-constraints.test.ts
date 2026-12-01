// PostgreSQL constraints of the Strategy Library and Backtest tables (ADR-016, ADR-017): a name is
// unique without regard to case among active rows, one active signal source per account, one
// running manual run at a time, deleting a strategy keeps its runs with a NULL link, and numeric
// values keep full precision.
//
// How these tests run: run `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/schema-constraints.test.ts`.
// `apps/api/test/global-setup.ts`, declared in `vitest.config.ts`, rebuilds `<POSTGRES_DB>_test`
// from `apps/api/drizzle/` before the run, so each constraint comes from the migration and not from
// SQL in the test. Each test inserts its own `user`; the foreign key cascade removes its rows.
// Mutation evidence: removing an index, replacing SET NULL with CASCADE, or shortening the numeric
// columns made every test in this file fail (the failures are in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-22-database-schema-and-migration.md`).
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { user } from '../../src/database/schema/auth';
import { backtestRuns, backtestTrades } from '../../src/database/schema/backtest';
import { strategies } from '../../src/database/schema/strategy';
import { getTestDatabaseUrl } from '../test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const userIds: string[] = [];

afterEach(async () => {
  if (userIds.length === 0) return;
  await db.delete(user).where(inArray(user.id, userIds));
  userIds.length = 0;
});

afterAll(async () => {
  await pool.end();
});

/** PostgreSQL error fields of `error`, also when a driver wrapper puts them in `cause`. */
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

async function createUser(): Promise<string> {
  const id = `schema-constraints-${randomUUID()}`;
  await db.insert(user).values({ id, name: 'Schema Constraints', email: `${id}@example.com` });
  userIds.push(id);
  return id;
}

function strategyValues(
  userId: string,
  overrides: Partial<typeof strategies.$inferInsert> = {},
): typeof strategies.$inferInsert {
  return {
    userId,
    kind: 'strategy',
    name: 'Momentum Breakout',
    source: 'Written by you',
    tags: ['momentum'],
    currentVersion: '1.0.0',
    ...overrides,
  };
}

function runValues(
  userId: string,
  overrides: Partial<typeof backtestRuns.$inferInsert> = {},
): typeof backtestRuns.$inferInsert {
  return {
    userId,
    runNumber: 1,
    origin: 'manual',
    status: 'running',
    progressPercent: 0,
    strategyOrigin: 'unsaved',
    strategyNameSnapshot: 'Momentum Breakout',
    strategyVersionSnapshot: '1.0.0',
    strategyKindSnapshot: 'strategy',
    rulesSnapshot: ['Close above MA50'],
    engineVersion: '1.0.0',
    pair: 'BTCUSDT',
    timeframe: '1h',
    fromDate: '2026-01-01',
    toDate: '2026-02-01',
    capitalUsd: '10000',
    feePercent: '0.1',
    slippageBps: 5,
    ...overrides,
  };
}

async function insertStrategy(values: typeof strategies.$inferInsert) {
  const rows = await db.insert(strategies).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('Insert into strategies returned no row');
  return row;
}

async function insertRun(values: typeof backtestRuns.$inferInsert) {
  const rows = await db.insert(backtestRuns).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('Insert into backtest_runs returned no row');
  return row;
}

/** Inserts a strategy and returns the PostgreSQL error when a constraint rejects the row. */
async function tryInsertStrategy(values: typeof strategies.$inferInsert) {
  try {
    await db.insert(strategies).values(values);
    return undefined;
  } catch (error) {
    return postgresError(error);
  }
}

/** Inserts a run and returns the PostgreSQL error when a constraint rejects the row. */
async function tryInsertRun(values: typeof backtestRuns.$inferInsert) {
  try {
    await db.insert(backtestRuns).values(values);
    return undefined;
  } catch (error) {
    return postgresError(error);
  }
}

/** Reads the run row as PostgreSQL stored it, without a Drizzle mapping in between. */
function readRunSnapshot(runId: string) {
  return pool.query<{ strategy_id: string | null; strategy_name_snapshot: string }>(
    'SELECT strategy_id, strategy_name_snapshot FROM backtest_runs WHERE id = $1',
    [runId],
  );
}

/** Inserts one trade and returns the number of stored rows. */
async function insertTrade(values: typeof backtestTrades.$inferInsert): Promise<number> {
  const rows = await db.insert(backtestTrades).values(values).returning({ id: backtestTrades.id });
  return rows.length;
}

/** Reads the trade numbers as PostgreSQL stored them, without a Drizzle mapping in between. */
function readTradeNumbers(runId: string) {
  return pool.query<{
    entry_price: string;
    entry_price_type: string;
    quantity: string;
    quantity_type: string;
  }>(
    `SELECT entry_price, quantity,
            pg_typeof(entry_price)::text AS entry_price_type,
            pg_typeof(quantity)::text AS quantity_type
     FROM backtest_trades WHERE run_id = $1`,
    [runId],
  );
}

describe('Strategy Library constraints', () => {
  it('rejects a name that differs only by case while active and frees it after a soft delete', async () => {
    const userId = await createUser();
    const first = await insertStrategy(strategyValues(userId));

    const duplicate = await tryInsertStrategy(
      strategyValues(userId, { name: 'momentum breakout' }),
    );
    expect(duplicate?.code).toBe('23505');
    expect(duplicate?.constraint).toBe('uq_strategies_user_name_active');

    await db.update(strategies).set({ deletedAt: new Date() }).where(eq(strategies.id, first.id));

    const replacement = await insertStrategy(strategyValues(userId, { name: 'MOMENTUM BREAKOUT' }));
    expect(replacement.name).toBe('MOMENTUM BREAKOUT');
    expect(replacement.deletedAt).toBeNull();
  });

  it('rejects a second active signal source for one user', async () => {
    const userId = await createUser();
    await insertStrategy(strategyValues(userId, { name: 'Alpha', isSignalSource: true }));

    const second = await tryInsertStrategy(
      strategyValues(userId, { name: 'Beta', isSignalSource: true }),
    );
    expect(second?.code).toBe('23505');
    expect(second?.constraint).toBe('uq_strategies_user_signal_source');
  });
});

describe('Backtest constraints', () => {
  it('rejects a second running manual run and accepts one after the first completes', async () => {
    const userId = await createUser();
    const first = await insertRun(runValues(userId, { runNumber: 1 }));

    const second = await tryInsertRun(runValues(userId, { runNumber: 2 }));
    expect(second?.code).toBe('23505');
    expect(second?.constraint).toBe('uq_backtest_runs_active_manual');

    await db.update(backtestRuns).set({ status: 'completed' }).where(eq(backtestRuns.id, first.id));

    const next = await insertRun(runValues(userId, { runNumber: 2 }));
    expect(next.status).toBe('running');
  });

  it('keeps a run with a NULL strategy link when its strategy is deleted', async () => {
    const userId = await createUser();
    const strategy = await insertStrategy(strategyValues(userId));
    const run = await insertRun(
      runValues(userId, { strategyId: strategy.id, strategyOrigin: 'library' }),
    );

    await db.delete(strategies).where(eq(strategies.id, strategy.id));

    const stored = await readRunSnapshot(run.id);
    expect(stored.rows[0]?.strategy_id).toBeNull();
    expect(stored.rows[0]?.strategy_name_snapshot).toBe('Momentum Breakout');
  });

  it('stores trade values as full-precision numeric values', async () => {
    const userId = await createUser();
    const run = await insertRun(runValues(userId, { status: 'completed' }));

    const tradeCount = await insertTrade({
      runId: run.id,
      tradeIndex: 1,
      side: 'LONG',
      openedTimeSec: 1_700_000_000,
      closedTimeSec: 1_700_000_600,
      entryPrice: '0.0000000123456789',
      exitPrice: '0.000000012345679',
      stopLoss: null,
      takeProfit: null,
      quantity: '123456789.0123456789',
      grossPnlUsd: '0.0000000000000001',
      feeUsd: '0',
      slippageUsd: '0',
      netPnlUsd: '0.0000000000000001',
      pnlPercent: '0.0000000123456789',
      closeReason: 'SIGNAL',
    });
    expect(tradeCount).toBe(1);

    const stored = await readTradeNumbers(run.id);
    expect(stored.rows[0]?.entry_price_type).toBe('numeric');
    expect(stored.rows[0]?.quantity_type).toBe('numeric');
    expect(stored.rows[0]?.entry_price).toBe('0.0000000123456789');
    expect(stored.rows[0]?.quantity).toBe('123456789.0123456789');
  });
});
