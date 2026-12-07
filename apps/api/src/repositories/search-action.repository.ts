import { and, eq, sql, asc, desc, gt, isNull } from 'drizzle-orm';
import {
  searchCandidateDetailSchema,
  searchNotificationSchema,
  searchAttemptSchema,
  searchAuditResponseSchema,
  executableStrategyDefinitionSchema,
  type ExecutableStrategyDefinition,
  type SearchCandidateDetail,
  type SearchEvaluationContext,
  type SearchVersions,
  type SearchNotification,
  type SearchAuditResponse,
  type SearchAttemptPage,
} from '@crypto-force/shared';
import type { Database } from '../database/client';
import {
  searchSessions,
  searchSnapshots,
  searchCandidates,
  searchAttempts,
  searchCandleChunks,
} from '../database/schema/search';
import { searchNotifications } from '../database/schema/search-coordination';
import { user, session as authSessions } from '../database/schema/auth';
import { strategies as strategyTable, strategyVersions } from '../database/schema/strategy';
import {
  readSearchSession,
  SEARCH_FAILURE_MESSAGES,
  SEARCH_FEW_TRADES,
} from './search-read.repository';
import type {
  StrategyRepository,
  StrategyTransaction,
  StrategyRecord,
  CreateStrategyRowInput,
} from './strategy.repository';
import { searchFailure } from '../errors/search-error';

interface CursorScope {
  route: 'history' | 'leaderboard' | 'notifications' | 'audit' | 'attempts';
  userId: string;
  filter: Record<string, string | boolean | null>;
  revision: string | null;
}

type Tx = StrategyTransaction;

type Candidate = typeof searchCandidates.$inferSelect;

export interface SearchRetestSource {
  candidate: SearchCandidateDetail;
  name: string;
  evaluation: SearchEvaluationContext;
  versions: SearchVersions;
  candleDigest: string;
  libraryCandidates: StrategyRecord[];
}
export interface SearchActionRepository {
  retest(userId: string, sessionId: string, candidateId: string): Promise<SearchRetestSource>;
  save(
    userId: string,
    sessionId: string,
    candidateId: string,
    name: string,
  ): Promise<StrategyRecord>;
  notifications(
    userId: string,
    input: {
      limit: number;
      unreadOnly: boolean;
      after: [string, string] | null;
      watermark: string | null;
    },
  ): Promise<{ items: SearchNotification[]; hasMore: boolean; asOf: string }>;
  markRead(userId: string, eventId: string): Promise<SearchNotification>;
  terminalNotification(
    userId: string,
    sessionId: string,
    eventId: string,
  ): Promise<SearchNotification | null>;
  audit(
    userId: string,
    sessionId: string,
    input: { limit: number; afterSequence: number; atEventRevision: string },
  ): Promise<SearchAuditResponse>;
  attempts(
    userId: string,
    sessionId: string,
    candidateId: string,
    input: { limit: number; afterAttempt: number; atEventRevision: string },
  ): Promise<SearchAttemptPage>;
}

const visible = (userId: string) =>
  and(
    eq(searchSessions.userId, userId),
    sql`(${searchSessions.expiresAt} IS NULL OR ${searchSessions.expiresAt} > statement_timestamp())`,
  );
const iso = (date: Date | null) => date?.toISOString() ?? null;

async function current(tx: Tx, userId: string, sessionId: string) {
  const [row] = await tx
    .select()
    .from(searchSessions)
    .where(and(visible(userId), eq(searchSessions.id, sessionId)));

  if (!row) throw searchFailure('SEARCH_UNAVAILABLE');

  return row;
}

