// Behaviour of the Backtest Drizzle repository: the single manual-run guard, immutable run
// snapshots with Library drift, trade pagination, cancellation flags, and ownership isolation.
// The tests run against the real PostgreSQL test database that `apps/api/test/global-setup.ts`
// rebuilds from `apps/api/drizzle/`.
//
// How these tests run: `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-repository.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-26-backtest-repository.md`,
// `docs/architecture/21-database.md` (Backtest run constraints), `docs/architecture/20-state-machine.md`
// (Vòng đời Backtest Run), ADR-017 in `docs/architecture/30-decisions.md`, and BT-11, BT-18, BT-25,
// BT-28, BT-30, BT-85, BT-90 in `docs/UCs/backtest.md`. Mutation evidence is recorded in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-26-backtest-repository.md`.
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { user } from '../../src/database/schema/auth';
import { backtestRunSeries, backtestTrades } from '../../src/database/schema/backtest';
import { strategies } from '../../src/database/schema/strategy';
import {
  BacktestRepositoryError,
  createBacktestRepository,
  type BacktestRunRow,
  type CreateRunningBacktestRowInput,
} from '../../src/repositories/backtest.repository';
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

function createClock(start = '2026-01-01T00:00:00.000Z') {
  let current = new Date(start);
  return {
    now: () => new Date(current),
    advance(milliseconds: number) {
      current = new Date(current.getTime() + milliseconds);
    },
  };
}

function setup(start?: string) {
  const clock = createClock(start);
  return { clock, repo: createBacktestRepository(db, { now: clock.now }) };
}

async function createUser(): Promise<string> {
  const id = `backtest-repository-${randomUUID()}`;
  await db.insert(user).values({ id, name: 'Backtest Repository', email: `${id}@example.com` });
  userIds.push(id);
  return id;
}

async function createStrategy(userId: string, name = 'Momentum Breakout'): Promise<string> {
  const [row] = await db
    .insert(strategies)
    .values({
      userId,
      kind: 'strategy',
      name,
      source: 'Written by you',
      tags: ['momentum'],
      currentVersion: '1.0.0',
    })
    .returning({ id: strategies.id });
  if (!row) throw new Error('Insert into strategies returned no row.');
  return row.id;
}

function createInput(
  overrides: Partial<CreateRunningBacktestRowInput> = {},
): CreateRunningBacktestRowInput {
  return {
    strategyId: null,
    strategyOrigin: 'unsaved',
    strategyNameSnapshot: 'Bollinger Reversion',
    strategyVersionSnapshot: '1.0.0',
    strategyKindSnapshot: 'strategy',
    rulesSnapshot: ['Entry: close below lower band', 'Exit: close above middle band'],
    executableDefinitionSnapshot: { kind: 'bollinger', period: 20 },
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

function libraryInput(strategyId: string): CreateRunningBacktestRowInput {
  return createInput({
    strategyId,
    strategyOrigin: 'library',
    strategyNameSnapshot: 'Momentum Breakout',
    strategyVersionSnapshot: '1.0.0',
    strategyKindSnapshot: 'strategy',
    rulesSnapshot: ['Entry: RSI below 30', 'Exit: RSI above 70'],
    executableDefinitionSnapshot: { kind: 'rsi', period: 14 },
  });
}

async function seedTrades(runId: string, amount: number): Promise<void> {
  await db.insert(backtestTrades).values(
    Array.from({ length: amount }, (_, position) => {
      const index = position + 1;
      return {
        runId,
        tradeIndex: index,
        side: index % 2 === 0 ? 'SHORT' : 'LONG',
        openedTimeSec: 1_767_225_600 + position * 3_600,
        closedTimeSec: 1_767_229_200 + position * 3_600,
        entryPrice: '100.5',
        exitPrice: '101.5',
        stopLoss: null,
        takeProfit: null,
        quantity: '1',
        grossPnlUsd: '1',
        feeUsd: '0.1',
        slippageUsd: '0.05',
        netPnlUsd: '0.85',
        pnlPercent: '0.85',
        closeReason: 'Signal',
      };
    }),
  );
}

function fulfilledRuns(results: PromiseSettledResult<BacktestRunRow>[]): BacktestRunRow[] {
  return results
    .filter(
      (result): result is PromiseFulfilledResult<BacktestRunRow> => result.status === 'fulfilled',
    )
    .map((result) => result.value);
}

/**
 * Holds the account advisory lock on a second connection, then checks that `operation` waits for
 * it in `pg_locks` before the lock is released. The condition poll fails when the repository does
 * not take the lock, so no fixed wait races the product.
 */
async function expectWaitsForUserLock<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: getTestDatabaseUrl().testUrl });
  await client.connect();
  try {
    const pidResult = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
    const pid = pidResult.rows[0]?.pid;
    if (pid === undefined) throw new Error('PostgreSQL returned no backend pid.');
    await client.query('select pg_advisory_lock(hashtext($1))', [userId]);

    const pending = operation();
    // Keep an early failure from becoming an unhandled rejection while the poll waits.
    pending.catch(() => undefined);
    try {
      await expect
        .poll(
          async () => {
            const result = await pool.query<{ count: number }>(
              `select count(*)::int as count
             from pg_locks waiting
             join pg_locks held
               on held.locktype = waiting.locktype
              and held.classid = waiting.classid
              and held.objid = waiting.objid
              and held.objsubid = waiting.objsubid
             where waiting.locktype = 'advisory'
               and waiting.granted = false
               and held.granted = true
               and held.pid = $1`,
              [pid],
            );
            return result.rows[0]?.count ?? 0;
          },
          { timeout: 2_000, interval: 25 },
        )
        .toBeGreaterThan(0);
    } finally {
      await client.query('select pg_advisory_unlock(hashtext($1))', [userId]);
    }

    return await pending;
  } finally {
    await client.end();
  }
}

