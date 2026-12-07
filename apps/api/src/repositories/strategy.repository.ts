// Data access for the Strategy Library (ADR-016). `strategies` keeps the mutable metadata of each
// item; `strategy_versions` is append-only, one row per save. This module owns the advisory-locked
// capacity check, the `revision` optimistic lock, the short soft-delete restore window, and the
// single active signal source per account. It returns plain records and typed errors; the service
// maps them to HTTP responses.
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../database/client';
import { strategies, strategyVersions } from '../database/schema/index';

export const STRATEGY_LIBRARY_LIMIT = 200;
export const STRATEGY_UNDO_WINDOW_MS = 15_000;

export type StrategyRepositoryErrorCode =
  | 'STRATEGY_NOT_FOUND'
  | 'STRATEGY_NAME_TAKEN'
  | 'STRATEGY_CONFLICT'
  | 'LIBRARY_LIMIT_REACHED'
  | 'RESTORE_WINDOW_EXPIRED';

export class StrategyRepositoryError extends Error {
  constructor(
    readonly code: StrategyRepositoryErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'StrategyRepositoryError';
  }
}

export interface StrategyRecord {
  id: string;
  userId: string;
  kind: string;
  name: string;
  source: string;
  tags: string[];
  currentVersion: string;
  revision: number;
  isSignalSource: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  inputMode: string | null;
  prompt: string | null;
  url: string | null;
  rules: string[];
  executableDefinition: Record<string, unknown> | null;
  blocks: string[] | null;
  voteMethod: string | null;
  weights: number[] | null;
}

export interface StrategyVersionInput {
  inputMode: string | null;
  prompt: string | null;
  url: string | null;
  rules: string[];
  executableDefinition: Record<string, unknown> | null;
  blocks: string[] | null;
  voteMethod: string | null;
  weights: number[] | null;
}

export interface CreateStrategyRowInput extends StrategyVersionInput {
  kind: 'strategy' | 'composite';
  name: string;
  source: string;
  tags: string[];
}

export interface UpdateStrategyRowInput extends StrategyVersionInput {
  name: string;
  tags: string[];
  expectedRevision?: number;
}

export interface StrategyListFilters {
  kind?: 'all' | 'strategy' | 'composite';
  q?: string;
}

export interface StrategyListResult {
  items: StrategyRecord[];
  totalCount: number;
}

export interface StrategyRepository {
  listByUser(userId: string, filters?: StrategyListFilters): Promise<StrategyListResult>;
  findByIdForUser(userId: string, id: string): Promise<StrategyRecord | null>;
  createWithLimitLock(
    userId: string,
    input: CreateStrategyRowInput,
    transaction?: StrategyTransaction,
  ): Promise<StrategyRecord>;
  updateVersionWithOptimisticLock(
    userId: string,
    id: string,
    input: UpdateStrategyRowInput,
  ): Promise<StrategyRecord>;
  renameWithOptimisticLock(
    userId: string,
    id: string,
    name: string,
    expectedRevision?: number,
  ): Promise<StrategyRecord>;
  duplicateWithLimitLock(userId: string, id: string): Promise<StrategyRecord>;
  softDelete(userId: string, id: string): Promise<{ deletedId: string; undoExpiresAt: string }>;
  restoreWithinWindow(userId: string, id: string): Promise<StrategyRecord>;
  setSignalSource(userId: string, id: string): Promise<StrategyRecord>;
  clearSignalSource(userId: string): Promise<void>;
  purgeExpiredDeleted(cutoff: Date): Promise<number>;
}

export type StrategyTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

type Transaction = StrategyTransaction;

type StrategyRow = typeof strategies.$inferSelect;

const recordColumns = {
  id: strategies.id,
  userId: strategies.userId,
  kind: strategies.kind,
  name: strategies.name,
  source: strategies.source,
  tags: strategies.tags,
  currentVersion: strategies.currentVersion,
  revision: strategies.revision,
  isSignalSource: strategies.isSignalSource,
  deletedAt: strategies.deletedAt,
  createdAt: strategies.createdAt,
  updatedAt: strategies.updatedAt,
  inputMode: strategyVersions.inputMode,
  prompt: strategyVersions.prompt,
  url: strategyVersions.url,
  rules: strategyVersions.rulesJson,
  executableDefinition: strategyVersions.executableDefinitionJson,
  blocks: strategyVersions.blocksJson,
  voteMethod: strategyVersions.voteMethod,
  weights: strategyVersions.weightsJson,
};

