/**
 * Tests strict Search wire parsing through the shared public interface.
 * Runs in Vitest without I/O or test doubles.
 * Run: pnpm --filter @crypto-force/shared test -- test/search-wire.schema.test.ts
 * Expected values: docs/architecture/22-api-endpoints.md.
 */
import { describe, expect, it } from 'vitest';
import {
  createDefaultSearchConfiguration,
  parseSearchPreflightRequest,
  searchAuditResponseSchema,
  searchBusEventSchema,
  searchErrorResponseSchema,
  searchJobPayloadSchema,
  searchPageQuerySchema,
  searchSessionSchema,
  searchWsServerEventSchema,
} from '../src/index';

const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-04T00:00:00.000Z';
const evaluation = {
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2026-01-01',
  to: '2026-06-01',
  capitalUsd: 1000,
  feePercent: 0.1,
  slippageBps: 5,
};
const versions = {
  generatorId: 'random',
  generatorVersion: '1.0.0',
  strategyVersions: { rsi: 'sha256:ab' },
  engineVersion: '1.1.0',
  scoreVersion: 'sha256:cd',
  buildDigest: 'ef',
};
const progress = {
  emitted: '3',
  acceptedSequence: '2',
  evaluated: '2',
  failed: '0',
  reserved: '1',
  rounds: '0',
  roundAdmitted: '3',
  roundApplied: '2',
  stagnantRounds: '0',
  activeMs: '1500',
  asOf: at,
};

function session(overrides: Record<string, unknown> = {}) {
  return {
    id,
    retryOfSessionId: null,
    status: 'running',
    activity: null,
    commandRevision: '1',
    eventRevision: '4',
    configuration: createDefaultSearchConfiguration(7),
    evaluation,
    input: {
      state: 'loading',
      mode: 'initial',
      snapshotId: id,
      domainSize: '123456789012345678901234567890',
      excludedCount: '0',
      requiredWarmupBars: 200,
      versions,
      candle: null,
    },
    progress,
    best: null,
    stopReasons: [],
    failure: null,
    retryInputMode: null,
    createdAt: at,
    endedAt: null,
    expiresAt: null,
    pausedExpiresAt: null,
    ...overrides,
  };
}

