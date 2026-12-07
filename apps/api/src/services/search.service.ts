import { createHash, randomInt } from 'node:crypto';
import {
  parseSearchPreflightRequest,
  searchPreflightResponseSchema,
  type SearchPreflightResponse,
  type SearchStartRequest,
  type SearchRetryRequest,
  type SearchControlRequest,
  type SearchSession,
  type SearchPageQuery,
  type SearchLeaderboardSort,
  type SearchStartResponse,
  type SearchActiveResponse,
  type SearchSessionHistoryPage,
  type SearchDetailResponse,
  type SearchLeaderboardPage,
  type SearchCandidateResponse,
  type SearchNotification,
  type SearchCandidateSummary,
} from '@crypto-force/shared';
import { searchFailure } from '../errors/search-error';
import type {
  SearchWriteRepository,
  SearchWriteResult,
  SearchWriteFailure,
  SearchPreflightManifest,
} from '../repositories/search-write.repository';
import type { SearchReadRepository, SearchPageRead } from '../repositories/search-read.repository';
import type { createSearchCursorCodec, SearchCursorScope } from './search-cursor';

export interface SearchEngineDescription {
  digest: string;
  nodeMajor: number;
  describeArtifact(): {
    abiVersion: 1;
    engineVersion: string;
    generatorVersions: { random: string; domain_guided: string };
  };
  openSearchStream(input: { configuration: unknown }): {
    generatorId: string;
    generatorVersion: string;
    domainSize: string;
    excludedCount: string;
    requiredWarmupBars: number;
  };
}

export interface SearchService {
  preflight(userId: string, input: unknown): Promise<SearchPreflightResponse>;
  start(
    userId: string,
    operationKey: string,
    input: SearchStartRequest,
  ): Promise<SearchStartResponse>;
  retry(
    userId: string,
    sessionId: string,
    operationKey: string,
    input: SearchRetryRequest,
  ): Promise<SearchStartResponse>;
  control(
    userId: string,
    sessionId: string,
    action: 'pause' | 'resume' | 'stop',
    input: SearchControlRequest,
  ): Promise<{ session: SearchSession }>;
  active(userId: string): Promise<SearchActiveResponse>;
  history(userId: string, query: SearchPageQuery): Promise<SearchSessionHistoryPage>;
  detail(
    userId: string,
    sessionId: string,
    query: { sort: SearchLeaderboardSort; limit: number; candidateId: string | null },
  ): Promise<SearchDetailResponse>;
  leaderboard(
    userId: string,
    sessionId: string,
    query: SearchPageQuery & { sort: SearchLeaderboardSort; atEventRevision: string },
  ): Promise<SearchLeaderboardPage>;
  candidate(
    userId: string,
    sessionId: string,
    candidateId: string,
    atEventRevision: string,
  ): Promise<SearchCandidateResponse>;
  authorizeHint(userId: string, sessionId: string): Promise<SearchSession | null>;
  terminalHint(
    userId: string,
    sessionId: string,
    eventId: string,
  ): Promise<SearchNotification | null>;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);

  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)]),
    );

  return value;
}

function digest(value: unknown): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(stable(value)))
    .digest('hex');
}