describe('active run guard', () => {
  it('creates one run and reports the active run when two calls race', async () => {
    const { repo } = setup();
    const userId = await createUser();

    const results = await Promise.allSettled([
      repo.createRunningRun(userId, createInput()),
      repo.createRunningRun(userId, createInput()),
    ]);

    const created = fulfilledRuns(results);
    const rejected = results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result): unknown => result.reason);
    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const [run] = created;
    const [error] = rejected;
    expect(error).toBeInstanceOf(BacktestRepositoryError);
    expect(error).toMatchObject({
      code: 'BACKTEST_ALREADY_RUNNING',
      activeRun: { id: run?.id },
    });
    expect(run).toMatchObject({ status: 'running', origin: 'manual', progressPercent: 0 });
    expect(await repo.findActiveByUser(userId)).toMatchObject({ id: run?.id });
    expect(await repo.listByUser(userId)).toHaveLength(1);
  });

  it('waits for the account lock before allocating a run number', async () => {
    const { repo } = setup();
    const userId = await createUser();

    const run = await expectWaitsForUserLock(userId, () =>
      repo.createRunningRun(userId, createInput()),
    );
    expect(run).toMatchObject({ status: 'running', runNumber: 1 });
  });

  it('numbers runs per account and frees the guard when a run fails to enqueue', async () => {
    const { clock, repo } = setup();
    const userA = await createUser();
    const userB = await createUser();

    const first = await repo.createRunningRun(userA, createInput());
    expect(first.runNumber).toBe(1);

    clock.advance(5_000);
    await repo.markEnqueueFailed(first.id, 'QUEUE_UNAVAILABLE', 'The job queue rejected the run.');

    const failed = await repo.findByIdForUser(userA, first.id);
    expect(failed).toMatchObject({
      status: 'failed',
      failureCode: 'QUEUE_UNAVAILABLE',
      failureReason: 'The job queue rejected the run.',
    });
    expect(failed?.endedAt).toEqual(new Date('2026-01-01T00:00:05.000Z'));
    expect(await repo.findActiveByUser(userA)).toBeNull();

    await repo.markEnqueueFailed(
      first.id,
      'LATE_FAILURE',
      'A late failure must not replace the first one.',
    );
    const stillFailed = await repo.findByIdForUser(userA, first.id);
    expect(stillFailed).toMatchObject({
      status: 'failed',
      failureCode: 'QUEUE_UNAVAILABLE',
      failureReason: 'The job queue rejected the run.',
    });
    expect(stillFailed?.endedAt).toEqual(new Date('2026-01-01T00:00:05.000Z'));

    const second = await repo.createRunningRun(userA, createInput());
    expect(second.runNumber).toBe(2);

    const otherAccount = await repo.createRunningRun(userB, createInput());
    expect(otherAccount.runNumber).toBe(1);
  });
});

