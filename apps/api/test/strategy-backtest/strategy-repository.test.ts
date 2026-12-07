// Behaviour of the Strategy Library Drizzle repository: versioned saves, optimistic locking,
// the 200-item capacity limit under concurrency, the 15-second soft-delete restore window, one
// active signal source per account, and ownership isolation. The tests run against the real
// PostgreSQL test database that `apps/api/test/global-setup.ts` rebuilds from `apps/api/drizzle/`.
//
// How these tests run: `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-repository.test.ts`.
// Expected values come from
// `docs/build/feat/strategy-backtest/implementation/plan/task-25-strategy-repository.md`,
// `docs/architecture/21-database.md` (Strategy Library constraints), ADR-016 in
// `docs/architecture/30-decisions.md`, SL-07 in `docs/UCs/strategy-engine.md`, and the copy naming
// in `docs/design/prototype/screens/Library.dc.html` (`uniqueName`). Mutation evidence is recorded in
// `docs/build/feat/strategy-backtest/implementation/reports/task-25-strategy-repository.md`.
import { randomUUID } from 'node:crypto';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { user } from '../../src/database/schema/auth';
import { strategies, strategyVersions } from '../../src/database/schema/strategy';
import {
  createStrategyRepository,
  StrategyRepositoryError,
  type CreateStrategyRowInput,
  type UpdateStrategyRowInput,
} from '../../src/repositories/strategy.repository';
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

  return { clock, repo: createStrategyRepository(db, { now: clock.now }) };
}

async function createUser(): Promise<string> {
  const id = `strategy-repository-${randomUUID()}`;

  await db.insert(user).values({ id, name: 'Strategy Repository', email: `${id}@example.com` });
  userIds.push(id);

  return id;
}

function createInput(overrides: Partial<CreateStrategyRowInput> = {}): CreateStrategyRowInput {
  return {
    kind: 'strategy',
    name: 'Momentum Breakout',
    source: 'Written by you',
    tags: ['momentum'],
    inputMode: 'prompt',
    prompt: 'Buy when RSI is low and sell when it is high',
    url: null,
    rules: ['Entry: RSI below 30', 'Exit: RSI above 70'],
    executableDefinition: { kind: 'rsi', period: 14 },
    blocks: null,
    voteMethod: null,
    weights: null,
    ...overrides,
  };
}

function updateInput(overrides: Partial<UpdateStrategyRowInput> = {}): UpdateStrategyRowInput {
  return {
    name: 'Momentum Breakout',
    tags: ['momentum'],
    inputMode: 'prompt',
    prompt: 'Buy when RSI is low and sell when it is high',
    url: null,
    rules: ['Entry: RSI below 30', 'Exit: RSI above 70'],
    executableDefinition: { kind: 'rsi', period: 14 },
    blocks: null,
    voteMethod: null,
    weights: null,
    ...overrides,
  };
}

async function countVersionRows(strategyId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(strategyVersions)
    .where(eq(strategyVersions.strategyId, strategyId));

  return row?.value ?? -1;
}

async function countActive(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(strategies)
    .where(and(eq(strategies.userId, userId), isNull(strategies.deletedAt)));

  return row?.value ?? -1;
}

/** Reads the deleted row through SQL, because the repository hides soft-deleted rows. */
function readSignalSourceFlag(strategyId: string) {
  return pool.query<{ is_signal_source: boolean }>(
    'select is_signal_source from strategies where id = $1',
    [strategyId],
  );
}