const versionJoin = and(
  eq(strategyVersions.strategyId, strategies.id),
  eq(strategyVersions.version, strategies.currentVersion),
);

const NOT_FOUND_MESSAGE = 'That strategy is not in your library.';
const NAME_TAKEN_MESSAGE = 'That name is already used in your library.';
const CONFLICT_MESSAGE = 'This strategy changed in another tab. Reload it and try again.';
const LIMIT_REACHED_MESSAGE = 'Your library is full (200 items). Delete an item to save a new one.';
const RESTORE_EXPIRED_MESSAGE = 'The undo window for this strategy has passed.';

function notFound(): StrategyRepositoryError {
  return new StrategyRepositoryError('STRATEGY_NOT_FOUND', NOT_FOUND_MESSAGE);
}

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

/** Maps the partial unique index on the active name to a typed error. */
async function withNameConflictMapping<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const postgres = postgresError(error);

    if (postgres?.code === '23505' && postgres.constraint === 'uq_strategies_user_name_active') {
      throw new StrategyRepositoryError('STRATEGY_NAME_TAKEN', NAME_TAKEN_MESSAGE, {
        cause: error,
      });
    }
    throw error;
  }
}

function nextPatchVersion(version: string): string {
  const [major = 1, minor = 0, patch = 0] = version.split('.').map(Number);

  return `${major}.${minor}.${patch + 1}`;
}

/** Escapes LIKE wildcards so the search text matches literally, without regard to case. */
function containsPattern(value: string): string {
  return `%${value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
}

function versionValues(input: StrategyVersionInput) {
  return {
    inputMode: input.inputMode,
    prompt: input.prompt,
    url: input.url,
    rulesJson: input.rules,
    executableDefinitionJson: input.executableDefinition,
    blocksJson: input.blocks,
    voteMethod: input.voteMethod,
    weightsJson: input.weights,
  };
}

async function lockUser(tx: Transaction, userId: string): Promise<void> {
  // Serializes the capacity check and the signal-source swap for one account. Edits and deletes
  // serialize on the strategy row lock instead.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

async function countActiveRows(tx: Transaction, userId: string): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(strategies)
    .where(and(eq(strategies.userId, userId), isNull(strategies.deletedAt)));

  return row?.value ?? 0;
}

async function assertCapacity(tx: Transaction, userId: string): Promise<void> {
  if ((await countActiveRows(tx, userId)) >= STRATEGY_LIBRARY_LIMIT) {
    throw new StrategyRepositoryError('LIBRARY_LIMIT_REACHED', LIMIT_REACHED_MESSAGE);
  }
}

async function selectRecord(
  executor: Pick<Database, 'select'>,
  userId: string,
  id: string,
): Promise<StrategyRecord | undefined> {
  const [record] = await executor
    .select(recordColumns)
    .from(strategies)
    .innerJoin(strategyVersions, versionJoin)
    .where(and(eq(strategies.userId, userId), eq(strategies.id, id), isNull(strategies.deletedAt)));

  return record;
}

async function requireRecord(
  executor: Pick<Database, 'select'>,
  userId: string,
  id: string,
): Promise<StrategyRecord> {
  const record = await selectRecord(executor, userId, id);

  if (!record) throw notFound();

  return record;
}

async function lockActiveRow(tx: Transaction, userId: string, id: string): Promise<StrategyRow> {
  const [row] = await tx
    .select()
    .from(strategies)
    .where(and(eq(strategies.userId, userId), eq(strategies.id, id), isNull(strategies.deletedAt)))
    .for('update');

  if (!row) throw notFound();

  return row;
}

async function lockDeletedRow(tx: Transaction, userId: string, id: string): Promise<Date> {
  const [row] = await tx
    .select()
    .from(strategies)
    .where(and(eq(strategies.userId, userId), eq(strategies.id, id)))
    .for('update');

  if (!row || row.deletedAt === null) throw notFound();

  return row.deletedAt;
}

async function firstFreeCopyName(
  tx: Transaction,
  userId: string,
  sourceName: string,
): Promise<string> {
  const takenRows = await tx
    .select({ name: strategies.name })
    .from(strategies)
    .where(and(eq(strategies.userId, userId), isNull(strategies.deletedAt)));
  const taken = new Set(takenRows.map((row) => row.name.toLowerCase()));

  const base = `${sourceName} (copy)`;
  let candidate = base;
  let suffix = 2;

  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base} ${suffix}`;
    suffix += 1;
  }

  return candidate;
}

