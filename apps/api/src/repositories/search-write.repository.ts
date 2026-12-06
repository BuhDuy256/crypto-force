import type {
  SearchConfiguration,
  SearchEvaluationContext,
  SearchVersions,
} from '@crypto-force/shared';
import { and, eq, sql } from 'drizzle-orm';
import { searchSessions, searchSnapshots, searchEngineArtifacts } from '../database/schema/search';
import { searchOperations, searchDispatch } from '../database/schema/search-coordination';
import type { Database } from '../database/client';

export interface SearchPreflightManifest {
  configuration: SearchConfiguration;
  evaluation: SearchEvaluationContext;
  domainSize: string;
  excludedCount: string;
  requiredWarmupBars: number;
  versions: SearchVersions;
  buildManifest: {
    abiVersion: 1;
    artifactDigest: string;
    nodeMajor: number;
    engineVersion: string;
    generatorVersions: { random: string; domain_guided: string };
  };
}
export type SearchWriteFailure =
  | { code: 'SEARCH_UNAVAILABLE' }
  | { code: 'OPERATION_KEY_REUSED' }
  | { code: 'REPLAY_UNAVAILABLE' }
  | { code: 'ACTIVE_SESSION_EXISTS' | 'STALE_COMMAND'; currentSessionId: string }
  | {
      code: 'RETRY_INPUT_MODE_MISMATCH';
      currentSessionId: string;
      retryInputMode: 'retained_snapshot' | 'reload_input' | null;
    };
export type SearchWriteResult =
  | { ok: true; sessionId: string; replayed: boolean; changed: boolean }
  | { ok: false; failure: SearchWriteFailure };