async function seedActiveStrategies(userId: string, amount: number): Promise<void> {
  const rows = Array.from({ length: amount }, (_, index) => ({
    userId,
    kind: 'strategy',
    name: `Seeded ${index + 1}`,
    source: 'Written by you',
    tags: [],
    currentVersion: '1.0.0',
  }));

  await db.insert(strategies).values(rows);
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

function rejectionCode(result: PromiseSettledResult<unknown>): string | undefined {
  if (result.status !== 'rejected') return undefined;

  return result.reason instanceof StrategyRepositoryError ? result.reason.code : undefined;
}

describe('versioned saves and renames', () => {
  it('increments the patch version on save and keeps it on rename', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();

    const created = await repo.createWithLimitLock(userId, createInput());

    expect(created.currentVersion).toBe('1.0.0');
    expect(created.revision).toBe(1);
    expect(await countVersionRows(created.id)).toBe(1);

    clock.advance(1_000);
    const updated = await repo.updateVersionWithOptimisticLock(userId, created.id, {
      ...updateInput(),
      rules: ['Entry: RSI below 25', 'Exit: RSI above 75'],
      expectedRevision: 1,
    });

    expect(updated.currentVersion).toBe('1.0.1');
    expect(updated.revision).toBe(2);
    expect(updated.rules).toEqual(['Entry: RSI below 25', 'Exit: RSI above 75']);
    expect(await countVersionRows(created.id)).toBe(2);

    clock.advance(1_000);
    const renamed = await repo.renameWithOptimisticLock(userId, created.id, 'Momentum Reversal', 2);

    expect(renamed.name).toBe('Momentum Reversal');
    expect(renamed.currentVersion).toBe('1.0.1');
    expect(renamed.revision).toBe(3);
    expect(await countVersionRows(created.id)).toBe(2);

    const stored = await repo.findByIdForUser(userId, created.id);

    expect(stored?.name).toBe('Momentum Reversal');
    expect(stored?.rules).toEqual(['Entry: RSI below 25', 'Exit: RSI above 75']);
  });

  it('rejects a name that another active item already uses', async () => {
    const { repo } = setup();
    const userId = await createUser();

    const first = await repo.createWithLimitLock(userId, createInput({ name: 'Alpha' }));

    await expect(
      repo.createWithLimitLock(userId, createInput({ name: 'alpha' })),
    ).rejects.toMatchObject({ code: 'STRATEGY_NAME_TAKEN' });

    const second = await repo.createWithLimitLock(userId, createInput({ name: 'Beta' }));

    await expect(
      repo.updateVersionWithOptimisticLock(userId, second.id, {
        ...updateInput({ name: 'ALPHA' }),
        expectedRevision: second.revision,
      }),
    ).rejects.toMatchObject({ code: 'STRATEGY_NAME_TAKEN' });

    const stored = await repo.findByIdForUser(userId, first.id);

    expect(stored?.name).toBe('Alpha');

    const unchanged = await repo.findByIdForUser(userId, second.id);

    expect(unchanged?.name).toBe('Beta');
    expect(unchanged?.revision).toBe(1);
    expect(await countVersionRows(second.id)).toBe(1);
  });

  it('rejects a rename with a stale revision or a name in use and keeps the row unchanged', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const alpha = await repo.createWithLimitLock(userId, createInput({ name: 'Alpha' }));
    const beta = await repo.createWithLimitLock(userId, createInput({ name: 'Beta' }));

    await expect(
      repo.renameWithOptimisticLock(userId, alpha.id, 'Alpha Renamed', 99),
    ).rejects.toMatchObject({ code: 'STRATEGY_CONFLICT' });
    await expect(repo.renameWithOptimisticLock(userId, alpha.id, 'BETA', 1)).rejects.toMatchObject({
      code: 'STRATEGY_NAME_TAKEN',
    });

    const stored = await repo.findByIdForUser(userId, alpha.id);

    expect(stored?.name).toBe('Alpha');
    expect(stored?.revision).toBe(1);
    expect(stored?.currentVersion).toBe('1.0.0');
    expect(await countVersionRows(alpha.id)).toBe(1);
    expect((await repo.findByIdForUser(userId, beta.id))?.name).toBe('Beta');
  });
});

