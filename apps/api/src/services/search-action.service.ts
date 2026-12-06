import { canonicalSearchIdentity, searchCandidateRules } from '@crypto-force/engine';
import {
  executableStrategyDefinitionSchema,
  searchRetestResponseSchema,
  strategyLibraryItemSchema,
  type ExecutableStrategyDefinition,
  type SearchPageQuery,
} from '@crypto-force/shared';
import type {
  SearchActionRepository,
  SearchRetestSource,
} from '../repositories/search-action.repository';
import {
  StrategyRepositoryError,
  type StrategyRecord,
  type CreateStrategyRowInput,
} from '../repositories/strategy.repository';
import { AppError } from '../errors/app-error';
import { searchFailure } from '../errors/search-error';
import type { createSearchCursorCodec, SearchCursorScope } from './search-cursor';

export function searchLibraryInput(
  definition: ExecutableStrategyDefinition,
  name: string,
): CreateStrategyRowInput {
  const labels = {
    ma_crossover: 'MA',
    rsi: 'RSI',
    bollinger_bands: 'Bollinger Bands',
    support_resistance: 'Support / Resistance',
    macd: 'MACD',
    news_sentiment: 'News Sentiment',
  };

  return {
    kind: definition.kind === 'composite' ? 'composite' : 'strategy',
    name,
    source: 'Built in Discovery',
    tags: [],
    inputMode: null,
    prompt: null,
    url: null,
    rules: searchCandidateRules(definition),
    executableDefinition: definition,
    blocks: definition.kind === 'composite' ? definition.blocks.map((b) => labels[b.kind]) : null,
    voteMethod: definition.kind === 'composite' ? definition.voteMethod : null,
    weights: definition.kind === 'composite' ? definition.weights : null,
  };
}

function libraryItem(r: StrategyRecord) {
  return strategyLibraryItemSchema.parse({
    id: r.id,
    kind: r.kind,
    name: r.name,
    source: r.source,
    inputMode: r.inputMode,
    prompt: r.prompt,
    url: r.url,
    tags: r.tags,
    rules: r.rules,
    blocks: r.blocks,
    voteMethod: r.voteMethod,
    weights: r.weights,
    revision: r.revision,
    isSignalSource: r.isSignalSource,
    version: r.currentVersion,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lastRunSummary: null,
    executableDefinition: executableStrategyDefinitionSchema.parse(r.executableDefinition),
  });
}

export function createSearchActionService({
  repository,
  cursor,
}: {
  repository: SearchActionRepository;
  cursor: ReturnType<typeof createSearchCursorCodec>;
}) {
  function key(query: SearchPageQuery, scope: SearchCursorScope) {
    if (!query.cursor) return null;
    const decoded = cursor.decode(query.cursor, scope);

    if (!decoded) throw searchFailure('INVALID_CURSOR');

    return decoded;
  }

  function after(query: SearchPageQuery, scope: SearchCursorScope) {
    const decoded = key(query, scope);

    if (!decoded) return 0;

    if (
      decoded.length !== 1 ||
      typeof decoded[0] !== 'number' ||
      !Number.isSafeInteger(decoded[0]) ||
      decoded[0] < 0
    )
      throw searchFailure('INVALID_CURSOR');

    return decoded[0];
  }

  return {
    async retest(userId: string, sessionId: string, candidateId: string) {
      const source: SearchRetestSource = await repository.retest(userId, sessionId, candidateId);
      const identity = canonicalSearchIdentity(source.candidate.definition);
      const match = source.libraryCandidates.find(
        (r) =>
          r.name === source.name &&
          r.executableDefinition !== null &&
          canonicalSearchIdentity(
            executableStrategyDefinitionSchema.parse(r.executableDefinition),
          ) === identity,
      );

      return searchRetestResponseSchema.parse({
        sourceSessionId: sessionId,
        sourceCandidateId: candidateId,
        strategyName: source.name,
        rules: searchCandidateRules(source.candidate.definition),
        libraryMatch: match ? { strategyId: match.id, version: match.currentVersion } : null,
        definition: source.candidate.definition,
        evaluation: source.evaluation,
        versions: source.versions,
        candleDigest: source.candleDigest,
        warningCode: 'SEARCH_RANGE_OVERLAP',
      });
    },
    async save(userId: string, sessionId: string, candidateId: string, name: string) {
      try {
        return {
          strategy: libraryItem(await repository.save(userId, sessionId, candidateId, name)),
        };
      } catch (error) {
        if (error instanceof StrategyRepositoryError)
          throw new AppError(
            error.code === 'STRATEGY_NOT_FOUND' ? 404 : 409,
            error.code,
            error.message,
          );
        throw error;
      }
    },
    async notifications(userId: string, query: SearchPageQuery & { unreadOnly: boolean }) {
      const scope: SearchCursorScope = {
        route: 'notifications',
        userId,
        filter: { unreadOnly: query.unreadOnly, limit: String(query.limit) },
        revision: null,
      };
      const decoded = key(query, scope);

      if (decoded && (decoded.length !== 3 || !decoded.every((v) => typeof v === 'string')))
        throw searchFailure('INVALID_CURSOR');
      const page = await repository.notifications(userId, {
        limit: query.limit,
        unreadOnly: query.unreadOnly,
        after: decoded ? [String(decoded[0]), String(decoded[1])] : null,
        watermark: decoded ? String(decoded[2]) : null,
      });
      const last = page.items.at(-1);

      return {
        items: page.items,
        asOf: page.asOf,
        nextCursor:
          page.hasMore && last
            ? cursor.encode(scope, [
                last.createdAt,
                last.eventId,
                decoded ? String(decoded[2]) : page.asOf,
              ])
            : null,
      };
    },
    markRead: (userId: string, eventId: string) => repository.markRead(userId, eventId),
    audit(userId: string, sessionId: string, query: SearchPageQuery & { atEventRevision: string }) {
      const scope: SearchCursorScope = {
        route: 'audit',
        userId,
        filter: { sessionId, limit: String(query.limit) },
        revision: query.atEventRevision,
      };

      return repository.audit(userId, sessionId, {
        limit: query.limit,
        atEventRevision: query.atEventRevision,
        afterSequence: after(query, scope),
      });
    },
    attempts(
      userId: string,
      sessionId: string,
      candidateId: string,
      query: SearchPageQuery & { atEventRevision: string },
    ) {
      const scope: SearchCursorScope = {
        route: 'attempts',
        userId,
        filter: { sessionId, candidateId, limit: String(query.limit) },
        revision: query.atEventRevision,
      };

      return repository.attempts(userId, sessionId, candidateId, {
        limit: query.limit,
        atEventRevision: query.atEventRevision,
        afterAttempt: after(query, scope),
      });
    },
  };
}