export interface SearchWriteRepository {
  findOperation(
    userId: string,
    operationKeyDigest: string,
    requestDigest: string,
  ): Promise<SearchWriteResult | null>;
  reserveStart(input: {
    userId: string;
    operationKeyDigest: string;
    requestDigest: string;
    preflight: SearchPreflightManifest;
  }): Promise<SearchWriteResult>;
  reserveRetry(input: {
    userId: string;
    sourceSessionId: string;
    operationKeyDigest: string;
    requestDigest: string;
    expectedCommandRevision: bigint;
    inputMode: 'retained_snapshot' | 'reload_input';
    currentNodeMajor: number;
  }): Promise<SearchWriteResult>;
  control(input: {
    userId: string;
    sessionId: string;
    action: 'pause' | 'resume' | 'stop';
    expectedCommandRevision: bigint;
  }): Promise<SearchWriteResult>;
  expirePausedSessions(userId: string): Promise<number>;
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

type Session = typeof searchSessions.$inferSelect;

const unavailable = (): SearchWriteResult => ({
  ok: false,
  failure: { code: 'SEARCH_UNAVAILABLE' },
});
const success = (sessionId: string, changed = true, replayed = false): SearchWriteResult => ({
  ok: true,
  sessionId,
  changed,
  replayed,
});
const stale = (id: string): SearchWriteResult => ({
  ok: false,
  failure: { code: 'STALE_COMMAND', currentSessionId: id },
});
const isActive = (s: Session) => ['running', 'pausing', 'paused'].includes(s.status);

async function lockUser(tx: Transaction, userId: string): Promise<boolean> {
  const result = await tx.execute(sql`SELECT 1 FROM "user" WHERE id = ${userId} FOR KEY SHARE`);

  return result.rows.length > 0;
}

async function expire(tx: Transaction, userId: string): Promise<number> {
  await tx
    .select({ id: searchSessions.id })
    .from(searchSessions)
    .where(eq(searchSessions.userId, userId))
    .orderBy(searchSessions.id)
    .for('update');
  const rows = await tx
    .select({ id: searchSessions.id })
    .from(searchSessions)
    .where(
      and(
        eq(searchSessions.userId, userId),
        sql`${searchSessions.status} = 'paused' AND ${searchSessions.pausedExpiresAt} <= statement_timestamp()`,
      ),
    )
    .orderBy(searchSessions.id)
    .for('update');

  for (const row of rows)
    await tx.execute(
      sql`SELECT search_finish_session(${row.id}::uuid, 'failed', '[]'::jsonb, 'PAUSED_EXPIRED')`,
    );

  return rows.length;
}

async function operation(
  tx: Transaction,
  input: { userId: string; operationKeyDigest: string; requestDigest: string },
): Promise<SearchWriteResult | null> {
  const [row] = await tx
    .select()
    .from(searchOperations)
    .where(
      and(
        eq(searchOperations.userId, input.userId),
        eq(searchOperations.operationKeyDigest, input.operationKeyDigest),
      ),
    );

  if (!row) return null;

  if (row.requestDigest !== input.requestDigest)
    return { ok: false, failure: { code: 'OPERATION_KEY_REUSED' } };

  if (row.state === 'expired' || row.sessionId === null) return unavailable();

  return success(row.sessionId, false, true);
}

async function active(tx: Transaction, userId: string): Promise<SearchWriteResult | null> {
  const [row] = await tx
    .select({ id: searchSessions.id })
    .from(searchSessions)
    .where(
      and(
        eq(searchSessions.userId, userId),
        sql`${searchSessions.status} IN ('running','pausing','paused')`,
      ),
    );

  return row
    ? { ok: false, failure: { code: 'ACTIVE_SESSION_EXISTS', currentSessionId: row.id } }
    : null;
}

async function dispatch(tx: Transaction, sessionId: string, revision: bigint) {
  await tx
    .insert(searchDispatch)
    .values({
      sessionId,
      kind: 'coordinate',
      state: 'pending',
      dedupKey: `coordinate:${sessionId}:${revision}`,
    })
    .onConflictDoNothing();
}

function snapshotValues(userId: string, p: SearchPreflightManifest) {
  return {
    userId,
    inputState: 'loading',
    inputStartedAt: sql`statement_timestamp()`,
    configurationJson: p.configuration,
    evaluationJson: p.evaluation,
    generatorId: p.configuration.method,
    generatorVersion: p.versions.generatorVersion,
    engineVersion: p.versions.engineVersion,
    scoreVersion: p.versions.scoreVersion,
    strategyVersionsJson: p.versions.strategyVersions,
    buildDigest: p.versions.buildDigest,
    buildManifestJson: p.buildManifest,
    domainSize: p.domainSize,
    excludedCount: p.excludedCount,
    requiredWarmupBars: BigInt(p.requiredWarmupBars),
  };
}

async function reserve(
  tx: Transaction,
  input: { userId: string; operationKeyDigest: string; requestDigest: string },
  snapshotId: string,
  sourceId: string | null,
  mode: string,
): Promise<SearchWriteResult> {
  const [row] = await tx
    .insert(searchSessions)
    .values({
      userId: input.userId,
      snapshotId,
      retryOfSessionId: sourceId,
      inputMode: mode,
      status: 'running',
      activity: mode === 'retained_snapshot' ? null : 'loading_input',
      activeSince: sql`statement_timestamp()`,
    })
    .returning({ id: searchSessions.id });

  if (!row) throw new Error('Search reservation returned no session.');
  await tx.insert(searchOperations).values({
    userId: input.userId,
    operationKeyDigest: input.operationKeyDigest,
    requestDigest: input.requestDigest,
    operationKind: sourceId === null ? 'start' : 'retry',
    resourceId: row.id,
    sessionId: row.id,
    state: 'live',
  });
  await dispatch(tx, row.id, 1n);

  return success(row.id);
}

function constraint(error: unknown): string | null {
  let current = error;

  for (let i = 0; i < 5; i++) {
    if (typeof current !== 'object' || current === null) return null;

    if (
      'code' in current &&
      current.code === '23505' &&
      'constraint' in current &&
      typeof current.constraint === 'string'
    )
      return current.constraint;
    current = 'cause' in current ? current.cause : null;
  }

  return null;
}

export function createSearchWriteRepository(db: Database): SearchWriteRepository {
  async function reservation(
    input: { userId: string; operationKeyDigest: string; requestDigest: string },
    run: (tx: Transaction) => Promise<SearchWriteResult>,
  ): Promise<SearchWriteResult> {
    const execute = () =>
      db.transaction(async (tx) => {
        if (!(await lockUser(tx, input.userId))) return unavailable();
        const replay = await operation(tx, input);

        if (replay) return replay;
        await expire(tx, input.userId);
        const committedReplay = await operation(tx, input);

        if (committedReplay) return committedReplay;

        return run(tx);
      });

    try {
      return await execute();
    } catch (error) {
      const name = constraint(error);

      if (name === 'search_operations_user_id_operation_key_digest_pk') return execute();

      if (name === 'search_sessions_active_user_uidx')
        return db.transaction(async (tx) => {
          if (!(await lockUser(tx, input.userId))) return unavailable();
          const replay = await operation(tx, input);

          return replay ?? (await active(tx, input.userId)) ?? unavailable();
        });
      throw error;
    }
  }

  return {
    findOperation(userId, operationKeyDigest, requestDigest) {
      return db.transaction(async (tx) => {
        if (!(await lockUser(tx, userId))) return unavailable();
        const result = await operation(tx, { userId, operationKeyDigest, requestDigest });

        if (!result || !result.ok) return result;
        const [target] = await tx
          .select({ id: searchSessions.id })
          .from(searchSessions)
          .where(
            and(
              eq(searchSessions.id, result.sessionId),
              eq(searchSessions.userId, userId),
              sql`(${searchSessions.expiresAt} IS NULL OR ${searchSessions.expiresAt} > statement_timestamp())`,
            ),
          );

        return target ? result : unavailable();
      });
    },
    reserveStart(input) {
      return reservation(input, async (tx) => {
        const conflict = await active(tx, input.userId);

        if (conflict) return conflict;
        const [snapshot] = await tx
          .insert(searchSnapshots)
          .values(snapshotValues(input.userId, input.preflight))
          .returning({ id: searchSnapshots.id });

        if (!snapshot) throw new Error('Search reservation returned no snapshot.');

        return reserve(tx, input, snapshot.id, null, 'initial');
      });
    },
    reserveRetry(input) {
      return reservation(input, async (tx) => {
        const [source] = await tx
          .select()
          .from(searchSessions)
          .where(
            and(
              eq(searchSessions.id, input.sourceSessionId),
              eq(searchSessions.userId, input.userId),
              sql`(${searchSessions.expiresAt} IS NULL OR ${searchSessions.expiresAt} > statement_timestamp())`,
            ),
          )
          .for('update');

        if (!source) return unavailable();

        if (source.status !== 'failed' || source.commandRevision !== input.expectedCommandRevision)
          return stale(source.id);
        const [snapshot] = await tx
          .select()
          .from(searchSnapshots)
          .where(
            and(
              eq(searchSnapshots.id, source.snapshotId),
              eq(searchSnapshots.userId, input.userId),
            ),
          )
          .for('update');

        if (!snapshot) return unavailable();
        const valid =
          snapshot.inputState === 'ready'
            ? 'retained_snapshot'
            : snapshot.inputState === 'failed'
              ? 'reload_input'
              : null;

        if (input.inputMode !== valid)
          return {
            ok: false,
            failure: {
              code: 'RETRY_INPUT_MODE_MISMATCH',
              currentSessionId: source.id,
              retryInputMode: valid,
            },
          };
        const manifest = snapshot.buildManifestJson;

        if (
          typeof manifest !== 'object' ||
          manifest === null ||
          !('nodeMajor' in manifest) ||
          manifest.nodeMajor !== input.currentNodeMajor
        )
          return { ok: false, failure: { code: 'REPLAY_UNAVAILABLE' } };
        const [artifact] = await tx
          .select({ digest: searchEngineArtifacts.digest })
          .from(searchEngineArtifacts)
          .where(eq(searchEngineArtifacts.digest, snapshot.buildDigest));

        if (!artifact) return { ok: false, failure: { code: 'REPLAY_UNAVAILABLE' } };
        const conflict = await active(tx, input.userId);

        if (conflict) return conflict;
        let snapshotId = snapshot.id;

        if (input.inputMode === 'reload_input') {
          const [next] = await tx
            .insert(searchSnapshots)
            .values({
              userId: input.userId,
              inputState: 'loading',
              inputStartedAt: sql`statement_timestamp()`,
              configurationJson: snapshot.configurationJson,
              evaluationJson: snapshot.evaluationJson,
              generatorId: snapshot.generatorId,
              generatorVersion: snapshot.generatorVersion,
              engineVersion: snapshot.engineVersion,
              scoreVersion: snapshot.scoreVersion,
              strategyVersionsJson: snapshot.strategyVersionsJson,
              buildDigest: snapshot.buildDigest,
              buildManifestJson: snapshot.buildManifestJson,
              domainSize: snapshot.domainSize,
              excludedCount: snapshot.excludedCount,
              requiredWarmupBars: snapshot.requiredWarmupBars,
            })
            .returning({ id: searchSnapshots.id });

          if (!next) throw new Error('Search retry returned no snapshot.');
          snapshotId = next.id;
        }

        return reserve(tx, input, snapshotId, source.id, input.inputMode);
      });
    },
    control(input) {
      return db.transaction(async (tx) => {
        if (!(await lockUser(tx, input.userId))) return unavailable();
        await expire(tx, input.userId);
        const [s] = await tx
          .select()
          .from(searchSessions)
          .where(
            and(
              eq(searchSessions.id, input.sessionId),
              eq(searchSessions.userId, input.userId),
              sql`(${searchSessions.expiresAt} IS NULL OR ${searchSessions.expiresAt} > statement_timestamp())`,
            ),
          )
          .for('update');

        if (!s) return unavailable();

        if (input.action === 'stop' && !isActive(s)) return success(s.id, false);

        if (s.commandRevision !== input.expectedCommandRevision) return stale(s.id);

        if (input.action === 'stop' && isActive(s)) {
          await tx.execute(
            sql`SELECT search_finish_session(${s.id}::uuid,'stopped','[]'::jsonb,NULL)`,
          );

          return success(s.id);
        }

        if (
          (input.action === 'pause' && s.status !== 'running') ||
          (input.action === 'resume' && s.status !== 'paused')
        )
          return stale(s.id);
        await tx
          .update(searchSessions)
          .set({
            status: input.action === 'pause' ? 'pausing' : 'running',
            commandRevision: s.commandRevision + 1n,
            eventRevision: s.eventRevision + 1n,
            ...(input.action === 'resume'
              ? { activeSince: sql`statement_timestamp()`, pausedAt: null, pausedExpiresAt: null }
              : {}),
          })
          .where(eq(searchSessions.id, s.id));
        await dispatch(tx, s.id, s.commandRevision + 1n);

        return success(s.id);
      });
    },
    async expirePausedSessions(userId) {
      const due = await db
        .select({ id: searchSessions.id })
        .from(searchSessions)
        .where(
          and(
            eq(searchSessions.userId, userId),
            sql`${searchSessions.status} = 'paused' AND ${searchSessions.pausedExpiresAt} <= statement_timestamp()`,
          ),
        )
        .limit(1);

      if (due.length === 0) return 0;

      return db.transaction(async (tx) => ((await lockUser(tx, userId)) ? expire(tx, userId) : 0));
    },
  };
}