describe('optimistic locking', () => {
  it('keeps one of two concurrent edits and returns STRATEGY_CONFLICT for the other', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const created = await repo.createWithLimitLock(userId, createInput());

    const results = await Promise.allSettled([
      repo.updateVersionWithOptimisticLock(userId, created.id, {
        ...updateInput(),
        rules: ['Entry: close above MA50', 'Exit: close below MA50'],
        expectedRevision: 1,
      }),
      repo.updateVersionWithOptimisticLock(userId, created.id, {
        ...updateInput(),
        rules: ['Entry: RSI below 20', 'Exit: RSI above 80'],
        expectedRevision: 1,
      }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.map(rejectionCode).filter((code) => code !== undefined)).toEqual([
      'STRATEGY_CONFLICT',
    ]);

    const stored = await repo.findByIdForUser(userId, created.id);

    expect(stored?.revision).toBe(2);
    expect(stored?.currentVersion).toBe('1.0.1');
    expect(await countVersionRows(created.id)).toBe(2);
  });
});

describe('library capacity', () => {
  it('keeps 200 active items when eight creates race at 199', async () => {
    const { repo } = setup();
    const userId = await createUser();

    await seedActiveStrategies(userId, 199);

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        repo.createWithLimitLock(userId, createInput({ name: `Racing ${index + 1}` })),
      ),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results
      .map(rejectionCode)
      .filter((code): code is string => code !== undefined);

    expect(rejected).toHaveLength(7);
    expect(new Set(rejected)).toEqual(new Set(['LIBRARY_LIMIT_REACHED']));
    expect(await countActive(userId)).toBe(200);
  });

  it('frees a capacity slot when an item is soft-deleted', async () => {
    const { repo } = setup();
    const userId = await createUser();

    await seedActiveStrategies(userId, 199);
    const last = await repo.createWithLimitLock(userId, createInput({ name: 'Last Slot' }));

    expect(await countActive(userId)).toBe(200);

    await repo.softDelete(userId, last.id);
    const replacement = await repo.createWithLimitLock(userId, createInput({ name: 'Freed Slot' }));

    expect(replacement.name).toBe('Freed Slot');
    expect(await countActive(userId)).toBe(200);
  });

  it('refuses a restore that would exceed the capacity limit', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const item = await repo.createWithLimitLock(userId, createInput());

    await repo.softDelete(userId, item.id);
    await seedActiveStrategies(userId, 200);

    await expect(repo.restoreWithinWindow(userId, item.id)).rejects.toMatchObject({
      code: 'LIBRARY_LIMIT_REACHED',
    });
    expect(await repo.findByIdForUser(userId, item.id)).toBeNull();
    expect(await countActive(userId)).toBe(200);
  });

  it('refuses a duplicate when the library is full', async () => {
    const { repo } = setup();
    const userId = await createUser();

    await seedActiveStrategies(userId, 199);
    const source = await repo.createWithLimitLock(userId, createInput({ name: 'Source' }));

    await expect(repo.duplicateWithLimitLock(userId, source.id)).rejects.toMatchObject({
      code: 'LIBRARY_LIMIT_REACHED',
    });
    expect(await countActive(userId)).toBe(200);
  });
});