describe('detail snapshot and drift', () => {
  it('keeps the run snapshot and reports drift after an edit and a soft delete', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const strategyId = await createStrategy(userId);
    const run = await repo.createRunningRun(userId, libraryInput(strategyId));
    await db.insert(backtestRunSeries).values({
      runId: run.id,
      equityCurveJson: [{ timeSec: 1_767_225_600, accountValueUsd: 10_000 }],
      assumptionsJson: ['Fees are charged on both sides.'],
      supportLevel: '90000',
      resistanceLevel: '100000',
    });

    await db
      .update(strategies)
      .set({ name: 'Momentum Reversal', currentVersion: '1.0.1', revision: 2 })
      .where(eq(strategies.id, strategyId));

    const edited = await repo.findDetailByIdForUser(userId, run.id);
    expect(edited?.run).toMatchObject({
      strategyNameSnapshot: 'Momentum Breakout',
      strategyVersionSnapshot: '1.0.0',
      rulesSnapshot: ['Entry: RSI below 30', 'Exit: RSI above 70'],
    });
    expect(edited?.drift).toEqual({
      deletedFromLibrary: false,
      currentName: 'Momentum Reversal',
      currentVersion: '1.0.1',
    });
    expect(edited?.series).toMatchObject({
      equityCurveJson: [{ timeSec: 1_767_225_600, accountValueUsd: 10_000 }],
      assumptionsJson: ['Fees are charged on both sides.'],
      supportLevel: '90000',
      resistanceLevel: '100000',
    });

    await db
      .update(strategies)
      .set({ deletedAt: new Date('2026-01-02T00:00:00.000Z') })
      .where(eq(strategies.id, strategyId));

    const deleted = await repo.findDetailByIdForUser(userId, run.id);
    expect(deleted?.drift).toEqual({
      deletedFromLibrary: true,
      currentName: null,
      currentVersion: null,
    });
    expect(deleted?.run).toMatchObject({
      strategyNameSnapshot: 'Momentum Breakout',
      strategyVersionSnapshot: '1.0.0',
      rulesSnapshot: ['Entry: RSI below 30', 'Exit: RSI above 70'],
    });
  });

  it('never reports Library drift for unsaved and builtin runs', async () => {
    const { repo } = setup();
    const userId = await createUser();

    const unsaved = await repo.createRunningRun(userId, createInput({ strategyOrigin: 'unsaved' }));
    await repo.markEnqueueFailed(
      unsaved.id,
      'QUEUE_UNAVAILABLE',
      'The job queue rejected the run.',
    );
    const builtin = await repo.createRunningRun(
      userId,
      createInput({
        strategyOrigin: 'builtin',
        strategyNameSnapshot: 'Support and Resistance',
        rulesSnapshot: ['Entry: close above resistance'],
        executableDefinitionSnapshot: null,
      }),
    );

    const unsavedDetail = await repo.findDetailByIdForUser(userId, unsaved.id);
    expect(unsavedDetail?.drift).toEqual({
      deletedFromLibrary: false,
      currentName: null,
      currentVersion: null,
    });
    expect(unsavedDetail?.series).toBeNull();

    const builtinDetail = await repo.findDetailByIdForUser(userId, builtin.id);
    expect(builtinDetail?.run).toMatchObject({ strategyNameSnapshot: 'Support and Resistance' });
    expect(builtinDetail?.drift).toEqual({
      deletedFromLibrary: false,
      currentName: null,
      currentVersion: null,
    });
  });
});

