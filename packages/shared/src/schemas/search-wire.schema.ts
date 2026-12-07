import { z } from 'zod';
import { createBacktestInputSchema } from './backtest.schema';
import { executableStrategyDefinitionSchema } from './engine.schema';
import { searchConfigurationSchema, searchSeedSchema } from './search.schema';
import { createStrategyInputSchema, strategyLibraryItemSchema } from './strategy.schema';

export const SEARCH_PAGE_LIMIT_DEFAULT = 25;
export const SEARCH_PAGE_LIMIT_MAX = 100;
export const SEARCH_CURSOR_MAX_LENGTH = 2048;
export const SEARCH_CANDLE_FORMAT = 'cf-search-candles-v1';

const textSchema = z.string().min(1);
const timestampSchema = z.iso.datetime();
const countSchema = z.number().int().nonnegative();
const sequenceSchema = z.number().int().positive();
const retryInputModeSchema = z.enum(['retained_snapshot', 'reload_input']);
const terminalStatusSchema = z.enum(['completed', 'stopped', 'failed']);

export const searchDecimalStringSchema = z.string().regex(/^(0|[1-9][0-9]*)$/);
export const searchStatusSchema = z.enum([
  'running',
  'pausing',
  'paused',
  'completed',
  'stopped',
  'failed',
]);
export const searchActivitySchema = z
  .enum(['loading_input', 'waiting_for_capacity', 'recovering'])
  .nullable();
export const searchInputStateSchema = z.enum(['loading', 'ready', 'failed']);
export const searchInputModeSchema = z.enum(['initial', 'retained_snapshot', 'reload_input']);
export const searchStopReasonSchema = z.enum([
  'candidates',
  'time',
  'stagnant_rounds',
  'domain_exhausted',
  'safety_cap',
]);
export const searchCandidateStateSchema = z.enum([
  'pending',
  'completed',
  'accepted_success',
  'accepted_failure',
  'discarded',
]);
export const searchAttemptStateSchema = z.enum([
  'pending',
  'running',
  'completed',
  'superseded',
  'cancelled',
]);
export const searchLeaderboardSortSchema = z
  .enum(['score', 'netReturnPercent', 'winRatePercent', 'maxDrawdownPercent'])
  .default('score');
export const searchErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'INVALID_CURSOR',
  'UNAUTHENTICATED',
  'SEARCH_UNAVAILABLE',
  'ACTIVE_SESSION_EXISTS',
  'STALE_COMMAND',
  'SNAPSHOT_CHANGED',
  'PREFLIGHT_CHANGED',
  'OPERATION_KEY_REUSED',
  'RETRY_INPUT_MODE_MISMATCH',
  'REPLAY_UNAVAILABLE',
  'CANDIDATE_NOT_READY',
  'INPUT_NOT_READY',
  'RATE_LIMITED',
  'SEARCH_TEMPORARILY_UNAVAILABLE',
  'INTERNAL_ERROR',
  'REQUEST_TOO_LARGE',
  'STRATEGY_NAME_TAKEN',
  'LIBRARY_LIMIT_REACHED',
  'STRATEGY_NOT_FOUND',
]);

export const searchEvaluationContextSchema = z
  .strictObject({
    pair: createBacktestInputSchema.shape.pair,
    timeframe: createBacktestInputSchema.shape.timeframe,
    from: createBacktestInputSchema.shape.from,
    to: createBacktestInputSchema.shape.to,
    capitalUsd: createBacktestInputSchema.shape.capitalUsd,
    feePercent: createBacktestInputSchema.shape.feePercent,
    slippageBps: createBacktestInputSchema.shape.slippageBps,
  })
  .refine((value) => value.to > value.from, {
    path: ['to'],
    message: 'End date must be after the start date.',
  });