describe('soft delete and restore', () => {
  it('restores inside the 15-second window and refuses after it', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();

    const inside = await repo.createWithLimitLock(userId, createInput({ name: 'Inside Window' }));
    const deleted = await repo.softDelete(userId, inside.id);

    expect(deleted.deletedId).toBe(inside.id);
    expect(deleted.undoExpiresAt).toBe('2026-01-01T00:00:15.000Z');
    expect(await repo.findByIdForUser(userId, inside.id)).toBeNull();

    clock.advance(15_000);
    const restored = await repo.restoreWithinWindow(userId, inside.id);

    expect(restored.id).toBe(inside.id);
    expect(restored.currentVersion).toBe('1.0.0');
    expect(await repo.findByIdForUser(userId, inside.id)).not.toBeNull();

    const outside = await repo.createWithLimitLock(userId, createInput({ name: 'Outside Window' }));

    await repo.softDelete(userId, outside.id);
    clock.advance(15_001);
    await expect(repo.restoreWithinWindow(userId, outside.id)).rejects.toMatchObject({
      code: 'RESTORE_WINDOW_EXPIRED',
    });
    expect(await repo.findByIdForUser(userId, outside.id)).toBeNull();
  });

  it('refuses a restore whose name another item took after the delete', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const deleted = await repo.createWithLimitLock(userId, createInput({ name: 'Alpha' }));

    await repo.softDelete(userId, deleted.id);
    await repo.createWithLimitLock(userId, createInput({ name: 'Alpha' }));

    await expect(repo.restoreWithinWindow(userId, deleted.id)).rejects.toMatchObject({
      code: 'STRATEGY_NAME_TAKEN',
    });
    expect(await repo.findByIdForUser(userId, deleted.id)).toBeNull();
  });

  it('keeps an item in place after restore and moves an edited item to the top', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();
    const older = await repo.createWithLimitLock(userId, createInput({ name: 'Older' }));

    clock.advance(1_000);
    const newer = await repo.createWithLimitLock(userId, createInput({ name: 'Newer' }));

    expect((await repo.listByUser(userId)).items.map((item) => item.name)).toEqual([
      'Newer',
      'Older',
    ]);

    clock.advance(1_000);
    await repo.softDelete(userId, older.id);
    clock.advance(1_000);
    await repo.restoreWithinWindow(userId, older.id);
    expect((await repo.listByUser(userId)).items.map((item) => item.name)).toEqual([
      'Newer',
      'Older',
    ]);

    clock.advance(1_000);
    await repo.updateVersionWithOptimisticLock(userId, older.id, {
      ...updateInput({ name: 'Older' }),
      expectedRevision: 1,
    });
    expect((await repo.listByUser(userId)).items.map((item) => item.name)).toEqual([
      'Older',
      'Newer',
    ]);
    expect((await repo.findByIdForUser(userId, newer.id))?.name).toBe('Newer');
  });

  it('treats a soft-deleted item as missing for edits, rename, duplicate, and signal source', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const item = await repo.createWithLimitLock(userId, createInput({ name: 'Gone' }));

    await repo.softDelete(userId, item.id);

    await expect(
      repo.updateVersionWithOptimisticLock(userId, item.id, updateInput()),
    ).rejects.toMatchObject({ code: 'STRATEGY_NOT_FOUND' });
    await expect(repo.renameWithOptimisticLock(userId, item.id, 'Back')).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    await expect(repo.duplicateWithLimitLock(userId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    await expect(repo.setSignalSource(userId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });

    const restored = await repo.restoreWithinWindow(userId, item.id);

    expect(restored.name).toBe('Gone');
    await expect(repo.restoreWithinWindow(userId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    expect(await countVersionRows(item.id)).toBe(1);
  });

  it('hard-deletes only items deleted before the cutoff', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();
    const older = await repo.createWithLimitLock(userId, createInput({ name: 'Older' }));

    await repo.softDelete(userId, older.id);

    clock.advance(60_000);
    const newer = await repo.createWithLimitLock(userId, createInput({ name: 'Newer' }));

    await repo.softDelete(userId, newer.id);

    const purged = await repo.purgeExpiredDeleted(new Date('2026-01-01T00:00:30.000Z'));

    expect(purged).toBe(1);
    expect(await countVersionRows(older.id)).toBe(0);
    expect(await countVersionRows(newer.id)).toBe(1);
  });
});