describe('Search wire contracts', () => {
  it('accepts a loading session with a domain size above the safe integer range', () => {
    expect(searchSessionSchema.parse(session()).input.domainSize).toBe(
      '123456789012345678901234567890',
    );
  });
  it('rejects numbers, signs, and leading zeros where a decimal string is required', () => {
    expect(searchSessionSchema.safeParse(session({ commandRevision: 1 })).success).toBe(false);
    expect(searchSessionSchema.safeParse(session({ eventRevision: '-1' })).success).toBe(false);
    expect(searchSessionSchema.safeParse(session({ eventRevision: '01' })).success).toBe(false);
  });
  it('permits an activity only while the session runs or pauses', () => {
    expect(
      searchSessionSchema.safeParse(session({ status: 'pausing', activity: 'recovering' })).success,
    ).toBe(true);
    expect(
      searchSessionSchema.safeParse(session({ status: 'paused', activity: 'waiting_for_capacity' }))
        .success,
    ).toBe(false);
  });
  it('rejects unknown fields and an Idle status', () => {
    expect(searchSessionSchema.safeParse(session({ owner: 'someone' })).success).toBe(false);
    expect(searchSessionSchema.safeParse(session({ status: 'idle' })).success).toBe(false);
  });
  it('adds a server seed only when the preflight configuration has no seed', () => {
    const configuration = createDefaultSearchConfiguration(9);
    const withoutSeed = {
      method: configuration.method,
      space: configuration.space,
      stopConditions: configuration.stopConditions,
      topK: configuration.topK,
    };

    expect(
      parseSearchPreflightRequest({ configuration: withoutSeed, evaluation }, () => 42)
        .configuration.seed,
    ).toBe(42);
    expect(
      parseSearchPreflightRequest(
        { configuration: createDefaultSearchConfiguration(9), evaluation },
        () => 42,
      ).configuration.seed,
    ).toBe(9);
    expect(() =>
      parseSearchPreflightRequest(
        { configuration: withoutSeed, evaluation: { ...evaluation, to: '2025-01-01' } },
        () => 42,
      ),
    ).toThrow();
  });
  it('bounds the page limit and the cursor length', () => {
    expect(searchPageQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(searchPageQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(searchPageQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(searchPageQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(searchPageQuerySchema.safeParse({ cursor: 'a'.repeat(2049) }).success).toBe(false);
  });
  it('keeps optional error fields absent and rejects unknown codes', () => {
    expect(
      searchErrorResponseSchema.parse({
        error: { code: 'STALE_COMMAND', message: 'Reload.', currentSession: session() },
      }).error.currentSession?.id,
    ).toBe(id);
    expect(
      searchErrorResponseSchema.parse({
        error: { code: 'SEARCH_UNAVAILABLE', message: 'Gone.' },
      }).error,
    ).not.toHaveProperty('preflight');
    expect(
      searchErrorResponseSchema.safeParse({ error: { code: 'NOT_A_CODE', message: 'x' } }).success,
    ).toBe(false);
  });
  it('parses each WebSocket event and rejects an unknown type', () => {
    expect(
      searchWsServerEventSchema.parse({
        type: 'search_changed',
        sessionId: id,
        eventRevision: '5',
        commandRevision: '2',
        occurredAt: at,
      }).type,
    ).toBe('search_changed');
    expect(
      searchWsServerEventSchema.parse({
        type: 'search_terminal',
        eventId: id,
        sessionId: id,
        eventRevision: '6',
        commandRevision: '3',
        terminalStatus: 'stopped',
        occurredAt: at,
      }).type,
    ).toBe('search_terminal');
    expect(searchWsServerEventSchema.parse({ type: 'resync_required', occurredAt: at }).type).toBe(
      'resync_required',
    );
    expect(searchWsServerEventSchema.parse({ type: 'heartbeat', serverTime: at }).type).toBe(
      'heartbeat',
    );
    expect(
      searchWsServerEventSchema.safeParse({
        type: 'search_terminal',
        eventId: id,
        sessionId: id,
        eventRevision: '6',
        commandRevision: '3',
        terminalStatus: 'running',
        occurredAt: at,
      }).success,
    ).toBe(false);
    expect(
      searchWsServerEventSchema.safeParse({ type: 'leaderboard', occurredAt: at }).success,
    ).toBe(false);
  });
  it('keeps job payloads strict and free of definitions or candles', () => {
    const evaluate = {
      kind: 'evaluate',
      dispatchId: id,
      sessionId: id,
      userId: 'user-1',
      candidateId: id,
      attemptNo: 1,
      attemptToken: id,
      coordinatorEpoch: '2',
      enqueuedAt: at,
    };

    expect(searchJobPayloadSchema.parse(evaluate).kind).toBe('evaluate');
    expect(
      searchJobPayloadSchema.parse({
        kind: 'coordinate',
        dispatchId: id,
        sessionId: id,
        userId: 'user-1',
        coordinatorEpoch: '0',
        enqueuedAt: at,
      }).kind,
    ).toBe('coordinate');
    expect(searchJobPayloadSchema.safeParse({ ...evaluate, definition: {} }).success).toBe(false);
    expect(searchJobPayloadSchema.safeParse({ ...evaluate, attemptNo: 0 }).success).toBe(false);
  });
  it('parses bus events and rejects an empty user ID', () => {
    expect(
      searchBusEventSchema.parse({
        kind: 'terminal',
        userId: 'user-1',
        sessionId: id,
        eventRevision: '9',
        commandRevision: '4',
        eventId: id,
      }).eventId,
    ).toBe(id);
    expect(
      searchBusEventSchema.safeParse({
        kind: 'changed',
        userId: '',
        sessionId: id,
        eventRevision: '9',
        commandRevision: '4',
        eventId: null,
      }).success,
    ).toBe(false);
  });
  it('parses strict replay constraints without claiming that candles are ready', () => {
    const audit = {
      manifest: {
        configuration: createDefaultSearchConfiguration(7),
        evaluation,
        seed: 7,
        versions,
        candle: null,
        domainSize: '123456789012345678901234567890',
        excludedCount: '0',
        requiredWarmupBars: 200,
        inputState: 'loading',
        inputMode: 'initial',
        session: session(),
        replay: {
          nodeMajor: 22,
          requiresSameNodeMajor: true,
          requiresRetainedCandles: true,
          requiresEngineArtifact: true,
        },
      },
      candidates: { items: [], nextCursor: null, asOf: at, sessionId: id, eventRevision: '4' },
    };

    expect(searchAuditResponseSchema.parse(audit).manifest.session.eventRevision).toBe('4');
    expect(searchAuditResponseSchema.parse(audit).manifest.candle).toBeNull();

    for (const replay of [
      { ...audit.manifest.replay, nodeMajor: 0 },
      { ...audit.manifest.replay, nodeMajor: 22.5 },
      { ...audit.manifest.replay, nodeMajor: 9007199254740992 },
      { ...audit.manifest.replay, requiresSameNodeMajor: false },
      { ...audit.manifest.replay, requiresRetainedCandles: false },
      { ...audit.manifest.replay, requiresEngineArtifact: false },
      { ...audit.manifest.replay, available: true },
    ]) {
      expect(
        searchAuditResponseSchema.safeParse({ ...audit, manifest: { ...audit.manifest, replay } })
          .success,
      ).toBe(false);
    }
    expect(
      searchAuditResponseSchema.safeParse({
        ...audit,
        manifest: { ...audit.manifest, eventRevision: '4' },
      }).success,
    ).toBe(false);
  });
  it('parses a WebSocket protocol error and rejects unknown codes or fields', () => {
    const error = { type: 'error', code: 'UNSUPPORTED_MESSAGE', message: 'Unsupported message.' };

    expect(searchWsServerEventSchema.parse(error)).toEqual(error);
    expect(searchWsServerEventSchema.safeParse({ ...error, code: 'NOT_A_CODE' }).success).toBe(
      false,
    );
    expect(searchWsServerEventSchema.safeParse({ ...error, detail: 'internal' }).success).toBe(
      false,
    );
  });
});
it.each(['STRATEGY_NAME_TAKEN', 'LIBRARY_LIMIT_REACHED', 'STRATEGY_NOT_FOUND'] as const)(
  'parses the Save Library error code %s',
  (code) => {
    const result = searchErrorResponseSchema.safeParse({
      error: { code, message: 'The Library rejected this save.' },
    });

    expect(result.success).toBe(true);

    if (result.success)
      expect(result.data).toEqual({ error: { code, message: 'The Library rejected this save.' } });
  },
);