export const searchFailureSchema = z.strictObject({ code: textSchema, message: textSchema });
export const searchVersionsSchema = z.strictObject({
  generatorId: textSchema,
  generatorVersion: textSchema,
  strategyVersions: z.record(textSchema, textSchema),
  engineVersion: textSchema,
  scoreVersion: textSchema,
  buildDigest: textSchema,
});
export const searchCandleIdentitySchema = z.strictObject({
  digest: textSchema,
  format: z.literal(SEARCH_CANDLE_FORMAT),
  count: countSchema,
  warmupCount: countSchema,
  firstOpenTimeMs: countSchema,
  lastOpenTimeMs: countSchema,
});

const searchRunningCandidateSchema = z.strictObject({
  id: z.uuid(),
  sequence: sequenceSchema,
  name: textSchema,
});

export const searchProgressSchema = z.strictObject({
  emitted: searchDecimalStringSchema,
  acceptedSequence: searchDecimalStringSchema,
  evaluated: searchDecimalStringSchema,
  failed: searchDecimalStringSchema,
  reserved: searchDecimalStringSchema,
  rounds: searchDecimalStringSchema,
  roundAdmitted: searchDecimalStringSchema,
  roundApplied: searchDecimalStringSchema,
  stagnantRounds: searchDecimalStringSchema,
  activeMs: searchDecimalStringSchema,
  avgJobDurationMs: z.number().nonnegative().nullable().default(null),
  runningCandidates: z.array(searchRunningCandidateSchema).default([]),
  asOf: timestampSchema,
});
export const searchInputSchema = z.strictObject({
  state: searchInputStateSchema,
  mode: searchInputModeSchema,
  snapshotId: z.uuid(),
  domainSize: searchDecimalStringSchema,
  excludedCount: searchDecimalStringSchema,
  requiredWarmupBars: countSchema,
  versions: searchVersionsSchema,
  candle: searchCandleIdentitySchema.nullable(),
});
export const searchCandidateSummarySchema = z.strictObject({
  id: z.uuid(),
  sessionId: z.uuid(),
  sequence: sequenceSchema,
  name: textSchema,
  score: z.number(),
  netReturnPercent: z.number(),
  maxDrawdownPercent: z.number().nonpositive(),
  winRatePercent: z.number().nonnegative(),
  profitFactor: z.number().nullable().default(null),
  sharpeRatio: z.number().nullable().default(null),
  totalTrades: z.number().int().positive(),
  fewTrades: z.boolean(),
});
const candidateMetricsSchema = searchCandidateSummarySchema.extend({
  totalTrades: z.number().int().nonnegative(),
});

export const searchCandidateDetailSchema = z.strictObject({
  id: z.uuid(),
  sessionId: z.uuid(),
  sequence: sequenceSchema,
  identity: textSchema,
  definition: executableStrategyDefinitionSchema,
  state: searchCandidateStateSchema,
  metrics: candidateMetricsSchema.nullable(),
  failure: searchFailureSchema.nullable(),
  acceptedAt: timestampSchema.nullable(),
  inTopK: z.boolean(),
  eventRevision: searchDecimalStringSchema,
  expiresAt: timestampSchema.nullable(),
});
export const searchSessionSchema = z
  .strictObject({
    id: z.uuid(),
    retryOfSessionId: z.uuid().nullable(),
    status: searchStatusSchema,
    activity: searchActivitySchema,
    commandRevision: searchDecimalStringSchema,
    eventRevision: searchDecimalStringSchema,
    configuration: searchConfigurationSchema,
    evaluation: searchEvaluationContextSchema,
    input: searchInputSchema,
    progress: searchProgressSchema,
    best: searchCandidateSummarySchema.nullable(),
    stopReasons: z.array(searchStopReasonSchema),
    failure: searchFailureSchema.nullable(),
    retryInputMode: retryInputModeSchema.nullable(),
    createdAt: timestampSchema,
    endedAt: timestampSchema.nullable(),
    expiresAt: timestampSchema.nullable(),
    pausedExpiresAt: timestampSchema.nullable(),
  })
  .refine(
    (value) => value.activity === null || value.status === 'running' || value.status === 'pausing',
    {
      path: ['activity'],
      message: 'Activity requires a running or pausing session.',
    },
  );