describe('signal source', () => {
  it('keeps one active signal source and clears it on delete and restore', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const first = await repo.createWithLimitLock(userId, createInput({ name: 'Alpha' }));
    const second = await repo.createWithLimitLock(userId, createInput({ name: 'Beta' }));

    const chosenFirst = await repo.setSignalSource(userId, first.id);

    expect(chosenFirst.isSignalSource).toBe(true);

    const chosenSecond = await repo.setSignalSource(userId, second.id);

    expect(chosenSecond.isSignalSource).toBe(true);
    expect((await repo.findByIdForUser(userId, first.id))?.isSignalSource).toBe(false);
    expect((await repo.findByIdForUser(userId, second.id))?.isSignalSource).toBe(true);

    await repo.softDelete(userId, second.id);
    expect(await repo.findByIdForUser(userId, second.id)).toBeNull();
    const deletedRow = await readSignalSourceFlag(second.id);

    expect(deletedRow.rows[0]?.is_signal_source).toBe(false);

    const restoredSecond = await repo.restoreWithinWindow(userId, second.id);

    expect(restoredSecond.isSignalSource).toBe(false);
  });
});

describe('advisory lock', () => {
  it('waits for the account lock before create, duplicate, restore, and signal-source writes', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const first = await repo.createWithLimitLock(userId, createInput({ name: 'First' }));
    const second = await repo.createWithLimitLock(userId, createInput({ name: 'Second' }));
    const deleted = await repo.createWithLimitLock(userId, createInput({ name: 'Deleted' }));

    await repo.softDelete(userId, deleted.id);

    const created = await expectWaitsForUserLock(userId, () =>
      repo.createWithLimitLock(userId, createInput({ name: 'Locked Create' })),
    );

    expect(created.name).toBe('Locked Create');

    const copy = await expectWaitsForUserLock(userId, () =>
      repo.duplicateWithLimitLock(userId, first.id),
    );

    expect(copy.name).toBe('First (copy)');

    const restored = await expectWaitsForUserLock(userId, () =>
      repo.restoreWithinWindow(userId, deleted.id),
    );

    expect(restored.id).toBe(deleted.id);

    const chosen = await expectWaitsForUserLock(userId, () =>
      repo.setSignalSource(userId, second.id),
    );

    expect(chosen.isSignalSource).toBe(true);
  });
});

