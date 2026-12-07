import {
  searchSessionSchema,
  searchCandidateSummarySchema,
  searchCandidateDetailSchema,
  searchConfigurationSchema,
  type SearchSession,
  type SearchLeaderboardSort,
  type SearchCandidateSummary,
  type SearchCandidateDetail,
  type SearchRunningCandidate,
} from '@crypto-force/shared';
import { searchActiveMs } from '@crypto-force/engine';
import { and, eq, sql, desc, type SQL } from 'drizzle-orm';
import { searchSessions, searchSnapshots, searchCandidates } from '../database/schema/search';
import type { Database } from '../database/client';

export const SEARCH_FEW_TRADES = 50;
export const SEARCH_FAILURE_MESSAGES: Record<string, string> = {
  INPUT_LOAD_FAILED: 'The market data for this Search could not load.',
  ARTIFACT_UNAVAILABLE: 'The engine version of this Search is not available.',
  REPLAY_MISMATCH: 'The Search could not continue with the same candidate order.',
  CANDIDATE_FAILURE_STREAK: 'Ten candidates failed in a row.',
  INFRASTRUCTURE_RETRY_EXHAUSTED: 'The Search could not recover after a system failure.',
  PAUSED_EXPIRED: 'The paused Search reached its 7-day limit.',
};
export type SearchPageRead<T> =
  | { kind: 'unavailable' }
  | { kind: 'changed'; session: SearchSession }
  | { kind: 'page'; items: T[]; eventRevision: string; asOf: string; hasMore: boolean };