export function createSearchService({
  write,
  read,
  engine,
  cursor,
  publishChanged,
  createSeed = () => randomInt(0, 4294967296),
  terminalNotification,
}: {
  write: SearchWriteRepository;
  read: SearchReadRepository;
  engine: SearchEngineDescription;
  cursor: ReturnType<typeof createSearchCursorCodec>;
  publishChanged: (sessionId: string) => Promise<void>;
  createSeed?: () => number;
  terminalNotification?: (
    userId: string,
    sessionId: string,
    eventId: string,
  ) => Promise<SearchNotification | null>;
}): SearchService {
  function preflight(_userId: string, input: unknown): Promise<SearchPreflightResponse> {
    const parsed = parseSearchPreflightRequest(input, createSeed);
    const order = ['ma_crossover', 'rsi', 'bollinger_bands', 'support_resistance'];

    parsed.configuration.space.blocks.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    const stream = engine.openSearchStream({ configuration: parsed.configuration });
    const metadata = engine.describeArtifact();
    const versions = {
      generatorId: stream.generatorId,
      generatorVersion: stream.generatorVersion,
      engineVersion: metadata.engineVersion,
      buildDigest: engine.digest,
      scoreVersion: `sha256:${engine.digest}`,
      strategyVersions: Object.fromEntries(
        parsed.configuration.space.blocks.map((b) => [b.kind, `sha256:${engine.digest}`]),
      ),
    };
    const result = {
      ...parsed,
      domainSize: stream.domainSize,
      excludedCount: stream.excludedCount,
      requiredWarmupBars: stream.requiredWarmupBars,
      versions,
    };

    return Promise.resolve(
      searchPreflightResponseSchema.parse({ ...result, preflightDigest: digest(result) }),
    );
  }

  async function session(userId: string, id: string) {
    const value = await read.sessionById(userId, id);

    if (!value) throw searchFailure('SEARCH_UNAVAILABLE');

    return value;
  }

  async function unwrap(userId: string, result: SearchWriteResult) {
    if (!result.ok) {
      const f: SearchWriteFailure = result.failure;
      const currentSession =
        'currentSessionId' in f ? await session(userId, f.currentSessionId) : undefined;

      throw searchFailure(f.code, {
        ...(currentSession ? { currentSession } : {}),
        ...('retryInputMode' in f && f.retryInputMode !== null
          ? { retryInputMode: f.retryInputMode }
          : {}),
      });
    }

    if (result.changed) await publishChanged(result.sessionId).catch(() => undefined);

    return { session: await session(userId, result.sessionId), replayed: result.replayed };
  }

  function decode(query: SearchPageQuery, scope: SearchCursorScope): Array<string | number> | null {
    if (!query.cursor) return null;
    const key = cursor.decode(query.cursor, scope);

    if (!key) throw searchFailure('INVALID_CURSOR');

    return key;
  }

  return {
    preflight,
    async start(userId, operationKey, input) {
      const normalized = parseSearchPreflightRequest(
        { configuration: input.configuration, evaluation: input.evaluation },
        createSeed,
      );

      normalized.configuration.space.blocks.sort((a, b) => a.kind.localeCompare(b.kind));
      const request = { ...normalized, preflightDigest: input.preflightDigest };
      const op = {
        userId,
        operationKeyDigest: digest(operationKey),
        requestDigest: digest({ method: 'POST', path: '/api/search/sessions', body: request }),
      };
      const replay = await write.findOperation(userId, op.operationKeyDigest, op.requestDigest);

      if (replay) return { ...(await unwrap(userId, replay)), operationKey };
      const fresh = await preflight(userId, normalized);

      if (fresh.preflightDigest !== input.preflightDigest)
        throw searchFailure('PREFLIGHT_CHANGED', { preflight: fresh });
      const manifest: SearchPreflightManifest = {
        ...fresh,
        buildManifest: {
          ...engine.describeArtifact(),
          artifactDigest: engine.digest,
          nodeMajor: engine.nodeMajor,
        },
      };

      return {
        ...(await unwrap(userId, await write.reserveStart({ ...op, preflight: manifest }))),
        operationKey,
      };
    },
    async retry(userId, sessionId, operationKey, input) {
      const op = {
        userId,
        operationKeyDigest: digest(operationKey),
        requestDigest: digest({
          method: 'POST',
          path: `/api/search/sessions/${sessionId}/retry`,
          body: input,
        }),
      };
      const replay = await write.findOperation(userId, op.operationKeyDigest, op.requestDigest);
      const result =
        replay ??
        (await write.reserveRetry({
          ...op,
          sourceSessionId: sessionId,
          expectedCommandRevision: BigInt(input.expectedCommandRevision),
          inputMode: input.inputMode,
          currentNodeMajor: engine.nodeMajor,
        }));

      return { ...(await unwrap(userId, result)), operationKey };
    },
    async control(userId, sessionId, action, input) {
      const result = await unwrap(
        userId,
        await write.control({
          userId,
          sessionId,
          action,
          expectedCommandRevision: BigInt(input.expectedCommandRevision),
        }),
      );

      return { session: result.session };
    },
    async active(userId) {
      await write.expirePausedSessions(userId);

      return read.active(userId);
    },
    async history(userId, query) {
      await write.expirePausedSessions(userId);
      const scope: SearchCursorScope = {
        route: 'history',
        userId,
        filter: { limit: String(query.limit) },
        revision: null,
      };
      const key = decode(query, scope);

      if (key && (key.length !== 3 || !key.every((v) => typeof v === 'string')))
        throw searchFailure('INVALID_CURSOR');
      const page = await read.history({
        userId,
        limit: query.limit,
        after: key ? { createdAt: String(key[0]), id: String(key[1]) } : null,
        watermark: key ? String(key[2]) : null,
      });
      const last = page.items.at(-1);

      return {
        items: page.items,
        asOf: page.asOf,
        nextCursor:
          page.hasMore && last
            ? cursor.encode(scope, [last.createdAt, last.id, key ? String(key[2]) : page.asOf])
            : null,
      };
    },
    async detail(userId, sessionId, query) {
      await write.expirePausedSessions(userId);
      const bundle = await read.detail({ userId, sessionId, ...query });

      if (!bundle) throw searchFailure('SEARCH_UNAVAILABLE');
      const scope: SearchCursorScope = {
        route: 'leaderboard',
        userId,
        filter: { sessionId, sort: query.sort, limit: String(query.limit) },
        revision: bundle.eventRevision,
      };

      return {
        session: bundle.session,
        candidate: bundle.candidate,
        asOf: bundle.asOf,
        leaderboard: {
          items: bundle.leaderboard.items,
          topK: bundle.leaderboard.topK,
          nextCursor: bundle.leaderboard.hasMore
            ? cursor.encode(scope, [bundle.leaderboard.items.length])
            : null,
          sessionId,
          eventRevision: bundle.eventRevision,
          asOf: bundle.asOf,
          sort: query.sort,
        },
      };
    },
    async leaderboard(userId, sessionId, query) {
      await write.expirePausedSessions(userId);
      await session(userId, sessionId);
      const scope: SearchCursorScope = {
        route: 'leaderboard',
        userId,
        filter: { sessionId, sort: query.sort, limit: String(query.limit) },
        revision: query.atEventRevision,
      };
      const key = decode(query, scope);

      if (
        key &&
        (key.length !== 1 ||
          typeof key[0] !== 'number' ||
          !Number.isSafeInteger(key[0]) ||
          key[0] < 0)
      )
        throw searchFailure('INVALID_CURSOR');
      const offset = key ? Number(key[0]) : 0;
      const page: SearchPageRead<SearchCandidateSummary> & { topK?: number } =
        await read.leaderboard({ userId, sessionId, ...query, offset });

      if (page.kind === 'unavailable') throw searchFailure('SEARCH_UNAVAILABLE');

      if (page.kind === 'changed')
        throw searchFailure('SNAPSHOT_CHANGED', { currentSession: page.session });

      return {
        items: page.items,
        sessionId,
        eventRevision: page.eventRevision,
        asOf: page.asOf,
        sort: query.sort,
        topK: page.topK ?? 1,
        nextCursor: page.hasMore ? cursor.encode(scope, [offset + page.items.length]) : null,
      };
    },
    async candidate(userId, sessionId, candidateId, atEventRevision) {
      await write.expirePausedSessions(userId);
      const result = await read.candidate({ userId, sessionId, candidateId, atEventRevision });

      if (result.kind === 'unavailable') throw searchFailure('SEARCH_UNAVAILABLE');

      if (result.kind === 'changed')
        throw searchFailure('SNAPSHOT_CHANGED', { currentSession: result.session });

      return {
        candidate: result.candidate,
        eventRevision: result.eventRevision,
        asOf: result.asOf,
      };
    },
    async authorizeHint(userId, sessionId) {
      await write.expirePausedSessions(userId);

      return read.sessionById(userId, sessionId);
    },
    async terminalHint(userId, sessionId, eventId) {
      return terminalNotification ? terminalNotification(userId, sessionId, eventId) : null;
    },
  };
}
