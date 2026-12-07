import { z } from 'zod';
import {
  searchConfigurationSchema,
  searchSeedSchema,
  searchEvaluationContextSchema,
} from '@crypto-force/shared';
import { http, HttpResponse } from 'msw';
import { seedDiscoveryCandidates } from './fixtures/discovery';
import { createSearchMockBundle } from './fixtures/discovery';
import {
  searchPreflightResponseSchema,
  searchStartRequestSchema,
  searchStartResponseSchema,
  searchRetryRequestSchema,
  searchControlRequestSchema,
  searchDetailResponseSchema,
  type SearchDetailResponse,
} from '@crypto-force/shared';
let searchSession: SearchDetailResponse | null = null;
let searchTickAt = 0;
const operations = new Map<string, { body: string; response: unknown }>();

function searchError(code: string, status: number) {
  return HttpResponse.json({ error: { code, message: code } }, { status });
}

function bumpSearch() {
  if (!searchSession) return;
  searchSession.session.eventRevision = String(BigInt(searchSession.session.eventRevision) + 1n);
  searchSession.leaderboard.eventRevision = searchSession.session.eventRevision;
  searchSession.session.commandRevision = String(
    BigInt(searchSession.session.commandRevision) + 1n,
  );
}

const searchHandlers = [
  http.post('/api/search/preflight', async ({ request }) => {
    const body: unknown = await request.json();
    const input = z
      .strictObject({
        configuration: z.strictObject({
          ...searchConfigurationSchema.shape,
          seed: searchSeedSchema.optional(),
        }),
        evaluation: searchEvaluationContextSchema,
      })
      .safeParse(body);

    if (!input.success) return searchError('INVALID_REQUEST', 400);
    const result = searchPreflightResponseSchema.safeParse({
      ...input.data,
      configuration: { ...input.data.configuration, seed: input.data.configuration.seed ?? 123 },
      domainSize: '1000',
      excludedCount: '0',
      requiredWarmupBars: 30,
      versions: createSearchMockBundle('1').session.input.versions,
      preflightDigest: 'mock-preflight',
    });

    return result.success ? HttpResponse.json(result.data) : searchError('INVALID_REQUEST', 400);
  }),
  http.get('/api/search/sessions/active', () => {
    advanceSearch();

    return HttpResponse.json({
      session:
        searchSession && ['running', 'pausing', 'paused'].includes(searchSession.session.status)
          ? searchSession.session
          : null,
      asOf: new Date().toISOString(),
    });
  }),
  http.get('/api/search/sessions', () =>
    HttpResponse.json({
      items: searchSession ? [searchSession.session] : [],
      nextCursor: null,
      asOf: new Date().toISOString(),
    }),
  ),
  http.get('/api/search/notifications', () =>
    HttpResponse.json({ items: [], nextCursor: null, asOf: new Date().toISOString() }),
  ),
  http.get('/api/search/sessions/:sessionId', ({ params, request }) => {
    advanceSearch();

    if (!searchSession || params.sessionId !== searchSession.session.id)
      return searchError('SEARCH_UNAVAILABLE', 404);

    if (searchSession.session.status === 'pausing') {
      searchSession.session.status = 'paused';
      searchSession.session.activity = null;
      bumpSearch();
    }
    const candidateId = new URL(request.url).searchParams.get('candidateId');
    const result = structuredClone(searchSession);

    if (candidateId) {
      const item = result.leaderboard.items.find((entry) => entry.id === candidateId);
      const definition = item
        ? seedDiscoveryCandidates()[item.sequence - 1]?.definition
        : undefined;

      if (item && definition)
        result.candidate = {
          id: item.id,
          sessionId: item.sessionId,
          sequence: item.sequence,
          identity: item.id,
          definition,
          state: 'accepted_success',
          metrics: item,
          failure: null,
          acceptedAt: result.asOf,
          inTopK: true,
          eventRevision: result.session.eventRevision,
          expiresAt: null,
        };
    }

    return HttpResponse.json(searchDetailResponseSchema.parse(result));
  }),
  http.post('/api/search/sessions', async ({ request }) => {
    const body: unknown = await request.json();
    const input = searchStartRequestSchema.safeParse(body);

    if (!input.success) return searchError('INVALID_REQUEST', 400);
    const key = request.headers.get('idempotency-key');

    if (!key) return searchError('INVALID_REQUEST', 400);
    const previous = operations.get(key);

    if (previous)
      return previous.body === JSON.stringify(body)
        ? HttpResponse.json({
            ...searchStartResponseSchema.parse(previous.response),
            replayed: true,
          })
        : searchError('OPERATION_KEY_REUSED', 409);

    if (searchSession && ['running', 'pausing', 'paused'].includes(searchSession.session.status))
      return searchError('ACTIVE_SESSION_EXISTS', 409);
    searchSession = createSearchMockBundle('1');
    searchTickAt = Date.now();
    searchSession.session.configuration = input.data.configuration;
    searchSession.session.evaluation = input.data.evaluation;
    const response = { session: searchSession.session, operationKey: key, replayed: false };

    operations.set(key, { body: JSON.stringify(body), response });

    return HttpResponse.json(response, { status: 201 });
  }),
  ...(['pause', 'resume', 'stop'] as const).map((action) =>
    http.post(`/api/search/sessions/:sessionId/${action}`, async ({ request, params }) => {
      if (!searchSession || params.sessionId !== searchSession.session.id)
        return searchError('SEARCH_UNAVAILABLE', 404);
      const input = searchControlRequestSchema.safeParse(await request.json());

      if (!input.success) return searchError('INVALID_REQUEST', 400);

      if (input.data.expectedCommandRevision !== searchSession.session.commandRevision)
        return searchError('STALE_COMMAND', 409);
      const status = searchSession.session.status;

      if (
        action === 'pause'
          ? status !== 'running'
          : action === 'resume'
            ? status !== 'paused'
            : !['running', 'pausing', 'paused'].includes(status)
      )
        return searchError('STALE_COMMAND', 409);
      searchSession.session.status =
        action === 'pause' ? 'pausing' : action === 'resume' ? 'running' : 'stopped';

      if (action === 'stop') searchSession.session.activity = null;
      bumpSearch();

      if (action === 'stop') notifySearch();
      searchTickAt = Date.now();

      return HttpResponse.json({ session: searchSession.session });
    }),
  ),
];