export interface SearchReadRepository {
  active(userId: string): Promise<{ session: SearchSession | null; asOf: string }>;
  sessionById(userId: string, sessionId: string): Promise<SearchSession | null>;
  history(input: {
    userId: string;
    limit: number;
    after: { createdAt: string; id: string } | null;
    watermark: string | null;
  }): Promise<{ items: SearchSession[]; asOf: string; hasMore: boolean }>;
  detail(input: {
    userId: string;
    sessionId: string;
    sort: SearchLeaderboardSort;
    limit: number;
    candidateId: string | null;
  }): Promise<{
    session: SearchSession;
    leaderboard: { items: SearchCandidateSummary[]; topK: number; hasMore: boolean };
    candidate: SearchCandidateDetail | null;
    eventRevision: string;
    asOf: string;
  } | null>;
  leaderboard(input: {
    userId: string;
    sessionId: string;
    sort: SearchLeaderboardSort;
    limit: number;
    offset: number;
    atEventRevision: string;
  }): Promise<SearchPageRead<SearchCandidateSummary> & { topK?: number }>;
  candidate(input: {
    userId: string;
    sessionId: string;
    candidateId: string;
    atEventRevision: string;
  }): Promise<
    | { kind: 'unavailable' }
    | { kind: 'changed'; session: SearchSession }
    | { kind: 'candidate'; candidate: SearchCandidateDetail; eventRevision: string; asOf: string }
  >;
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

type Candidate = typeof searchCandidates.$inferSelect;

const visible = (userId: string) =>
  and(
    eq(searchSessions.userId, userId),
    sql`(${searchSessions.expiresAt} IS NULL OR ${searchSessions.expiresAt} > statement_timestamp()) AND (${searchSessions.status} <> 'paused' OR ${searchSessions.pausedExpiresAt} > statement_timestamp())`,
  );
const iso = (value: Date | null) => (value === null ? null : value.toISOString());
const sorts: Record<SearchLeaderboardSort, SQL> = {
  score: sql`score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC`,
  netReturnPercent: sql`net_return_percent DESC, score DESC, max_drawdown_percent DESC, sequence ASC`,
  winRatePercent: sql`win_rate_percent DESC, score DESC, max_drawdown_percent DESC, net_return_percent DESC, sequence ASC`,
  maxDrawdownPercent: sql`max_drawdown_percent DESC, score DESC, net_return_percent DESC, sequence ASC`,
};

async function clock(tx: Transaction): Promise<string> {
  const result = await tx.execute<{ as_of: string }>(
    sql`SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS as_of`,
  );
  const row = result.rows[0];

  if (!row) throw new Error('Search clock returned no row.');

  return row.as_of;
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

async function readAttemptMetrics(
  tx: Transaction,
  sessionId: string,
  hasFinished: boolean,
  isActive: boolean,
): Promise<{ avgJobDurationMs: number | null; runningCandidates: SearchRunningCandidate[] }> {
  let avgJobDurationMs: number | null = null;

  if (hasFinished) {
    const avgResult = await tx.execute<{ avg_ms: string | null }>(sql`
      SELECT AVG(EXTRACT(EPOCH FROM (a.completed_at - a.started_at)) * 1000) AS avg_ms
      FROM search_attempts a
      JOIN search_candidates c ON c.id = a.candidate_id
      WHERE c.session_id = ${sessionId}::uuid
        AND a.state = 'completed'
        AND a.started_at IS NOT NULL
        AND a.completed_at IS NOT NULL`);
    const raw = avgResult.rows[0]?.avg_ms;

    if (raw !== null && raw !== undefined) {
      const parsed = Number(raw);

      if (Number.isFinite(parsed)) avgJobDurationMs = Math.max(0, Math.round(parsed));
    }
  }

  let runningCandidates: SearchRunningCandidate[] = [];

  if (isActive) {
    const runningResult = await tx.execute<{
      id: string;
      sequence: string;
      name_snapshot: string;
    }>(sql`
      SELECT c.id, c.sequence, c.name_snapshot
      FROM search_attempts a
      JOIN search_candidates c ON c.id = a.candidate_id
      WHERE c.session_id = ${sessionId}::uuid
        AND a.state = 'running'
      ORDER BY c.sequence ASC
      LIMIT 10`);

    runningCandidates = runningResult.rows.map((row) => ({
      id: row.id,
      sequence: Number(row.sequence),
      name: row.name_snapshot,
    }));
  }

  return { avgJobDurationMs, runningCandidates };
}

async function retained(
  tx: Transaction,
  userId: string,
  sessionId: string,
  topK: number,
  sort: SearchLeaderboardSort,
  limit: number,
  offset = 0,
): Promise<SearchCandidateSummary[]> {
  const result = await tx.execute<{
    id: string;
    session_id: string;
    sequence: string;
    name_snapshot: string;
    score: string;
    net_return_percent: string;
    max_drawdown_percent: string;
    win_rate_percent: string;
    total_trades: string;
    metrics_json: unknown;
  }>(sql`
WITH retained AS MATERIALIZED (
 SELECT c.* FROM search_sessions s JOIN search_candidates c ON c.session_id=s.id AND c.user_id=s.user_id
 WHERE s.id=${sessionId}::uuid AND s.user_id=${userId}
 AND (s.expires_at IS NULL OR s.expires_at>statement_timestamp()) AND (s.status<>'paused' OR s.paused_expires_at>statement_timestamp())
 AND c.state='accepted_success' AND c.total_trades > 0
 ORDER BY c.score DESC,c.max_drawdown_percent DESC,c.net_return_percent DESC,c.sequence ASC LIMIT ${topK}
) SELECT * FROM retained ORDER BY ${sorts[sort]} OFFSET ${offset} LIMIT ${limit}`);

  return result.rows.map((c) =>
    searchCandidateSummarySchema.parse({
      id: c.id,
      sessionId: c.session_id,
      sequence: Number(c.sequence),
      name: c.name_snapshot,
      score: Number(c.score),
      netReturnPercent: Number(c.net_return_percent),
      maxDrawdownPercent: Number(c.max_drawdown_percent),
      winRatePercent: Number(c.win_rate_percent),
      profitFactor: extractRatioMetric(c.metrics_json, 'profitFactor'),
      sharpeRatio: extractRatioMetric(c.metrics_json, 'sharpeRatio'),
      totalTrades: Number(c.total_trades),
      fewTrades: Number(c.total_trades) < SEARCH_FEW_TRADES,
    }),
  );
}

async function sessions(
  tx: Transaction,
  userId: string,
  condition?: SQL,
  limit?: number,
): Promise<SearchSession[]> {
  const asOf = await clock(tx);
  const rows = await tx
    .select({
      s: searchSessions,
      x: searchSnapshots,
      createdAt: sql<string>`to_char(${searchSessions.createdAt} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(searchSessions)
    .innerJoin(
      searchSnapshots,
      and(
        eq(searchSnapshots.id, searchSessions.snapshotId),
        eq(searchSnapshots.userId, searchSessions.userId),
      ),
    )
    .where(and(visible(userId), condition))
    .orderBy(desc(searchSessions.createdAt), desc(searchSessions.id))
    .limit(limit ?? 2147483647);
  const result: SearchSession[] = [];

  for (const { s, x, createdAt } of rows) {
    const configuration = searchConfigurationSchema.parse(x.configurationJson);
    const best = (await retained(tx, userId, s.id, configuration.topK, 'score', 1))[0] ?? null;
    const { avgJobDurationMs, runningCandidates } = await readAttemptMetrics(
      tx,
      s.id,
      s.evaluatedCount + s.failedCount > 0n,
      s.status === 'running' || s.status === 'pausing',
    );
    const segment = searchActiveMs({
      activeMs: 0,
      activeSince: s.activeSince,
      now: new Date(asOf),
    });

    result.push(
      searchSessionSchema.parse({
        id: s.id,
        retryOfSessionId: s.retryOfSessionId,
        status: s.status,
        activity: s.activity,
        commandRevision: String(s.commandRevision),
        eventRevision: String(s.eventRevision),
        configuration,
        evaluation: x.evaluationJson,
        input: {
          state: x.inputState,
          mode: s.inputMode,
          snapshotId: x.id,
          domainSize: x.domainSize,
          excludedCount: x.excludedCount,
          requiredWarmupBars: Number(x.requiredWarmupBars),
          versions: {
            generatorId: x.generatorId,
            generatorVersion: x.generatorVersion,
            strategyVersions: x.strategyVersionsJson,
            engineVersion: x.engineVersion,
            scoreVersion: x.scoreVersion,
            buildDigest: x.buildDigest,
          },
          candle:
            x.inputState === 'ready'
              ? {
                  digest: x.candleDigest,
                  format: x.candleFormat,
                  count: Number(x.candleCount),
                  warmupCount: Number(x.warmupCount),
                  firstOpenTimeMs: Number(x.firstOpenTimeMs),
                  lastOpenTimeMs: Number(x.lastOpenTimeMs),
                }
              : null,
        },
        progress: {
          emitted: String(s.emittedCount),
          acceptedSequence: String(s.acceptedSequence),
          evaluated: String(s.evaluatedCount),
          failed: String(s.failedCount),
          reserved: String(s.reservedCount),
          rounds: String(s.roundNumber),
          roundAdmitted: String(s.roundAdmitted),
          roundApplied: String(s.roundApplied),
          stagnantRounds: String(s.stagnantRounds),
          activeMs: String(s.activeMs + BigInt(segment)),
          avgJobDurationMs,
          runningCandidates,
          asOf,
        },
        best,
        stopReasons: s.stopReasonsJson,
        failure:
          s.failureCode === null
            ? null
            : { code: s.failureCode, message: SEARCH_FAILURE_MESSAGES[s.failureCode] },
        retryInputMode:
          s.status === 'failed'
            ? x.inputState === 'ready'
              ? 'retained_snapshot'
              : x.inputState === 'failed'
                ? 'reload_input'
                : null
            : null,
        createdAt,
        endedAt: iso(s.endedAt),
        expiresAt: iso(s.expiresAt),
        pausedExpiresAt: iso(s.pausedExpiresAt),
      }),
    );
  }

  return result;
}

async function find(tx: Transaction, userId: string, sessionId: string) {
  return (await sessions(tx, userId, eq(searchSessions.id, sessionId), 1))[0] ?? null;
}

function summary(c: Candidate): SearchCandidateSummary | null {
  if (c.state !== 'accepted_success' || c.totalTrades === null) return null;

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
    fewTrades: c.totalTrades < BigInt(SEARCH_FEW_TRADES),
  });
}

async function candidateDetail(
  tx: Transaction,
  userId: string,
  s: SearchSession,
  candidateId: string,
): Promise<SearchCandidateDetail | null> {
  const [row] = await tx
    .select({ c: searchCandidates })
    .from(searchCandidates)
    .innerJoin(
      searchSessions,
      and(
        eq(searchSessions.id, searchCandidates.sessionId),
        eq(searchSessions.userId, searchCandidates.userId),
      ),
    )
    .where(and(visible(userId), eq(searchSessions.id, s.id), eq(searchCandidates.id, candidateId)));

  if (!row) return null;
  const c = row.c;
  const top = await retained(tx, userId, s.id, s.configuration.topK, 'score', s.configuration.topK);

  return searchCandidateDetailSchema.parse({
    id: c.id,
    sessionId: c.sessionId,
    sequence: Number(c.sequence),
    identity: c.identity,
    definition: c.definitionJson,
    state: c.state,
    metrics: summary(c),
    failure:
      c.failureCode === null
        ? null
        : {
            code: c.failureCode,
            message: c.failureReason ?? SEARCH_FAILURE_MESSAGES[c.failureCode],
          },
    acceptedAt: iso(c.acceptedAt),
    inTopK: top.some((item) => item.id === c.id),
    eventRevision: s.eventRevision,
    expiresAt: s.expiresAt,
  });
}

export function createSearchReadRepository(db: Database): SearchReadRepository {
  const transaction = <T>(run: (tx: Transaction) => Promise<T>) =>
    db.transaction(run, { isolationLevel: 'repeatable read', accessMode: 'read only' });

  return {
    active(userId) {
      return transaction(async (tx) => ({
        session:
          (
            await sessions(
              tx,
              userId,
              sql`${searchSessions.status} IN ('running','pausing','paused')`,
              1,
            )
          )[0] ?? null,
        asOf: await clock(tx),
      }));
    },
    sessionById(userId, sessionId) {
      return transaction((tx) => find(tx, userId, sessionId));
    },
    history(input) {
      return transaction(async (tx) => {
        const asOf = await clock(tx);
        const rows = await sessions(
          tx,
          input.userId,
          and(
            sql`${searchSessions.createdAt} <= ${input.watermark ?? asOf}::timestamptz`,
            input.after
              ? sql`(${searchSessions.createdAt},${searchSessions.id}) < (${input.after.createdAt}::timestamptz,${input.after.id}::uuid)`
              : undefined,
          ),
          input.limit + 1,
        );

        return { items: rows.slice(0, input.limit), asOf, hasMore: rows.length > input.limit };
      });
    },
    detail(input) {
      return transaction(async (tx) => {
        const s = await find(tx, input.userId, input.sessionId);

        if (!s) return null;
        const candidate =
          input.candidateId === null
            ? null
            : await candidateDetail(tx, input.userId, s, input.candidateId);

        if (input.candidateId !== null && !candidate) return null;
        const items = await retained(
          tx,
          input.userId,
          s.id,
          s.configuration.topK,
          input.sort,
          input.limit + 1,
        );

        return {
          session: s,
          leaderboard: {
            items: items.slice(0, input.limit),
            topK: s.configuration.topK,
            hasMore: items.length > input.limit,
          },
          candidate,
          eventRevision: s.eventRevision,
          asOf: await clock(tx),
        };
      });
    },
    leaderboard(input) {
      return transaction(async (tx) => {
        const s = await find(tx, input.userId, input.sessionId);

        if (!s) return { kind: 'unavailable' as const };

        if (s.eventRevision !== input.atEventRevision)
          return { kind: 'changed' as const, session: s };
        const items = await retained(
          tx,
          input.userId,
          s.id,
          s.configuration.topK,
          input.sort,
          input.limit + 1,
          input.offset,
        );

        return {
          kind: 'page' as const,
          items: items.slice(0, input.limit),
          eventRevision: s.eventRevision,
          asOf: await clock(tx),
          hasMore: items.length > input.limit,
          topK: s.configuration.topK,
        };
      });
    },
    candidate(input) {
      return transaction(async (tx) => {
        const s = await find(tx, input.userId, input.sessionId);

        if (!s) return { kind: 'unavailable' as const };

        if (s.eventRevision !== input.atEventRevision)
          return { kind: 'changed' as const, session: s };
        const candidate = await candidateDetail(tx, input.userId, s, input.candidateId);

        if (!candidate) return { kind: 'unavailable' as const };

        return {
          kind: 'candidate' as const,
          candidate,
          eventRevision: s.eventRevision,
          asOf: await clock(tx),
        };
      });
    },
  };
}

export function readSearchSession(
  tx: Transaction,
  userId: string,
  sessionId: string,
): Promise<SearchSession | null> {
  return find(tx, userId, sessionId);
}