export const searchPageQuerySchema = z.strictObject({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(SEARCH_PAGE_LIMIT_MAX)
    .default(SEARCH_PAGE_LIMIT_DEFAULT),
  cursor: z.string().min(1).max(SEARCH_CURSOR_MAX_LENGTH).optional(),
});
export const searchPreflightRequestSchema = z.strictObject({
  configuration: searchConfigurationSchema,
  evaluation: searchEvaluationContextSchema,
});
export const searchPreflightResponseSchema = z.strictObject({
  ...searchPreflightRequestSchema.shape,
  domainSize: searchDecimalStringSchema,
  excludedCount: searchDecimalStringSchema,
  requiredWarmupBars: countSchema,
  versions: searchVersionsSchema,
  preflightDigest: textSchema,
});
export const searchStartRequestSchema = z.strictObject({
  ...searchPreflightRequestSchema.shape,
  preflightDigest: textSchema,
});
export const searchStartResponseSchema = z.strictObject({
  session: searchSessionSchema,
  operationKey: z.uuid(),
  replayed: z.boolean(),
});
export const searchControlRequestSchema = z.strictObject({
  expectedCommandRevision: searchDecimalStringSchema,
});
export const searchRetryRequestSchema = z.strictObject({
  ...searchControlRequestSchema.shape,
  inputMode: retryInputModeSchema,
});
export const searchActiveResponseSchema = z.strictObject({
  session: searchSessionSchema.nullable(),
  asOf: timestampSchema,
});
const pageShape = {
  nextCursor: z.string().min(1).max(SEARCH_CURSOR_MAX_LENGTH).nullable(),
  asOf: timestampSchema,
};
const sessionPageShape = {
  ...pageShape,
  sessionId: z.uuid(),
  eventRevision: searchDecimalStringSchema,
};