import { retainMockSearchStrategy, readMockLibraryItems } from './strategy.handlers';
import {
  searchSaveRequestSchema,
  strategyLibraryItemSchema,
  type SearchNotification,
} from '@crypto-force/shared';
const searchNotifications: SearchNotification[] = [];
const searchActions = [
  http.get('/api/search/sessions/:sessionId/audit', ({ params, request }) => {
    if (!searchSession || searchSession.session.id !== params.sessionId)
      return searchError('SEARCH_UNAVAILABLE', 404);

    if (
      new URL(request.url).searchParams.get('atEventRevision') !==
      searchSession.session.eventRevision
    )
      return searchError('SNAPSHOT_CHANGED', 409);
    const current: SearchDetailResponse['session'] = searchSession.session;

    return HttpResponse.json({
      manifest: {
        configuration: current.configuration,
        evaluation: current.evaluation,
        seed: current.configuration.seed,
        versions: current.input.versions,
        candle: current.input.candle,
        domainSize: current.input.domainSize,
        excludedCount: current.input.excludedCount,
        requiredWarmupBars: current.input.requiredWarmupBars,
        inputState: current.input.state,
        inputMode: current.input.mode,
        session: current,
        replay: {
          nodeMajor: 22,
          requiresSameNodeMajor: true,
          requiresRetainedCandles: true,
          requiresEngineArtifact: true,
        },
      },
      candidates: {
        sessionId: current.id,
        eventRevision: current.eventRevision,
        items: [],
        nextCursor: null,
        asOf: new Date().toISOString(),
      },
    });
  }),
  http.post('/api/search/sessions/:sessionId/retry', async ({ params, request }) => {
    const raw: unknown = await request.json();
    const input = searchRetryRequestSchema.safeParse(raw);
    const key = request.headers.get('idempotency-key');

    if (!input.success || !key) return searchError('INVALID_REQUEST', 400);
    const previous = operations.get(key);

    if (previous)
      return previous.body === JSON.stringify(raw)
        ? HttpResponse.json({
            ...searchStartResponseSchema.parse(previous.response),
            replayed: true,
          })
        : searchError('OPERATION_KEY_REUSED', 409);

    if (!searchSession || searchSession.session.id !== params.sessionId)
      return searchError('SEARCH_UNAVAILABLE', 404);
    const source = searchSession.session;

    if (source.status !== 'failed' || input.data.expectedCommandRevision !== source.commandRevision)
      return searchError('STALE_COMMAND', 409);

    if (source.retryInputMode !== input.data.inputMode)
      return searchError('RETRY_INPUT_MODE_MISMATCH', 409);
    searchSession = createSearchMockBundle('1');
    searchSession.session.id = crypto.randomUUID();
    searchSession.leaderboard.sessionId = searchSession.session.id;
    searchSession.session.configuration = structuredClone(source.configuration);
    searchSession.session.evaluation = structuredClone(source.evaluation);
    searchSession.session.retryOfSessionId = source.id;
    searchSession.session.input = { ...structuredClone(source.input), mode: input.data.inputMode };
    searchTickAt = Date.now();
    const response = { session: searchSession.session, operationKey: key, replayed: false };

    operations.set(key, { body: JSON.stringify(raw), response });

    return HttpResponse.json(response, { status: 201 });
  }),
  http.post('/api/search/sessions/:sessionId/candidates/:candidateId/retest', ({ params }) => {
    if (!searchSession || params.sessionId !== searchSession.session.id)
      return searchError('SEARCH_UNAVAILABLE', 404);
    const summary = searchSession.leaderboard.items.find((item) => item.id === params.candidateId);
    const source = summary ? seedDiscoveryCandidates()[summary.sequence - 1] : undefined;

    if (!summary || !source) return searchError('CANDIDATE_NOT_READY', 409);
    const match = readMockLibraryItems().find(
      (item) =>
        item.name === summary.name &&
        JSON.stringify(item.executableDefinition) === JSON.stringify(source.definition),
    );

    return HttpResponse.json({
      sourceSessionId: searchSession.session.id,
      sourceCandidateId: summary.id,
      strategyName: summary.name,
      rules: source.rules,
      libraryMatch: match ? { strategyId: match.id, version: match.version } : null,
      definition: source.definition,
      evaluation: searchSession.session.evaluation,
      versions: searchSession.session.input.versions,
      candleDigest: 'a'.repeat(64),
      warningCode: 'SEARCH_RANGE_OVERLAP',
    });
  }),
  http.post(
    '/api/search/sessions/:sessionId/candidates/:candidateId/save',
    async ({ params, request }) => {
      if (!searchSession || params.sessionId !== searchSession.session.id)
        return searchError('SEARCH_UNAVAILABLE', 404);
      const summary = searchSession.leaderboard.items.find(
        (item) => item.id === params.candidateId,
      );
      const source = summary ? seedDiscoveryCandidates()[summary.sequence - 1] : undefined;

      if (!summary || !source) return searchError('CANDIDATE_NOT_READY', 409);
      const input = searchSaveRequestSchema.safeParse(await request.json());

      if (!input.success) return searchError('INVALID_REQUEST', 400);
      const definition = source.definition;
      const strategy = strategyLibraryItemSchema.parse({
        id: crypto.randomUUID(),
        kind: 'composite',
        name: input.data.name,
        source: 'Built in Discovery',
        inputMode: null,
        prompt: null,
        url: null,
        tags: [],
        version: '1.0.0',
        revision: 1,
        isSignalSource: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        rules: source.rules,
        blocks: null,
        voteMethod: null,
        weights: null,
        lastRunSummary: null,
        executableDefinition: definition,
      });

      try {
        return HttpResponse.json({ strategy: retainMockSearchStrategy(strategy) });
      } catch (error) {
        return searchError(error instanceof Error ? error.message : 'INTERNAL_ERROR', 409);
      }
    },
  ),
  http.get('/api/search/notifications', () =>
    HttpResponse.json({
      items: searchNotifications,
      nextCursor: null,
      asOf: new Date().toISOString(),
    }),
  ),
  http.post('/api/search/notifications/:eventId/read', ({ params }) => {
    const notification = searchNotifications.find((item) => item.eventId === params.eventId);

    if (!notification) return searchError('SEARCH_UNAVAILABLE', 404);
    notification.readAt ??= new Date().toISOString();

    return HttpResponse.json({ notification });
  }),
  http.get('/api/search/sessions/:sessionId/candidates/:candidateId/attempts', ({ params }) => {
    if (!searchSession || params.sessionId !== searchSession.session.id)
      return searchError('SEARCH_UNAVAILABLE', 404);

    return HttpResponse.json({
      sessionId: searchSession.session.id,
      eventRevision: searchSession.session.eventRevision,
      items: [],
      nextCursor: null,
      asOf: new Date().toISOString(),
    });
  }),
];