describe('ownership isolation', () => {
  it('returns null and STRATEGY_NOT_FOUND for another user item', async () => {
    const { repo } = setup();
    const ownerId = await createUser();
    const otherId = await createUser();
    const item = await repo.createWithLimitLock(ownerId, createInput());

    expect(await repo.findByIdForUser(otherId, item.id)).toBeNull();
    expect((await repo.listByUser(otherId)).items).toEqual([]);

    await expect(
      repo.updateVersionWithOptimisticLock(otherId, item.id, updateInput()),
    ).rejects.toMatchObject({ code: 'STRATEGY_NOT_FOUND' });
    await expect(
      repo.renameWithOptimisticLock(otherId, item.id, 'Stolen Name'),
    ).rejects.toMatchObject({ code: 'STRATEGY_NOT_FOUND' });
    await expect(repo.duplicateWithLimitLock(otherId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    await expect(repo.softDelete(otherId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    await expect(repo.setSignalSource(otherId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });

    const stored = await repo.findByIdForUser(ownerId, item.id);

    expect(stored?.name).toBe('Momentum Breakout');

    await repo.softDelete(ownerId, item.id);
    await expect(repo.restoreWithinWindow(otherId, item.id)).rejects.toMatchObject({
      code: 'STRATEGY_NOT_FOUND',
    });
    expect(await repo.findByIdForUser(ownerId, item.id)).toBeNull();
  });
});

describe('list filters and order', () => {
  it('filters by kind and search text and sorts newest first', async () => {
    const { clock, repo } = setup();
    const userId = await createUser();

    const first = await repo.createWithLimitLock(
      userId,
      createInput({ name: 'Alpha Trend', tags: ['momentum'] }),
    );

    clock.advance(1_000);
    const second = await repo.createWithLimitLock(
      userId,
      createInput({
        kind: 'composite',
        name: 'MA + RSI',
        tags: ['composite'],
        blocks: ['MA', 'RSI'],
        voteMethod: 'majority',
        weights: [1, 1],
        executableDefinition: null,
      }),
    );

    clock.advance(1_000);
    const third = await repo.createWithLimitLock(
      userId,
      createInput({
        kind: 'composite',
        name: 'Bollinger Reversion',
        tags: ['reversion'],
        blocks: ['Bollinger Bands', 'RSI'],
        voteMethod: 'weighted',
        weights: [0.5, 0.5],
        executableDefinition: null,
      }),
    );

    const all = await repo.listByUser(userId);

    expect(all.items.map((item) => item.id)).toEqual([third.id, second.id, first.id]);
    expect(all.totalCount).toBe(3);

    const composites = await repo.listByUser(userId, { kind: 'composite' });

    expect(composites.items.map((item) => item.name)).toEqual(['Bollinger Reversion', 'MA + RSI']);
    expect(composites.totalCount).toBe(2);

    const byTag = await repo.listByUser(userId, { q: 'momentum' });

    expect(byTag.items.map((item) => item.name)).toEqual(['Alpha Trend']);

    const byName = await repo.listByUser(userId, { q: 'bollinger' });

    expect(byName.items.map((item) => item.name)).toEqual(['Bollinger Reversion']);

    await repo.softDelete(userId, second.id);
    const afterDelete = await repo.listByUser(userId);

    expect(afterDelete.items.map((item) => item.id)).toEqual([third.id, first.id]);
    expect(afterDelete.totalCount).toBe(2);
  });

  it('matches the percent and underscore search characters literally', async () => {
    const { repo } = setup();
    const userId = await createUser();

    await repo.createWithLimitLock(userId, createInput({ name: 'Alpha 100%' }));
    await repo.createWithLimitLock(userId, createInput({ name: 'Alpha 1000' }));
    await repo.createWithLimitLock(userId, createInput({ name: 'A_B' }));
    await repo.createWithLimitLock(userId, createInput({ name: 'AXB' }));

    const percent = await repo.listByUser(userId, { q: '100%' });

    expect(percent.items.map((item) => item.name)).toEqual(['Alpha 100%']);

    const underscore = await repo.listByUser(userId, { q: 'A_B' });

    expect(underscore.items.map((item) => item.name)).toEqual(['A_B']);
  });
});

describe('duplicate', () => {
  it('uses the first free copy suffix and starts the copy at version 1.0.0', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const source = await repo.createWithLimitLock(
      userId,
      createInput({ name: 'Momentum Breakout', tags: ['momentum', 'breakout'] }),
    );

    await repo.updateVersionWithOptimisticLock(userId, source.id, {
      ...updateInput(),
      tags: ['momentum', 'breakout'],
      rules: ['Entry: RSI below 20', 'Exit: RSI above 80'],
    });

    const firstCopy = await repo.duplicateWithLimitLock(userId, source.id);

    expect(firstCopy.name).toBe('Momentum Breakout (copy)');
    expect(firstCopy.currentVersion).toBe('1.0.0');
    expect(firstCopy.revision).toBe(1);
    expect(firstCopy.tags).toEqual(['momentum', 'breakout']);
    expect(firstCopy.rules).toEqual(['Entry: RSI below 20', 'Exit: RSI above 80']);

    const secondCopy = await repo.duplicateWithLimitLock(userId, source.id);

    expect(secondCopy.name).toBe('Momentum Breakout (copy) 2');
    expect(secondCopy.currentVersion).toBe('1.0.0');
    expect(secondCopy.id).not.toBe(firstCopy.id);
  });

  it('reuses a copy name released by a soft delete', async () => {
    const { repo } = setup();
    const userId = await createUser();
    const source = await repo.createWithLimitLock(userId, createInput({ name: 'Source' }));
    const firstCopy = await repo.duplicateWithLimitLock(userId, source.id);

    expect(firstCopy.name).toBe('Source (copy)');

    await repo.softDelete(userId, firstCopy.id);
    const secondCopy = await repo.duplicateWithLimitLock(userId, source.id);

    expect(secondCopy.name).toBe('Source (copy)');
    expect(secondCopy.id).not.toBe(firstCopy.id);
  });
});