function extractRatioMetric(
  metricsJson: unknown,
  key: 'profitFactor' | 'sharpeRatio',
): number | null {
  if (typeof metricsJson !== 'object' || metricsJson === null || !(key in metricsJson)) {
    return null;
  }
  const value = (metricsJson as Record<string, unknown>)[key];

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function metrics(c: Candidate) {
  if (c.state !== 'accepted_success') return null;

  return searchCandidateDetailSchema.shape.metrics.parse({
    id: c.id,
    sessionId: c.sessionId,
    sequence: Number(c.sequence),
    name: c.nameSnapshot,
    score: Number(c.score),
    netReturnPercent: Number(c.netReturnPercent),
    maxDrawdownPercent: Number(c.maxDrawdownPercent),
    winRatePercent: Number(c.winRatePercent),
    profitFactor: extractRatioMetric(c.metricsJson, 'profitFactor'),
    sharpeRatio: extractRatioMetric(c.metricsJson, 'sharpeRatio'),
    totalTrades: Number(c.totalTrades),
    fewTrades: Number(c.totalTrades) < SEARCH_FEW_TRADES,
  });
}

function failure(code: string | null) {
  return code === null
    ? null
    : { code, message: SEARCH_FAILURE_MESSAGES[code] ?? 'This candidate could not complete.' };
}

function notification(n: typeof searchNotifications.$inferSelect) {
  return searchNotificationSchema.parse({
    eventId: n.eventId,
    sessionId: n.sessionId,
    terminalStatus: n.terminalStatus,
    eventRevision: String(n.eventRevision),
    createdAt: n.createdAt.toISOString(),
    readAt: iso(n.readAt),
    href: `/discovery?session=${n.sessionId}`,
  });
}

async function candidate(tx: Tx, userId: string, sessionId: string, candidateId: string) {
  const s = await current(tx, userId, sessionId);
  const [c] = await tx
    .select()
    .from(searchCandidates)
    .where(
      and(
        eq(searchCandidates.userId, userId),
        eq(searchCandidates.sessionId, sessionId),
        eq(searchCandidates.id, candidateId),
      ),
    );

  if (!c) throw searchFailure('SEARCH_UNAVAILABLE');

  return { s, c };
}

export function createSearchActionRepository({
  db,
  strategies,
  makeLibraryInput,
  encodeCursor,
}: {
  db: Database;
  strategies: StrategyRepository;
  makeLibraryInput: (
    definition: ExecutableStrategyDefinition,
    name: string,
  ) => CreateStrategyRowInput;
  encodeCursor: (scope: CursorScope, key: Array<string | number>) => string;
}): SearchActionRepository {
  const transaction = <T>(run: (tx: Tx) => Promise<T>) =>
    db.transaction(run, { isolationLevel: 'repeatable read', accessMode: 'read only' });

  async function revision(tx: Tx, userId: string, sessionId: string, expected: string) {
    const s = await current(tx, userId, sessionId);
    const session = await readSearchSession(tx, userId, sessionId);

    if (!session) throw searchFailure('SEARCH_UNAVAILABLE');

    if (String(s.eventRevision) !== expected)
      throw searchFailure('SNAPSHOT_CHANGED', { currentSession: session });

    return session;
  }

  async function attempts(
    tx: Tx,
    userId: string,
    sessionId: string,
    candidateId: string,
    input: { limit: number; afterAttempt: number; atEventRevision: string },
  ): Promise<SearchAttemptPage> {
    await candidate(tx, userId, sessionId, candidateId);
    await revision(tx, userId, sessionId, input.atEventRevision);
    const rows = await tx
      .select()
      .from(searchAttempts)
      .where(
        and(
          eq(searchAttempts.candidateId, candidateId),
          gt(searchAttempts.attemptNo, input.afterAttempt),
        ),
      )
      .orderBy(asc(searchAttempts.attemptNo))
      .limit(input.limit + 1);
    const items = rows.slice(0, input.limit).map((a) =>
      searchAttemptSchema.parse({
        attemptNo: a.attemptNo,
        state: a.state,
        retryKind: a.retryKind,
        retryAt: iso(a.retryAt),
        startedAt: iso(a.startedAt),
        completedAt: iso(a.completedAt),
        outcome: a.outcome,
        failure: failure(a.failureCode),
      }),
    );
    const scope: CursorScope = {
      route: 'attempts',
      userId,
      filter: { sessionId, candidateId, limit: String(input.limit) },
      revision: input.atEventRevision,
    };

    return {
      items,
      sessionId,
      eventRevision: input.atEventRevision,
      asOf: await clock(tx),
      nextCursor:
        rows.length > input.limit ? encodeCursor(scope, [items.at(-1)?.attemptNo ?? 0]) : null,
    };
  }

  async function terminalNotification(userId: string, sessionId: string, eventId: string) {
    return transaction(async (tx) => {
      const [row] = await tx
        .select({ n: searchNotifications })
        .from(searchNotifications)
        .innerJoin(searchSessions, eq(searchSessions.id, searchNotifications.sessionId))
        .where(
          and(
            visible(userId),
            eq(searchNotifications.userId, userId),
            eq(searchNotifications.sessionId, sessionId),
            eq(searchNotifications.eventId, eventId),
          ),
        );

      return row ? notification(row.n) : null;
    });
  }

  return {
    terminalNotification,
    retest(userId, sessionId, candidateId) {
      return transaction(async (tx) => {
        const { s, c } = await candidate(tx, userId, sessionId, candidateId);

        if (c.state !== 'accepted_success') throw searchFailure('CANDIDATE_NOT_READY');
        const session = await revision(tx, userId, sessionId, String(s.eventRevision));
        const rows = await tx
          .select({ s: strategyTable, v: strategyVersions })
          .from(strategyTable)
          .innerJoin(
            strategyVersions,
            and(
              eq(strategyVersions.strategyId, strategyTable.id),
              eq(strategyVersions.version, strategyTable.currentVersion),
            ),
          )
          .where(and(eq(strategyTable.userId, userId), isNull(strategyTable.deletedAt)))
          .orderBy(asc(strategyTable.id));
        const libraryCandidates: StrategyRecord[] = rows.map(({ s: st, v }) => ({
          ...st,
          inputMode: v.inputMode,
          prompt: v.prompt,
          url: v.url,
          rules: v.rulesJson,
          executableDefinition: v.executableDefinitionJson,
          blocks: v.blocksJson,
          voteMethod: v.voteMethod,
          weights: v.weightsJson,
        }));
        const detail = searchCandidateDetailSchema.parse({
          id: c.id,
          sessionId,
          sequence: Number(c.sequence),
          identity: c.identity,
          definition: c.definitionJson,
          state: c.state,
          metrics: metrics(c),
          failure: failure(c.failureCode),
          acceptedAt: iso(c.acceptedAt),
          inTopK: false,
          eventRevision: String(s.eventRevision),
          expiresAt: iso(s.expiresAt),
        });

        return {
          candidate: detail,
          name: c.nameSnapshot,
          evaluation: session.evaluation,
          versions: session.input.versions,
          candleDigest: session.input.candle?.digest ?? '',
          libraryCandidates,
        };
      });
    },
    save(userId, sessionId, candidateId, name) {
      return db.transaction(async (tx) => {
        const locked = await tx
          .select({ id: user.id })
          .from(user)
          .where(eq(user.id, userId))
          .for('key share');

        if (!locked.length) throw searchFailure('SEARCH_UNAVAILABLE');
        await tx
          .select({ id: searchSessions.id })
          .from(searchSessions)
          .where(and(visible(userId), eq(searchSessions.id, sessionId)))
          .for('update');
        await tx
          .select({ id: searchCandidates.id })
          .from(searchCandidates)
          .where(
            and(
              eq(searchCandidates.userId, userId),
              eq(searchCandidates.sessionId, sessionId),
              eq(searchCandidates.id, candidateId),
            ),
          )
          .for('update');
        const { c } = await candidate(tx, userId, sessionId, candidateId);

        if (c.state !== 'accepted_success') throw searchFailure('CANDIDATE_NOT_READY');
        const result = await strategies.createWithLimitLock(
          userId,
          makeLibraryInput(executableStrategyDefinitionSchema.parse(c.definitionJson), name),
          tx,
        );

        await current(tx, userId, sessionId);

        return result;
      });
    },
    notifications(userId, input) {
      return transaction(async (tx) => {
        const asOf = input.watermark ?? (await clock(tx));
        const rows = await tx
          .select({
            n: searchNotifications,
            createdAt: sql<string>`to_char(${searchNotifications.createdAt} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          })
          .from(searchNotifications)
          .innerJoin(searchSessions, eq(searchSessions.id, searchNotifications.sessionId))
          .where(
            and(
              visible(userId),
              eq(searchNotifications.userId, userId),
              sql`${searchNotifications.createdAt} <= ${asOf}::timestamptz`,
              input.unreadOnly ? isNull(searchNotifications.readAt) : undefined,
              input.after
                ? sql`(${searchNotifications.createdAt},${searchNotifications.eventId}) < (${input.after[0]}::timestamptz,${input.after[1]}::uuid)`
                : undefined,
            ),
          )
          .orderBy(desc(searchNotifications.createdAt), desc(searchNotifications.eventId))
          .limit(input.limit + 1);

        return {
          items: rows
            .slice(0, input.limit)
            .map((r) => ({ ...notification(r.n), createdAt: r.createdAt })),
          hasMore: rows.length > input.limit,
          asOf,
        };
      });
    },
    markRead(userId, eventId) {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({ n: searchNotifications })
          .from(searchNotifications)
          .innerJoin(searchSessions, eq(searchSessions.id, searchNotifications.sessionId))
          .where(
            and(
              visible(userId),
              eq(searchNotifications.userId, userId),
              eq(searchNotifications.eventId, eventId),
            ),
          );

        if (!row) throw searchFailure('SEARCH_UNAVAILABLE');
        const [updated] = await tx
          .update(searchNotifications)
          .set({ readAt: sql`COALESCE(${searchNotifications.readAt},statement_timestamp())` })
          .where(
            and(eq(searchNotifications.userId, userId), eq(searchNotifications.eventId, eventId)),
          )
          .returning();

        if (!updated) throw searchFailure('SEARCH_UNAVAILABLE');

        return notification(updated);
      });
    },
    audit(userId, sessionId, input) {
      return transaction(async (tx) => {
        const session = await revision(tx, userId, sessionId, input.atEventRevision);
        const [snapshot] = await tx
          .select()
          .from(searchSnapshots)
          .where(
            and(
              eq(searchSnapshots.id, session.input.snapshotId),
              eq(searchSnapshots.userId, userId),
            ),
          );

        if (!snapshot) throw searchFailure('SEARCH_UNAVAILABLE');
        const rows = await tx
          .select()
          .from(searchCandidates)
          .where(
            and(
              eq(searchCandidates.userId, userId),
              eq(searchCandidates.sessionId, sessionId),
              gt(searchCandidates.sequence, BigInt(input.afterSequence)),
            ),
          )
          .orderBy(asc(searchCandidates.sequence))
          .limit(input.limit + 1);
        const items = await Promise.all(
          rows.slice(0, input.limit).map(async (c) => ({
            id: c.id,
            sequence: Number(c.sequence),
            identity: c.identity,
            definition: c.definitionJson,
            state: c.state,
            metrics: metrics(c),
            failure: failure(c.failureCode),
            attempts: await attempts(tx, userId, sessionId, c.id, { ...input, afterAttempt: 0 }),
          })),
        );
        const scope: CursorScope = {
          route: 'audit',
          userId,
          filter: { sessionId, limit: String(input.limit) },
          revision: input.atEventRevision,
        };
        const manifest: unknown = snapshot.buildManifestJson;
        const nodeMajor =
          typeof manifest === 'object' && manifest !== null && 'nodeMajor' in manifest
            ? manifest.nodeMajor
            : null;

        return searchAuditResponseSchema.parse({
          manifest: {
            configuration: session.configuration,
            evaluation: session.evaluation,
            seed: session.configuration.seed,
            versions: session.input.versions,
            candle: session.input.candle,
            domainSize: session.input.domainSize,
            excludedCount: session.input.excludedCount,
            requiredWarmupBars: session.input.requiredWarmupBars,
            inputState: session.input.state,
            inputMode: session.input.mode,
            session,
            replay: {
              nodeMajor,
              requiresSameNodeMajor: true,
              requiresRetainedCandles: true,
              requiresEngineArtifact: true,
            },
          },
          candidates: {
            items,
            sessionId,
            eventRevision: input.atEventRevision,
            asOf: await clock(tx),
            nextCursor:
              rows.length > input.limit ? encodeCursor(scope, [items.at(-1)?.sequence ?? 0]) : null,
          },
        });
      });
    },
    attempts(userId, sessionId, candidateId, input) {
      return transaction((tx) => attempts(tx, userId, sessionId, candidateId, input));
    },
  };
}

async function clock(tx: Tx): Promise<string> {
  const result = await tx.execute<{ now: string }>(
    sql`SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now`,
  );
  const row = result.rows[0];

  if (!row) throw new Error('Missing database time.');

  return row.now;
}

export interface SearchCandleRepository {
  open(
    userId: string,
    sessionId: string,
    authSessionId: string,
  ): Promise<{
    snapshotId: string;
    digest: string;
    format: string;
    chunkCount: number;
    expiresAt: Date | null;
  }>;
  chunk(snapshotId: string, index: number): Promise<Uint8Array | null>;
  canRead(userId: string, sessionId: string, authSessionId: string): Promise<boolean>;
}

export function createSearchCandleRepository(db: Database): SearchCandleRepository {
  async function canRead(userId: string, sessionId: string, authSessionId: string) {
    const rows = await db
      .select({ id: searchSessions.id })
      .from(searchSessions)
      .innerJoin(authSessions, eq(authSessions.userId, searchSessions.userId))
      .where(
        and(
          visible(userId),
          eq(searchSessions.id, sessionId),
          eq(authSessions.id, authSessionId),
          sql`${authSessions.expiresAt} > statement_timestamp()`,
        ),
      );

    return rows.length > 0;
  }

  return {
    canRead,
    async open(userId, sessionId, authSessionId) {
      if (!(await canRead(userId, sessionId, authSessionId)))
        throw searchFailure('SEARCH_UNAVAILABLE');
      const [r] = await db
        .select({ s: searchSessions, p: searchSnapshots })
        .from(searchSessions)
        .innerJoin(searchSnapshots, eq(searchSnapshots.id, searchSessions.snapshotId))
        .where(and(visible(userId), eq(searchSessions.id, sessionId)));

      if (!r) throw searchFailure('SEARCH_UNAVAILABLE');

      if (r.p.inputState !== 'ready' || !r.p.candleDigest || !r.p.candleFormat)
        throw searchFailure('INPUT_NOT_READY');
      const chunks = await db
        .select({ count: sql<number>`count(*)::integer` })
        .from(searchCandleChunks)
        .where(eq(searchCandleChunks.snapshotId, r.p.id));

      return {
        snapshotId: r.p.id,
        digest: r.p.candleDigest,
        format: r.p.candleFormat,
        chunkCount: chunks[0]?.count ?? 0,
        expiresAt: r.s.expiresAt,
      };
    },
    async chunk(snapshotId, index) {
      const [r] = await db
        .select({ payload: searchCandleChunks.payload })
        .from(searchCandleChunks)
        .where(
          and(
            eq(searchCandleChunks.snapshotId, snapshotId),
            eq(searchCandleChunks.chunkIndex, index),
          ),
        );

      return r?.payload ?? null;
    },
  };
}