export function createStrategyRepository(
  db: Database,
  options?: { now?: () => Date },
): StrategyRepository {
  const now = options?.now ?? (() => new Date());

  return {
    async listByUser(userId, filters) {
      const trimmedSearch = filters?.q?.trim() ?? '';
      const searchFilter =
        trimmedSearch.length > 0
          ? or(
              ilike(strategies.name, containsPattern(trimmedSearch)),
              sql`exists (
                select 1 from jsonb_array_elements_text(${strategies.tags}) as tag
                where tag ilike ${containsPattern(trimmedSearch)}
              )`,
            )
          : undefined;
      const kindFilter =
        filters?.kind !== undefined && filters.kind !== 'all'
          ? eq(strategies.kind, filters.kind)
          : undefined;
      const where = and(
        eq(strategies.userId, userId),
        isNull(strategies.deletedAt),
        kindFilter,
        searchFilter,
      );

      const items = await db
        .select(recordColumns)
        .from(strategies)
        .innerJoin(strategyVersions, versionJoin)
        .where(where)
        .orderBy(desc(strategies.updatedAt), asc(strategies.id));

      return { items, totalCount: items.length };
    },

    findByIdForUser(userId, id) {
      return selectRecord(db, userId, id).then((record) => record ?? null);
    },

    createWithLimitLock(userId, input, transaction) {
      const create = async (tx: Transaction) => {
        await lockUser(tx, userId);
        await assertCapacity(tx, userId);

        const at = now();
        const inserted = await tx
          .insert(strategies)
          .values({
            userId,
            kind: input.kind,
            name: input.name,
            source: input.source,
            tags: input.tags,
            currentVersion: '1.0.0',
            revision: 1,
            isSignalSource: false,
            createdAt: at,
            updatedAt: at,
          })
          .returning({ id: strategies.id });
        const insertedRow = inserted[0];

        if (!insertedRow) throw new Error('Insert into strategies returned no row.');

        await tx.insert(strategyVersions).values({
          strategyId: insertedRow.id,
          version: '1.0.0',
          ...versionValues(input),
        });

        return requireRecord(tx, userId, insertedRow.id);
      };

      return withNameConflictMapping(() =>
        transaction ? create(transaction) : db.transaction(create),
      );
    },

    updateVersionWithOptimisticLock(userId, id, input) {
      return withNameConflictMapping(() =>
        db.transaction(async (tx) => {
          const existing = await lockActiveRow(tx, userId, id);

          if (
            input.expectedRevision !== undefined &&
            input.expectedRevision !== existing.revision
          ) {
            throw new StrategyRepositoryError('STRATEGY_CONFLICT', CONFLICT_MESSAGE);
          }

          const version = nextPatchVersion(existing.currentVersion);
          const at = now();
          const updated = await tx
            .update(strategies)
            .set({
              name: input.name,
              tags: input.tags,
              currentVersion: version,
              revision: existing.revision + 1,
              updatedAt: at,
            })
            .where(and(eq(strategies.userId, userId), eq(strategies.id, id)))
            .returning({ id: strategies.id });

          if (updated.length === 0) throw notFound();

          await tx.insert(strategyVersions).values({
            strategyId: id,
            version,
            ...versionValues(input),
          });

          return requireRecord(tx, userId, id);
        }),
      );
    },

    renameWithOptimisticLock(userId, id, name, expectedRevision) {
      return withNameConflictMapping(() =>
        db.transaction(async (tx) => {
          const existing = await lockActiveRow(tx, userId, id);

          if (expectedRevision !== undefined && expectedRevision !== existing.revision) {
            throw new StrategyRepositoryError('STRATEGY_CONFLICT', CONFLICT_MESSAGE);
          }

          const updated = await tx
            .update(strategies)
            .set({
              name,
              revision: existing.revision + 1,
              updatedAt: now(),
            })
            .where(and(eq(strategies.userId, userId), eq(strategies.id, id)))
            .returning({ id: strategies.id });

          if (updated.length === 0) throw notFound();

          return requireRecord(tx, userId, id);
        }),
      );
    },

    duplicateWithLimitLock(userId, id) {
      return withNameConflictMapping(() =>
        db.transaction(async (tx) => {
          await lockUser(tx, userId);
          const source = await requireRecord(tx, userId, id);

          await assertCapacity(tx, userId);

          const at = now();
          const inserted = await tx
            .insert(strategies)
            .values({
              userId,
              kind: source.kind,
              name: await firstFreeCopyName(tx, userId, source.name),
              source: source.source,
              tags: source.tags,
              currentVersion: '1.0.0',
              revision: 1,
              isSignalSource: false,
              createdAt: at,
              updatedAt: at,
            })
            .returning({ id: strategies.id });
          const insertedRow = inserted[0];

          if (!insertedRow) throw new Error('Insert into strategies returned no row.');

          await tx.insert(strategyVersions).values({
            strategyId: insertedRow.id,
            version: '1.0.0',
            ...versionValues(source),
          });

          return requireRecord(tx, userId, insertedRow.id);
        }),
      );
    },

    async softDelete(userId, id) {
      const at = now();
      const updated = await db
        .update(strategies)
        .set({
          deletedAt: at,
          isSignalSource: false,
          // The item keeps its place in the list, so Undo returns it to the same position (SL-19).
          updatedAt: sql`${strategies.updatedAt}`,
        })
        .where(
          and(eq(strategies.userId, userId), eq(strategies.id, id), isNull(strategies.deletedAt)),
        )
        .returning({ id: strategies.id });
      const updatedRow = updated[0];

      if (!updatedRow) throw notFound();

      return {
        deletedId: updatedRow.id,
        undoExpiresAt: new Date(at.getTime() + STRATEGY_UNDO_WINDOW_MS).toISOString(),
      };
    },

    restoreWithinWindow(userId, id) {
      return withNameConflictMapping(() =>
        db.transaction(async (tx) => {
          await lockUser(tx, userId);
          const deletedAt = await lockDeletedRow(tx, userId, id);

          if (now().getTime() - deletedAt.getTime() > STRATEGY_UNDO_WINDOW_MS) {
            throw new StrategyRepositoryError('RESTORE_WINDOW_EXPIRED', RESTORE_EXPIRED_MESSAGE);
          }

          await assertCapacity(tx, userId);
          await tx
            .update(strategies)
            .set({
              deletedAt: null,
              isSignalSource: false,
              updatedAt: sql`${strategies.updatedAt}`,
            })
            .where(and(eq(strategies.userId, userId), eq(strategies.id, id)));

          return requireRecord(tx, userId, id);
        }),
      );
    },

    setSignalSource(userId, id) {
      return db.transaction(async (tx) => {
        await lockUser(tx, userId);
        await lockActiveRow(tx, userId, id);

        await tx
          .update(strategies)
          .set({
            isSignalSource: false,
            updatedAt: sql`${strategies.updatedAt}`,
          })
          .where(
            and(
              eq(strategies.userId, userId),
              eq(strategies.isSignalSource, true),
              isNull(strategies.deletedAt),
            ),
          );

        const updated = await tx
          .update(strategies)
          .set({
            isSignalSource: true,
            updatedAt: sql`${strategies.updatedAt}`,
          })
          .where(and(eq(strategies.userId, userId), eq(strategies.id, id)))
          .returning({ id: strategies.id });

        if (updated.length === 0) throw notFound();

        return requireRecord(tx, userId, id);
      });
    },

    async clearSignalSource(userId) {
      await db.transaction(async (tx) => {
        await lockUser(tx, userId);

        await tx
          .update(strategies)
          .set({
            isSignalSource: false,
            updatedAt: sql`${strategies.updatedAt}`,
          })
          .where(
            and(
              eq(strategies.userId, userId),
              eq(strategies.isSignalSource, true),
              isNull(strategies.deletedAt),
            ),
          );
      });
    },

    async purgeExpiredDeleted(cutoff) {
      const rows = await db
        .delete(strategies)
        .where(and(isNotNull(strategies.deletedAt), lt(strategies.deletedAt, cutoff)))
        .returning({ id: strategies.id });

      return rows.length;
    },
  };
}