export const discoveryHandlers = [...searchActions, ...searchHandlers];

function advanceSearch(): void {
  if (!searchSession || searchSession.session.status !== 'running') return;
  const ticks = Math.max(0, Math.floor((Date.now() - searchTickAt) / 1000));

  if (ticks === 0) return;

  for (let tick = 0; tick < ticks; tick++) {
    searchTickAt += 1000;
    const current: SearchDetailResponse['session'] = searchSession.session;
    const count = Math.min(
      Number(current.progress.evaluated) + 25,
      current.configuration.stopConditions.candidates ?? Number.MAX_SAFE_INTEGER,
    );

    current.progress.evaluated = String(count);
    current.progress.emitted = String(count);
    current.progress.acceptedSequence = String(count);
    current.progress.rounds = String(Number(current.progress.rounds) + 1);
    current.progress.stagnantRounds = String(Math.max(0, Number(current.progress.rounds) - 1));
    current.progress.activeMs = String(Number(current.progress.activeMs) + 60000);
    current.progress.avgJobDurationMs = 145;
    current.input.state = 'ready';
    current.activity = null;
    searchSession.leaderboard.items = seedDiscoveryCandidates()
      .slice(0, Math.min(count, current.configuration.topK))
      .map((item, index) => ({
        id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
        sessionId: current.id,
        sequence: index + 1,
        name: item.name,
        score: item.score,
        netReturnPercent: item.returnPct,
        maxDrawdownPercent: item.maxDrawdownPct,
        winRatePercent: item.winRatePct,
        profitFactor: Number((1.8 - index * 0.08).toFixed(2)),
        sharpeRatio: Number((1.45 - index * 0.1).toFixed(2)),
        totalTrades: item.trades,
        fewTrades: item.trades < 50,
      }));
    current.best = searchSession.leaderboard.items[0] ?? null;
    const conditions = current.configuration.stopConditions;
    const reasons: typeof current.stopReasons = [];

    if (conditions.candidates !== null && count >= conditions.candidates)
      reasons.push('candidates');

    if (
      conditions.timeMinutes !== null &&
      Number(current.progress.activeMs) >= conditions.timeMinutes * 60000
    )
      reasons.push('time');

    if (
      conditions.stagnantRounds !== null &&
      Number(current.progress.stagnantRounds) >= conditions.stagnantRounds
    )
      reasons.push('stagnant_rounds');

    if (reasons.length) {
      current.status = 'completed';
      current.stopReasons = reasons;
      current.endedAt = new Date().toISOString();
      current.commandRevision = String(BigInt(current.commandRevision) + 1n);
    }
    current.eventRevision = String(BigInt(current.eventRevision) + 1n);
    searchSession.leaderboard.eventRevision = current.eventRevision;

    if (current.status === 'completed') {
      notifySearch();
      break;
    }
  }
}

function notifySearch(): void {
  if (!searchSession || !['completed', 'stopped', 'failed'].includes(searchSession.session.status))
    return;
  const current: SearchDetailResponse['session'] = searchSession.session;

  if (searchNotifications.some((item) => item.sessionId === current.id)) return;
  searchNotifications.push({
    eventId: crypto.randomUUID(),
    sessionId: current.id,
    terminalStatus:
      current.status === 'completed'
        ? 'completed'
        : current.status === 'failed'
          ? 'failed'
          : 'stopped',
    eventRevision: current.eventRevision,
    createdAt: new Date().toISOString(),
    readAt: null,
    href: `/discovery?session=${current.id}`,
  });
}

export function resetDiscoveryMockState(initial: SearchDetailResponse | null = null): void {
  searchSession = structuredClone(initial);
  operations.clear();
  searchNotifications.length = 0;
  searchTickAt = 0;
}
