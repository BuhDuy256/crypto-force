# Task 14: Search Wire Contracts

Read this file to learn the steps of Task 14, which defines the strict Search HTTP, WebSocket, job, and bus schemas in `packages/shared`.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/architecture/22-api-endpoints.md` (the headings `Kiểu dữ liệu và snapshot đọc`, `Preflight, Start, Retry và control`, `Leaderboard, candidate và hành động`, `Pagination, lỗi và quyền truy cập`, `Search WebSocket và khôi phục đồng bộ`, `Port queue và bus Search dự kiến`)
- `packages/shared/src/schemas/search.schema.ts`, `packages/shared/src/schemas/backtest.schema.ts` (the schema `createBacktestInputSchema`), `packages/shared/src/types/backtest-ports.ts`, `packages/shared/src/index.ts`
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `C:/Users/Duy/.agents/skills/codebase-design/SKILL.md`

**Files:**

- Create: `packages/shared/src/schemas/search-wire.schema.ts`
- Create: `packages/shared/src/types/search-ports.ts`
- Change: `packages/shared/src/index.ts` (add the exports below)
- Test: `packages/shared/test/search-wire.schema.test.ts`

**Interfaces:**

- Uses: `searchConfigurationSchema`, `searchSeedSchema`, `executableStrategyDefinitionSchema`, `marketPairSchema`, `backtestTimeframeSchema`.
- Produces, in `search-wire.schema.ts`, each export re-exported from `packages/shared/src/index.ts` with its inferred type:
  - Constants: `SEARCH_PAGE_LIMIT_DEFAULT = 25`, `SEARCH_PAGE_LIMIT_MAX = 100`, `SEARCH_CURSOR_MAX_LENGTH = 2048`, `SEARCH_CANDLE_FORMAT = 'cf-search-candles-v1'`.
  - Scalars and enums: `searchDecimalStringSchema` (`/^(0|[1-9][0-9]*)$/`), `searchStatusSchema`, `searchActivitySchema` (nullable), `searchInputStateSchema`, `searchInputModeSchema` (`initial`, `retained_snapshot`, `reload_input`), `searchStopReasonSchema` (`candidates`, `time`, `stagnant_rounds`, `domain_exhausted`, `safety_cap`), `searchCandidateStateSchema`, `searchAttemptStateSchema`, `searchLeaderboardSortSchema` (`score`, `netReturnPercent`, `winRatePercent`, `maxDrawdownPercent`, default `score`), `searchErrorCodeSchema`.
  - Objects: `searchEvaluationContextSchema`, `searchFailureSchema`, `searchVersionsSchema`, `searchCandleIdentitySchema`, `searchProgressSchema`, `searchInputSchema`, `searchCandidateSummarySchema`, `searchCandidateDetailSchema`, `searchSessionSchema`, `searchPageQuerySchema`, `searchPreflightRequestSchema`, `searchPreflightResponseSchema`, `searchStartRequestSchema`, `searchStartResponseSchema`, `searchControlRequestSchema`, `searchRetryRequestSchema`, `searchActiveResponseSchema`, `searchSessionHistoryPageSchema`, `searchLeaderboardPageSchema`, `searchDetailResponseSchema`, `searchCandidateResponseSchema`, `searchRetestResponseSchema`, `searchSaveRequestSchema`, `searchNotificationSchema`, `searchNotificationPageSchema`, `searchAttemptSchema`, `searchAttemptPageSchema`, `searchAuditCandidateSchema`, `searchAuditResponseSchema`, `searchErrorResponseSchema`, `searchWsServerEventSchema`, `searchJobPayloadSchema`, `searchBusEventSchema`.
  - Function: `parseSearchPreflightRequest(input: unknown, createSeed: () => number): SearchPreflightRequest`.
- Produces, in `search-ports.ts`: `SEARCH_COORDINATE_QUEUE_NAME = 'search.coordinate'`, `SEARCH_EVALUATE_QUEUE_NAME = 'search.evaluate'`, `SEARCH_EVENTS_CHANNEL = 'search_events'`, `interface SearchJobQueue { start(): Promise<void>; enqueue(payload: SearchJobPayload): Promise<{ jobId: string }>; stop(): Promise<void> }`, `interface SearchEventBus { publish(event: SearchBusEvent): Promise<void>; subscribe(onEvent: (event: SearchBusEvent) => void): Promise<() => Promise<void>>; close(): Promise<void> }`.

**Schema rules:**

- Every object is `z.strictObject`. IDs use `z.uuid()`. Timestamps use `z.iso.datetime()`.
- Revisions, counters, `activeMs`, `domainSize`, and `excludedCount` use `searchDecimalStringSchema`.
- `searchEvaluationContextSchema` has `pair`, `timeframe`, `from`, `to`, `capitalUsd`, `feePercent`, `slippageBps` with the bounds of `createBacktestInputSchema`, and the same `to > from` refinement.
- `searchSessionSchema` rejects a non-null `activity` unless `status` is `running` or `pausing`.
- `searchCandidateSummarySchema.totalTrades` is a positive integer. `maxDrawdownPercent` is not positive. `sequence` is a positive safe integer.
- `searchErrorResponseSchema` is `{ error: { code, message, currentSession?, preflight?, retryInputMode?, fieldErrors?, retryAfterSeconds? } }`. The codes are the codes in the error table of `22-api-endpoints.md` plus `REQUEST_TOO_LARGE`.
- `searchWsServerEventSchema` is a discriminated union on `type`: `search_changed`, `search_terminal`, `resync_required`, `error`, `heartbeat`.
- `searchJobPayloadSchema` is a discriminated union on `kind`: `coordinate` and `evaluate`, with the fields of the job table in `22-api-endpoints.md`. `attemptNo` is a positive integer.
- `searchBusEventSchema` has `kind` (`changed`, `terminal`), `userId` (non-empty string), `sessionId`, `eventRevision`, `commandRevision`, `eventId` (UUID or null).
- `searchPageQuerySchema` has `limit` (`z.coerce` integer 1 to 100, default 25) and optional `cursor` (string, length 1 to 2048).
- `parseSearchPreflightRequest` copies the input. When `configuration` is an object without the key `seed`, it sets `seed` to `createSeed()`. Then it parses with `searchPreflightRequestSchema` = `{ configuration: searchConfigurationSchema, evaluation: searchEvaluationContextSchema }`.

**STOP when:** Task protocol only.

**Forbidden:** Change `packages/shared/src/schemas/search.schema.ts`. Import from an `apps/*` workspace.

## Delegated contract decisions

The product owner delegated the missing wire decisions on 2026-12-04 after the executor reported a Task protocol STOP.
These decisions complete the shapes for this task.

- `searchFailureSchema` uses `{code: non-empty string, message: non-empty string}`.
  The existing shared Search schema has no domain-code list.
  Reason: preserve the documented string shape without inventing domain codes.
  HTTP error codes still use the explicit error table.
- `searchAuditResponseSchema.manifest` is strict and has these fields:
  `configuration`, `evaluation`, `seed`, `versions`, `candle`, `domainSize`, `excludedCount`,
  `requiredWarmupBars`, `inputState`, `inputMode`, `session`, and `replay`.
  Each field uses its corresponding Search wire schema. `candle` is nullable.
  Reason: use the fields listed in the API design and reuse their existing representations.
- `manifest.session` is the full session snapshot. Its `eventRevision` is the manifest snapshot revision.
  The manifest does not repeat that revision in another field.
  Reason: keep one location for the snapshot revision inside the manifest.
- `manifest.replay` is strict with `nodeMajor: positive safe integer`, `requiresSameNodeMajor: true`,
  `requiresRetainedCandles: true`, and `requiresEngineArtifact: true`.
  `nodeMajor` comes from the reserved source build manifest, not the process that serves a read.
  These fields state replay constraints. They do not state that replay is available.
  Reason: the engine-artifact and Node-version decisions in `phase-5-design.md` require these inputs.
  A loading input can report these constraints before it has candles.
- The test uses direct parse calls for error assertions and omits constant-only assertions.
  Reason: Testware forbids constant-only tests. The ESLint oracle rule also rejects aliases of parsed results.
  The public queue and channel constants remain required exports.
  The seed test checks seed handling through `parseSearchPreflightRequest`, not the default-configuration helper.

- [x] **Step 1: Write the failing test**

Create `packages/shared/test/search-wire.schema.test.ts`. Add a Testware header that names this behavior, the run command of Step 2, and `docs/architecture/22-api-endpoints.md` as the source of expected values. Then add this code:

```ts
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
```

- [x] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/shared test -- test/search-wire.schema.test.ts`
Expected: FAIL. Exit code 1. The failure names a missing export from `../src/index`. Record the first failure line.

- [x] **Step 3: Implement the schemas and ports**

Implement every export in `Interfaces` with the `Schema rules`. Re-export each value and each inferred type from `packages/shared/src/index.ts`. Use the field lists of `22-api-endpoints.md` for the objects that the test does not parse.

- [x] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/shared test -- test/search-wire.schema.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/shared typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint packages/shared/src/schemas/search-wire.schema.ts packages/shared/src/types/search-ports.ts packages/shared/src/index.ts packages/shared/test/search-wire.schema.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check packages/shared/src/schemas/search-wire.schema.ts packages/shared/src/types/search-ports.ts packages/shared/src/index.ts packages/shared/test/search-wire.schema.test.ts`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints. No line names a file in `packages/shared/src/`.

Run: `graphify update .`
Expected: exit code 0.

- [x] **Step 5: Show that the test can fail**

Remove the `activity` refinement from `searchSessionSchema`. Run the Step 4 test command. Expected: exit code 1 in `permits an activity only while the session runs or pauses`. Restore the refinement and run the command again. Expected: exit code 0. Record both results.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-14-search-wire-contracts.md`. State that these tests do not prove server behavior.