export const searchSessionHistoryPageSchema = z.strictObject({
  ...pageShape,
  items: z.array(searchSessionSchema),
});
export const searchLeaderboardPageSchema = z.strictObject({
  ...sessionPageShape,
  items: z.array(searchCandidateSummarySchema),
  topK: searchConfigurationSchema.shape.topK,
  sort: searchLeaderboardSortSchema,
});
export const searchDetailResponseSchema = z.strictObject({
  session: searchSessionSchema,
  leaderboard: searchLeaderboardPageSchema,
  candidate: searchCandidateDetailSchema.nullable(),
  asOf: timestampSchema,
});
export const searchCandidateResponseSchema = z.strictObject({
  candidate: searchCandidateDetailSchema,
  eventRevision: searchDecimalStringSchema,
  asOf: timestampSchema,
});
export const searchRetestResponseSchema = z.strictObject({
  sourceSessionId: z.uuid(),
  sourceCandidateId: z.uuid(),
  strategyName: textSchema,
  rules: z.array(textSchema),
  libraryMatch: z
    .strictObject({ strategyId: z.uuid(), version: strategyLibraryItemSchema.shape.version })
    .nullable(),
  definition: executableStrategyDefinitionSchema,
  evaluation: searchEvaluationContextSchema,
  versions: searchVersionsSchema,
  candleDigest: textSchema,
  warningCode: z.literal('SEARCH_RANGE_OVERLAP'),
});
export const searchSaveRequestSchema = z.strictObject({
  name: createStrategyInputSchema.shape.name,
});
export const searchNotificationSchema = z.strictObject({
  eventId: z.uuid(),
  sessionId: z.uuid(),
  terminalStatus: terminalStatusSchema,
  eventRevision: searchDecimalStringSchema,
  createdAt: timestampSchema,
  readAt: timestampSchema.nullable(),
  href: z.string().regex(/^\/discovery(?:\?|$)/),
});
export const searchNotificationPageSchema = z.strictObject({
  ...pageShape,
  items: z.array(searchNotificationSchema),
});
export const searchAttemptSchema = z.strictObject({
  attemptNo: z.number().int().positive(),
  state: searchAttemptStateSchema,
  retryKind: z.enum(['candidate', 'infrastructure']).nullable(),
  retryAt: timestampSchema.nullable(),
  startedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  outcome: z.enum(['success', 'transient_failure', 'final_failure']).nullable(),
  failure: searchFailureSchema.nullable(),
});
export const searchAttemptPageSchema = z.strictObject({
  ...sessionPageShape,
  items: z.array(searchAttemptSchema),
});
export const searchAuditCandidateSchema = z.strictObject({
  id: z.uuid(),
  sequence: sequenceSchema,
  identity: textSchema,
  definition: executableStrategyDefinitionSchema,
  state: searchCandidateStateSchema,
  metrics: candidateMetricsSchema.nullable(),
  failure: searchFailureSchema.nullable(),
  attempts: searchAttemptPageSchema,
});
export const searchAuditResponseSchema = z.strictObject({
  manifest: z.strictObject({
    configuration: searchConfigurationSchema,
    evaluation: searchEvaluationContextSchema,
    seed: searchSeedSchema,
    versions: searchVersionsSchema,
    candle: searchCandleIdentitySchema.nullable(),
    domainSize: searchDecimalStringSchema,
    excludedCount: searchDecimalStringSchema,
    requiredWarmupBars: countSchema,
    inputState: searchInputStateSchema,
    inputMode: searchInputModeSchema,
    session: searchSessionSchema,
    replay: z.strictObject({
      nodeMajor: z.number().int().positive(),
      requiresSameNodeMajor: z.literal(true),
      requiresRetainedCandles: z.literal(true),
      requiresEngineArtifact: z.literal(true),
    }),
  }),
  candidates: z.strictObject({ ...sessionPageShape, items: z.array(searchAuditCandidateSchema) }),
});
export const searchErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: searchErrorCodeSchema,
    message: textSchema,
    currentSession: searchSessionSchema.optional(),
    preflight: searchPreflightResponseSchema.optional(),
    retryInputMode: retryInputModeSchema.optional(),
    fieldErrors: z
      .array(z.strictObject({ path: z.array(z.string()), code: textSchema, message: textSchema }))
      .optional(),
    retryAfterSeconds: countSchema.optional(),
  }),
});
export const searchWsServerEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('search_changed'),
    sessionId: z.uuid(),
    eventRevision: searchDecimalStringSchema,
    commandRevision: searchDecimalStringSchema,
    occurredAt: timestampSchema,
  }),
  z.strictObject({
    type: z.literal('search_terminal'),
    eventId: z.uuid(),
    sessionId: z.uuid(),
    eventRevision: searchDecimalStringSchema,
    commandRevision: searchDecimalStringSchema,
    terminalStatus: terminalStatusSchema,
    occurredAt: timestampSchema,
  }),
  z.strictObject({ type: z.literal('resync_required'), occurredAt: timestampSchema }),
  z.strictObject({
    type: z.literal('error'),
    code: z.enum(['CONNECTION_LIMIT_EXCEEDED', 'UNSUPPORTED_MESSAGE', 'RATE_LIMITED']),
    message: textSchema,
  }),
  z.strictObject({ type: z.literal('heartbeat'), serverTime: timestampSchema }),
]);
const jobShape = {
  dispatchId: z.uuid(),
  sessionId: z.uuid(),
  userId: textSchema,
  coordinatorEpoch: searchDecimalStringSchema,
  enqueuedAt: timestampSchema,
};

export const searchJobPayloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('coordinate'), ...jobShape }),
  z.strictObject({
    kind: z.literal('evaluate'),
    ...jobShape,
    candidateId: z.uuid(),
    attemptNo: z.number().int().positive(),
    attemptToken: z.uuid(),
  }),
]);
export const searchBusEventSchema = z.strictObject({
  kind: z.enum(['changed', 'terminal']),
  userId: textSchema,
  sessionId: z.uuid(),
  eventRevision: searchDecimalStringSchema,
  commandRevision: searchDecimalStringSchema,
  eventId: z.uuid().nullable(),
});