describe('trade pagination', () => {
  it('returns the requested page in trade index order with the total count', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const run = await repo.createRunningRun(userId, createInput());
    await seedTrades(run.id, 30);

    const page = await repo.listTradesPage(userId, run.id, 2, 10);

    expect(page?.total).toBe(30);
    expect(page?.items.map((trade) => trade.tradeIndex)).toEqual([
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    ]);
    expect(page?.items[0]).toMatchObject({ side: 'LONG', entryPrice: '100.5', exitPrice: '101.5' });
    expect(page?.items[1]).toMatchObject({ side: 'SHORT' });
  });
});

describe('cancellation flags', () => {
  it('sets cancel_requested_at only while running and clears it on request', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();
    const run = await repo.createRunningRun(userId, createInput());

    clock.advance(7_000);
    const requested = await repo.requestCancel(userId, run.id);
    expect(requested?.cancelRequestedAt).toEqual(new Date('2026-01-01T00:00:07.000Z'));

    await repo.clearCancelRequest(userId, run.id);
    expect((await repo.findByIdForUser(userId, run.id))?.cancelRequestedAt).toBeNull();

    clock.advance(1_000);
    await repo.requestCancel(userId, run.id);
    await repo.markEnqueueFailed(run.id, 'QUEUE_UNAVAILABLE', 'The job queue rejected the run.');
    clock.advance(1_000);
    const terminal = await repo.requestCancel(userId, run.id);
    expect(terminal).toMatchObject({
      status: 'failed',
      cancelRequestedAt: new Date('2026-01-01T00:00:08.000Z'),
    });
    expect(terminal?.endedAt).toEqual(new Date('2026-01-01T00:00:08.000Z'));

    await repo.clearCancelRequest(userId, run.id);
    expect((await repo.findByIdForUser(userId, run.id))?.cancelRequestedAt).toEqual(
      new Date('2026-01-01T00:00:08.000Z'),
    );
  });
});

describe('list, order, and filters', () => {
  it('lists newest first, filters by strategy, and applies the limit', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();
    const strategyA = await createStrategy(userId, 'Strategy A');
    const strategyB = await createStrategy(userId, 'Strategy B');

    const first = await repo.createRunningRun(userId, libraryInput(strategyA));
    await repo.markEnqueueFailed(first.id, 'QUEUE_UNAVAILABLE', 'The job queue rejected the run.');
    clock.advance(1_000);
    const second = await repo.createRunningRun(userId, libraryInput(strategyB));
    await repo.markEnqueueFailed(second.id, 'QUEUE_UNAVAILABLE', 'The job queue rejected the run.');
    clock.advance(1_000);
    const third = await repo.createRunningRun(userId, libraryInput(strategyA));

    const all = await repo.listByUser(userId);
    expect(all.map((run) => run.id)).toEqual([third.id, second.id, first.id]);

    const forA = await repo.listByUser(userId, { strategyId: strategyA });
    expect(forA.map((run) => run.id)).toEqual([third.id, first.id]);

    const limited = await repo.listByUser(userId, { limit: 1 });
    expect(limited.map((run) => run.id)).toEqual([third.id]);
  });
});

describe('ownership isolation', () => {
  it('returns null for another user run and leaves it unchanged', async () => {
    const { repo } = setup();
    const ownerId = await createUser();
    const otherId = await createUser();
    const strategyId = await createStrategy(ownerId);
    const run = await repo.createRunningRun(ownerId, libraryInput(strategyId));

    expect(await repo.findByIdForUser(otherId, run.id)).toBeNull();
    expect(await repo.findDetailByIdForUser(otherId, run.id)).toBeNull();
    expect(await repo.listTradesPage(otherId, run.id, 1, 10)).toBeNull();
    expect(await repo.requestCancel(otherId, run.id)).toBeNull();
    expect(await repo.listByUser(otherId)).toEqual([]);
    expect(await repo.findActiveByUser(otherId)).toBeNull();

    const stored = await repo.findByIdForUser(ownerId, run.id);
    expect(stored).toMatchObject({ status: 'running', cancelRequestedAt: null });
    expect(await repo.findDetailByIdForUser(ownerId, run.id)).not.toBeNull();
  });
});