export function parseSearchPreflightRequest(
  input: unknown,
  createSeed: () => number,
): SearchPreflightRequest {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return searchPreflightRequestSchema.parse(input);
  }
  const copy = { ...input };

  if (
    'configuration' in copy &&
    typeof copy.configuration === 'object' &&
    copy.configuration !== null &&
    !Array.isArray(copy.configuration) &&
    !('seed' in copy.configuration)
  ) {
    copy.configuration = { ...copy.configuration, seed: createSeed() };
  }

  return searchPreflightRequestSchema.parse(copy);
}

export type SearchDecimalString = z.infer<typeof searchDecimalStringSchema>;
export type SearchStatus = z.infer<typeof searchStatusSchema>;
export type SearchActivity = z.infer<typeof searchActivitySchema>;
export type SearchInputState = z.infer<typeof searchInputStateSchema>;
export type SearchInputMode = z.infer<typeof searchInputModeSchema>;
export type SearchStopReason = z.infer<typeof searchStopReasonSchema>;
export type SearchCandidateState = z.infer<typeof searchCandidateStateSchema>;
export type SearchAttemptState = z.infer<typeof searchAttemptStateSchema>;
export type SearchLeaderboardSort = z.infer<typeof searchLeaderboardSortSchema>;
export type SearchErrorCode = z.infer<typeof searchErrorCodeSchema>;
export type SearchEvaluationContext = z.infer<typeof searchEvaluationContextSchema>;
export type SearchFailure = z.infer<typeof searchFailureSchema>;
export type SearchVersions = z.infer<typeof searchVersionsSchema>;
export type SearchCandleIdentity = z.infer<typeof searchCandleIdentitySchema>;
export type SearchRunningCandidate = z.infer<typeof searchRunningCandidateSchema>;
export type SearchProgress = z.infer<typeof searchProgressSchema>;
export type SearchInput = z.infer<typeof searchInputSchema>;
export type SearchCandidateSummary = z.infer<typeof searchCandidateSummarySchema>;
export type SearchCandidateDetail = z.infer<typeof searchCandidateDetailSchema>;
export type SearchSession = z.infer<typeof searchSessionSchema>;
export type SearchPageQuery = z.infer<typeof searchPageQuerySchema>;
export type SearchPreflightRequest = z.infer<typeof searchPreflightRequestSchema>;
export type SearchPreflightResponse = z.infer<typeof searchPreflightResponseSchema>;
export type SearchStartRequest = z.infer<typeof searchStartRequestSchema>;
export type SearchStartResponse = z.infer<typeof searchStartResponseSchema>;
export type SearchControlRequest = z.infer<typeof searchControlRequestSchema>;
export type SearchRetryRequest = z.infer<typeof searchRetryRequestSchema>;
export type SearchActiveResponse = z.infer<typeof searchActiveResponseSchema>;
export type SearchSessionHistoryPage = z.infer<typeof searchSessionHistoryPageSchema>;
export type SearchLeaderboardPage = z.infer<typeof searchLeaderboardPageSchema>;
export type SearchDetailResponse = z.infer<typeof searchDetailResponseSchema>;
export type SearchCandidateResponse = z.infer<typeof searchCandidateResponseSchema>;
export type SearchRetestResponse = z.infer<typeof searchRetestResponseSchema>;
export type SearchSaveRequest = z.infer<typeof searchSaveRequestSchema>;
export type SearchNotification = z.infer<typeof searchNotificationSchema>;
export type SearchNotificationPage = z.infer<typeof searchNotificationPageSchema>;
export type SearchAttempt = z.infer<typeof searchAttemptSchema>;
export type SearchAttemptPage = z.infer<typeof searchAttemptPageSchema>;
export type SearchAuditCandidate = z.infer<typeof searchAuditCandidateSchema>;
export type SearchAuditResponse = z.infer<typeof searchAuditResponseSchema>;
export type SearchErrorResponse = z.infer<typeof searchErrorResponseSchema>;
export type SearchWsServerEvent = z.infer<typeof searchWsServerEventSchema>;
export type SearchJobPayload = z.infer<typeof searchJobPayloadSchema>;
export type SearchBusEvent = z.infer<typeof searchBusEventSchema>;
