// Behaviour of the Strategy and Composite service: the per-account preview and backtest rate
// limits, AI strategy extraction via `StrategyAiExtractor`, the URL import boundary and shared
// 60-second deadline, `canSave` blocking checks, structured `strategy.preview_ai` logging without
// leaking prompt or HTML text, composite weight normalization and naming, and mapping of
// repository, fetch, and extractor errors to the HTTP contract. The rate-limit service runs on the
// real PostgreSQL test database that `apps/api/test/global-setup.ts` rebuilds from
// `apps/api/drizzle/`; every other collaborator is a fake passed through the factory parameters.
// The repository fakes do not model the unique name index, the 200-item capacity, or the row lock;
// the rate-limit test uses the real repository for the atomic window.
//
// How these tests run: `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts`.
// Expected values come from
// `docs/build/feat/strategy-backtest/implementation/plan/task-28-strategy-and-rate-limit-services.md`,
// `docs/build/feat/strategy-backtest/implementation/plan/task-38-strategy-service-river-ai-wiring.md`,
// the error table in `docs/architecture/22-api-endpoints.md`, ADR-021 in
// `docs/architecture/30-decisions.md`, the rate-limit decision in
// `docs/architecture/23-security.md`, and BT-66, SE-37 to SE-42, SE-69, and SE-99, SE-100 in
// `docs/UCs/backtest.md` and `docs/UCs/strategy-engine.md`.
//
// Each test failed on a product mutant before the change was accepted: MAX_REQUESTS 10 -> 11, a
// preview key without the `api:` prefix, and a reset branch that never resets broke the rate-limit
// test; URL_NOT_PUBLIC 400 -> 422, PREVIEW_UNREADABLE_PAGE 422 -> 500, and
// PREVIEW_INVALID_RESPONSE 502 -> 500 broke the error-mapping test; passing `previewTimeoutMs`
// instead of `remainingMs` and disabling `remainingMs <= 0` broke the URL budget test; forcing
// `canSave = true` broke the missing-entry/missing-exit test; renaming `strategy.preview_ai` to
// `strategy.preview` broke the prompt preview log test; a no-op weight normalizer and no name
// retry broke the composite tests; STRATEGY_CONFLICT 409 -> 410 and a missing kind guard broke the
// repository error-mapping test; and a null summary, an ASCII minus, or a first-run lookup broke
// the list test. For the default AI extractor double (`createStrategyAiExtractorStub`), rejecting
// with `PREVIEW_PROVIDER_UNAVAILABLE` broke `allows ten preview calls, rejects the eleventh, and
// resets the window`. Results are in
// `docs/build/feat/strategy-backtest/implementation/reports/task-28-strategy-and-rate-limit-services.md`
// and
// `docs/build/feat/strategy-backtest/implementation/reports/task-38-strategy-service-river-ai-wiring.md`.
import { randomUUID } from 'node:crypto';
import type {
  CompositeInput,
  CreateStrategyInput,
  ExecutableStrategyDefinition,
  StrategyPreviewRequest,
  UpdateStrategyInput,
} from '@crypto-force/shared';
import { pino, type Logger } from 'pino';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
import { RiverExtractorError } from '../../src/providers/strategy/river-strategy-extractor';
import {
  SafeUrlFetchError,
  type SafeUrlFetcher,
} from '../../src/providers/strategy/safe-url-fetcher';
import type {
  BacktestRepository,
  BacktestRunRow,
} from '../../src/repositories/backtest.repository';
import { createRateLimitRepository } from '../../src/repositories/rate-limit.repository';
import {
  StrategyRepositoryError,
  type CreateStrategyRowInput,
  type StrategyRecord,
  type StrategyRepository,
} from '../../src/repositories/strategy.repository';
import { createRateLimitService, RateLimitError } from '../../src/services/rate-limit.service';
import {
  createStrategyService,
  type StrategyAiExtractor,
} from '../../src/services/strategy.service';
import { getTestDatabaseUrl } from '../test-database';

type StrategyAiExtractionOutput = Awaited<ReturnType<StrategyAiExtractor['extract']>>;

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const silentLogger = pino({ level: 'silent' });

interface CapturedLogRecord {
  level: number;
  msg: string;
  [key: string]: unknown;
}

function createCapturingLogger(): { logger: Logger; records: CapturedLogRecord[] } {
  const records: CapturedLogRecord[] = [];
  const logger = pino(
    { level: 'trace' },
    {
      write(line: string) {
        records.push(JSON.parse(line) as CapturedLogRecord);
      },
    },
  );

  return { logger, records };
}

const sampleRuleSetDefinition: ExecutableStrategyDefinition = {
  kind: 'rule_set',
  entryLong: {
    op: 'and',
    conditions: [
      { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 30 },
      { kind: 'price_ma', maType: 'ema', period: 50, operator: 'above' },
    ],
  },
  entryShort: null,
  exitLong: {
    op: 'or',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 70 }],
  },
  exitShort: null,
  allowShort: false,
  stopLossPercent: 2,
  takeProfitPercent: 5,
};

function makeExtractionOutput(
  overrides: Partial<StrategyAiExtractionOutput> = {},
  resultOverrides: Partial<StrategyAiExtractionOutput['result']> = {},
): StrategyAiExtractionOutput {
  return {
    result: {
      hasStrategy: true,
      definition: sampleRuleSetDefinition,
      longRules: ['LONG when RSI(14) is below 30', 'LONG when close is above EMA(50)'],
      shortRules: [],
      exitRules: ['Exit LONG when RSI(14) is above 70'],
      riskSummary: 'Stop loss 2% · take profit 5%',
      timeframe: '4h',
      timeframeAssumed: false,
      pairs: 'BTCUSDT',
      pairsAssumed: true,
      assumptions: ['No pair specified, so BTCUSDT is assumed.'],
      notConverted: ['MACD histogram turns positive'],
      suggestedName: 'RSI_EMA50_4H_LONG',
      suggestedTags: [
        'RSI',
        'rsi',
        'EMA',
        'Long',
        'Momentum',
        'Spot',
        'TagLongerThanTwentyFourCharacters',
      ],
      missingEntry: false,
      missingExit: false,
      ...resultOverrides,
    },
    model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    promptVersion: 'strategy-extract-v1',
    durationMs: 420,
    tokenUsage: {
      promptTokens: 1200,
      completionTokens: 250,
      totalTokens: 1450,
    },
    retried: false,
    ...overrides,
  };
}

function createStrategyAiExtractorStub(
  extract: StrategyAiExtractor['extract'] = () => Promise.resolve(makeExtractionOutput()),
): StrategyAiExtractor {
  return { extract };
}

afterEach(async () => {
  await db.execute("delete from rate_limit where key like 'api:%'");
});

afterAll(async () => {
  await pool.end();
});

function makeRecord(overrides: Partial<StrategyRecord> = {}): StrategyRecord {
  return {
    id: randomUUID(),
    userId: 'user-1',
    kind: 'strategy',
    name: 'Momentum',
    source: 'Written by you',
    tags: ['momentum'],
    currentVersion: '1.0.0',
    revision: 1,
    isSignalSource: false,
    deletedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    inputMode: 'prompt',
    prompt: 'LONG when RSI(14) is below 30',
    url: null,
    rules: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
    executableDefinition: {
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
    blocks: null,
    voteMethod: null,
    weights: null,
    ...overrides,
  };
}

function makeRunRow(overrides: Partial<BacktestRunRow> = {}): BacktestRunRow {
  return {
    id: randomUUID(),
    userId: 'user-1',
    runNumber: 1,
    origin: 'manual',
    status: 'completed',
    progressPercent: 100,
    strategyId: null,
    strategyOrigin: 'library',
    strategyNameSnapshot: 'Momentum',
    strategyVersionSnapshot: '1.0.0',
    strategyKindSnapshot: 'strategy',
    rulesSnapshot: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
    executableDefinitionSnapshot: null,
    engineVersion: '1.0.0',
    pair: 'BTCUSDT',
    timeframe: '1h',
    fromDate: '2026-01-01',
    toDate: '2026-02-01',
    capitalUsd: '100',
    feePercent: '0.08',
    slippageBps: 5,
    candleFirstTime: null,
    candleLastTime: null,
    candleCount: null,
    missingCandleCount: null,
    netReturnUsd: null,
    netReturnPercent: '8.42',
    maxDrawdownUsd: null,
    maxDrawdownPercent: '-3.03',
    winRatePercent: null,
    winningTrades: null,
    totalTrades: null,
    score: null,
    profitFactor: null,
    sharpeRatio: null,
    grossPnlUsd: null,
    totalFeeUsd: null,
    totalSlippageUsd: null,
    netPnlUsd: null,
    buyAndHoldPercent: null,
    failureCode: null,
    failureReason: null,
    cancelRequestedAt: null,
    lastHeartbeatAt: null,
    startedAt: new Date('2026-03-01T00:00:00.000Z'),
    endedAt: new Date('2026-03-01T00:01:00.000Z'),
    ...overrides,
  };
}

function nameTakenError(): StrategyRepositoryError {
  return new StrategyRepositoryError('STRATEGY_NAME_TAKEN', 'That name is already used.');
}

function createStrategyRepositoryStub(
  overrides: Partial<StrategyRepository> = {},
): StrategyRepository {
  const notUsed = () => Promise.reject(new Error('Not expected in this test.'));

  return {
    listByUser: notUsed,
    findByIdForUser: notUsed,
    createWithLimitLock: notUsed,
    updateVersionWithOptimisticLock: notUsed,
    renameWithOptimisticLock: notUsed,
    duplicateWithLimitLock: notUsed,
    softDelete: notUsed,
    restoreWithinWindow: notUsed,
    setSignalSource: notUsed,
    clearSignalSource: notUsed,
    purgeExpiredDeleted: notUsed,
    ...overrides,
  };
}

function createBacktestRepositoryStub(
  overrides: Partial<BacktestRepository> = {},
): BacktestRepository {
  const notUsed = () => Promise.reject(new Error('Not expected in this test.'));

  return {
    createRunningRun: notUsed,
    findActiveByUser: notUsed,
    listByUser: notUsed,
    findDetailByIdForUser: notUsed,
    listTradesPage: notUsed,
    requestCancel: notUsed,
    clearCancelRequest: notUsed,
    markEnqueueFailed: notUsed,
    findByIdForUser: notUsed,
    ...overrides,
  };
}

function createSafeUrlFetcherStub(fetchText: SafeUrlFetcher['fetchText']): SafeUrlFetcher {
  return { fetchText };
}

function createService({
  strategyRepository = createStrategyRepositoryStub(),
  backtestRepository = createBacktestRepositoryStub(),
  safeUrlFetcher = createSafeUrlFetcherStub((url) =>
    Promise.resolve({
      finalUrl: url,
      text: 'LONG when RSI(14) is below 30. SHORT when RSI(14) is above 70.',
    }),
  ),
  strategyAiExtractor = createStrategyAiExtractorStub(),
  previewTimeoutMs,
  now = () => Date.UTC(2026, 0, 1),
  logger = silentLogger,
}: {
  strategyRepository?: StrategyRepository;
  backtestRepository?: BacktestRepository;
  safeUrlFetcher?: SafeUrlFetcher;
  strategyAiExtractor?: StrategyAiExtractor;
  previewTimeoutMs?: number;
  now?: () => number;
  logger?: Logger;
} = {}) {
  return createStrategyService({
    strategyRepository,
    backtestRepository,
    safeUrlFetcher,
    strategyAiExtractor,
    rateLimitService: createRateLimitService({
      repository: createRateLimitRepository(db),
      now,
    }),
    logger,
    ...(previewTimeoutMs === undefined ? {} : { previewTimeoutMs }),
    now,
  });
}

const promptRequest: StrategyPreviewRequest = {
  inputMode: 'prompt',
  prompt: 'LONG when RSI(14) is below 30. SHORT when RSI(14) is above 70. Stop loss 2%.',
};

const createInput: CreateStrategyInput = {
  name: 'Momentum',
  inputMode: 'prompt',
  prompt: 'LONG when RSI(14) is below 30',
  url: null,
  tags: ['momentum'],
  includeShortExample: true,
  rules: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
  executableDefinition: {
    kind: 'rsi',
    period: 14,
    oversold: 30,
    overbought: 70,
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
};

const updateInput: UpdateStrategyInput = {
  ...createInput,
  expectedRevision: 1,
};

const compositeInput: CompositeInput = {
  blocks: ['MA', 'RSI'],
  voteMethod: 'weighted',
  weights: [1, 1],
};

describe('Strategy service', () => {
  it('allows ten preview calls, rejects the eleventh, and resets the window', async () => {
    let nowMs = Date.UTC(2026, 0, 1);
    const service = createService({ now: () => nowMs });
    const userId = `rate-limit-user-${randomUUID()}`;

    for (let call = 0; call < 10; call += 1) {
      await service.preview(userId, promptRequest);
    }

    const error = await service.preview(userId, promptRequest).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
    expect(error).toBeInstanceOf(RateLimitError);

    if (!(error instanceof RateLimitError)) throw error;
    expect(error.retryAfterSec).toBeGreaterThan(0);

    await expect(
      service.preview(`other-rate-limit-user-${randomUUID()}`, promptRequest),
    ).resolves.toMatchObject({ inputMode: 'prompt' });

    nowMs += 60_000;
    await expect(service.preview(userId, promptRequest)).resolves.toMatchObject({
      inputMode: 'prompt',
    });

    const rateLimits = createRateLimitService({
      repository: createRateLimitRepository(db),
      now: () => nowMs,
    });

    await rateLimits.assertWithinLimit('backtest', userId);
    const stored = await pool.query<{ key: string }>(
      'select key from rate_limit where key like $1 order by key',
      [`api:%:${userId}`],
    );

    expect(stored.rows.map((row) => row.key)).toEqual([
      `api:backtest:${userId}`,
      `api:preview:${userId}`,
    ]);
  });

  it('extracts a prompt preview through strategyAiExtractor with rule_set metadata and normalized tags', async () => {
    const received: {
      input: Parameters<StrategyAiExtractor['extract']>[0];
      options: Parameters<StrategyAiExtractor['extract']>[1];
    }[] = [];
    const { logger, records } = createCapturingLogger();
    const promptText = 'SECRET_PROMPT_MARKER Buy on 4h when RSI(14) < 30 and close > EMA(50).';
    const userId = `prompt-ai-user-${randomUUID()}`;
    const service = createService({
      strategyAiExtractor: createStrategyAiExtractorStub((input, options) => {
        received.push({ input, options });

        return Promise.resolve(
          makeExtractionOutput(
            {},
            {
              suggestedTags: [
                'RSI',
                'rsi',
                'EMA',
                'Long',
                'VeryLongTagNameThatExceedsTwentyFourCharacters',
                'FifthTag',
                'SixthIgnoredTag',
              ],
            },
          ),
        );
      }),
      logger,
    });

    const preview = await service.preview(userId, {
      inputMode: 'prompt',
      prompt: promptText,
    });

    expect(received).toHaveLength(1);
    expect(received[0]?.input).toEqual({ inputMode: 'prompt', text: promptText });
    expect(received[0]?.options?.timeoutMs).toBe(60_000);
    expect(preview).toMatchObject({
      inputMode: 'prompt',
      source: 'Written by you',
      longRules: ['LONG when RSI(14) is below 30', 'LONG when close is above EMA(50)'],
      hasShortExample: false,
      shortRuleText: '',
      exitSummary: 'Exit LONG when RSI(14) is above 70',
      rules: [
        'LONG when RSI(14) is below 30',
        'LONG when close is above EMA(50)',
        'Exit LONG when RSI(14) is above 70',
      ],
      riskSummary: 'Stop loss 2% · take profit 5%',
      assumedTimeframe: '4h',
      timeframeAssumed: false,
      assumedPairs: 'BTCUSDT',
      pairsAssumed: true,
      assumptions: ['No pair specified, so BTCUSDT is assumed.'],
      notConverted: ['MACD histogram turns positive'],
      canSave: true,
      suggestedName: 'RSI_EMA50_4H_LONG',
      suggestedTags: ['RSI', 'EMA', 'Long', 'VeryLongTagNameThatExcee', 'FifthTag'],
    });
    expect(JSON.parse(preview.definitionJson)).toEqual(sampleRuleSetDefinition);
    expect(preview.checks.map((check) => ({ title: check.title, passed: check.passed }))).toEqual([
      { title: 'Entry rule', passed: true },
      { title: 'Exit rule', passed: true },
      { title: 'Indicators', passed: true },
    ]);
    expect(preview.checks.every((check) => check.detail.length > 0)).toBe(true);

    const aiLogs = records.filter((entry) => entry.event === 'strategy.preview_ai');

    expect(aiLogs).toHaveLength(1);
    expect(aiLogs[0]).toMatchObject({
      event: 'strategy.preview_ai',
      userId,
      inputMode: 'prompt',
      model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      promptVersion: 'strategy-extract-v1',
      durationMs: 420,
      tokenUsage: { promptTokens: 1200, completionTokens: 250, totalTokens: 1450 },
      strategyKind: 'rule_set',
      notConvertedCount: 1,
      outcome: 'ok',
    });
    expect(JSON.stringify(records)).not.toContain('SECRET_PROMPT_MARKER');
  });

  it('passes remaining 60-second budget from URL fetch to extractor and throws 504 when budget expires', async () => {
    const url = 'https://example.com/strategy';
    const requestedUrls: string[] = [];
    const extractorCalls: {
      input: Parameters<StrategyAiExtractor['extract']>[0];
      options: Parameters<StrategyAiExtractor['extract']>[1];
    }[] = [];
    let nowMs = Date.UTC(2026, 0, 1);
    const { logger, records } = createCapturingLogger();
    const service = createService({
      safeUrlFetcher: createSafeUrlFetcherStub((value) => {
        requestedUrls.push(value);
        nowMs += 12_500;

        return Promise.resolve({
          finalUrl: value,
          text: '<style>body{color:red}</style><script>alert(1)</script><p>SECRET_HTML_MARKER Buy on RSI(14) &amp; EMA(50).</p>',
        });
      }),
      strategyAiExtractor: createStrategyAiExtractorStub((input, options) => {
        extractorCalls.push({ input, options });

        return Promise.resolve(makeExtractionOutput());
      }),
      now: () => nowMs,
      logger,
    });

    const preview = await service.preview(`url-budget-user-${randomUUID()}`, {
      inputMode: 'url',
      url,
    });

    expect(requestedUrls).toEqual([url]);
    expect(extractorCalls).toHaveLength(1);
    expect(extractorCalls[0]?.input).toEqual({
      inputMode: 'url',
      text: 'SECRET_HTML_MARKER Buy on RSI(14) & EMA(50).',
    });
    expect(extractorCalls[0]?.options?.timeoutMs).toBe(47_500);
    expect(preview.source).toBe('Imported from a link');
    expect(JSON.stringify(records)).not.toContain('SECRET_HTML_MARKER');

    let exhaustedNowMs = Date.UTC(2026, 0, 1);
    let extractorCalledAfterExpiry = false;
    const exhausted = createService({
      safeUrlFetcher: createSafeUrlFetcherStub((value) => {
        exhaustedNowMs += 60_000;

        return Promise.resolve({ finalUrl: value, text: '<p>Slow strategy page</p>' });
      }),
      strategyAiExtractor: createStrategyAiExtractorStub(() => {
        extractorCalledAfterExpiry = true;

        return Promise.resolve(makeExtractionOutput());
      }),
      now: () => exhaustedNowMs,
    });

    await expect(
      exhausted.preview(`url-exhausted-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 504, code: 'PREVIEW_TIMEOUT' });
    expect(extractorCalledAfterExpiry).toBe(false);
  });

  it('returns canSave false, empty JSON, and failing checks when entry or exit is missing', async () => {
    const missingEntryService = createService({
      strategyAiExtractor: createStrategyAiExtractorStub(() =>
        Promise.resolve(
          makeExtractionOutput(
            {},
            {
              definition: null,
              longRules: [],
              shortRules: [],
              exitRules: ['Exit LONG when RSI(14) is above 70'],
              missingEntry: true,
              missingExit: false,
            },
          ),
        ),
      ),
    });

    const missingEntry = await missingEntryService.preview(
      `missing-entry-${randomUUID()}`,
      promptRequest,
    );

    expect(missingEntry.canSave).toBe(false);
    expect(missingEntry.definitionJson).toBe('{}');
    expect(missingEntry.checks[0]?.passed).toBe(false);
    expect(missingEntry.checks[1]?.passed).toBe(true);

    const missingExitService = createService({
      strategyAiExtractor: createStrategyAiExtractorStub(() =>
        Promise.resolve(
          makeExtractionOutput(
            {},
            {
              definition: null,
              longRules: ['LONG when RSI(14) is below 30'],
              shortRules: [],
              exitRules: [],
              missingEntry: false,
              missingExit: true,
            },
          ),
        ),
      ),
    });

    const missingExit = await missingExitService.preview(
      `missing-exit-${randomUUID()}`,
      promptRequest,
    );

    expect(missingExit.canSave).toBe(false);
    expect(missingExit.definitionJson).toBe('{}');
    expect(missingExit.checks[0]?.passed).toBe(true);
    expect(missingExit.checks[1]?.passed).toBe(false);
  });

  it('maps URL fetch failures and AI extractor errors to exact HTTP statuses', async () => {
    const url = 'https://example.com/strategy';

    const blocked = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('URL_NOT_PUBLIC')),
      ),
    });

    await expect(
      blocked.preview(`blocked-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'URL_NOT_PUBLIC' });

    const fetchTimedOut = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('PREVIEW_TIMEOUT')),
      ),
    });

    await expect(
      fetchTimedOut.preview(`fetch-timeout-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 504, code: 'PREVIEW_TIMEOUT' });

    const unreadable = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE')),
      ),
    });

    await expect(
      unreadable.preview(`unreadable-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'PREVIEW_UNREADABLE_PAGE' });

    const extractorCases = [
      { code: 'PREVIEW_NO_STRATEGY', statusCode: 422, upstreamStatus: null, providerReason: null },
      {
        code: 'PREVIEW_INVALID_RESPONSE',
        statusCode: 502,
        upstreamStatus: null,
        providerReason: null,
      },
      {
        code: 'PREVIEW_PROVIDER_UNAVAILABLE',
        statusCode: 503,
        upstreamStatus: 401,
        providerReason: 'http_error',
      },
      { code: 'PREVIEW_TIMEOUT', statusCode: 504, upstreamStatus: null, providerReason: null },
    ] as const;

    for (const testCase of extractorCases) {
      const { logger, records } = createCapturingLogger();
      const failing = createService({
        strategyAiExtractor: createStrategyAiExtractorStub(() =>
          Promise.reject(
            new RiverExtractorError(
              testCase.code,
              undefined,
              testCase.upstreamStatus !== null
                ? {
                    upstreamStatus: testCase.upstreamStatus,
                    providerReason: testCase.providerReason,
                  }
                : undefined,
            ),
          ),
        ),
        logger,
      });

      await expect(
        failing.preview(`extractor-err-${randomUUID()}`, promptRequest),
      ).rejects.toMatchObject({ statusCode: testCase.statusCode, code: testCase.code });

      const aiLog = records.find((entry) => entry.event === 'strategy.preview_ai');

      expect(aiLog).toMatchObject({
        event: 'strategy.preview_ai',
        inputMode: 'prompt',
        outcome: testCase.code,
        upstreamStatus: testCase.upstreamStatus,
        providerReason: testCase.providerReason,
      });
    }
  });

  it('normalizes weighted composite weights, names it uniquely, and rejects a strategy id', async () => {
    let created: CreateStrategyRowInput | undefined;
    const existing = makeRecord({
      kind: 'composite',
      name: 'MA + RSI',
      rules: ['MA and RSI each vote', 'Weighted vote decides the signal'],
      blocks: ['MA', 'RSI'],
      voteMethod: 'weighted',
      weights: [0.5, 0.5],
    });
    const strategyRepository = createStrategyRepositoryStub({
      listByUser: () => Promise.resolve({ items: [existing], totalCount: 1 }),
      createWithLimitLock: (_userId, input) => {
        created = input;

        return Promise.resolve(
          makeRecord({
            kind: 'composite',
            name: input.name,
            source: input.source,
            tags: input.tags,
            inputMode: null,
            prompt: null,
            url: null,
            rules: input.rules,
            executableDefinition: input.executableDefinition,
            blocks: input.blocks,
            voteMethod: input.voteMethod,
            weights: input.weights,
          }),
        );
      },
      findByIdForUser: () => Promise.resolve(makeRecord({ kind: 'strategy' })),
    });
    const service = createService({ strategyRepository });

    const item = await service.createComposite('user-1', compositeInput);

    expect(item.name).toBe('MA + RSI 2');
    expect(item.weights).toEqual([0.5, 0.5]);
    expect(created?.weights).toEqual([0.5, 0.5]);

    await expect(
      service.updateComposite('user-1', 'strategy-id', compositeInput),
    ).rejects.toMatchObject({ statusCode: 404, code: 'STRATEGY_NOT_FOUND' });
  });

  it('tries the next generated composite name after a concurrent name conflict', async () => {
    const attemptedNames: string[] = [];
    const existing = makeRecord({
      kind: 'composite',
      name: 'MA + RSI',
      rules: ['MA and RSI each vote', 'Weighted vote decides the signal'],
      blocks: ['MA', 'RSI'],
      voteMethod: 'weighted',
      weights: [0.5, 0.5],
    });
    const strategyRepository = createStrategyRepositoryStub({
      listByUser: () => Promise.resolve({ items: [existing], totalCount: 1 }),
      createWithLimitLock: (_userId, input) => {
        attemptedNames.push(input.name);

        if (attemptedNames.length === 1) {
          return Promise.reject(nameTakenError());
        }

        return Promise.resolve(
          makeRecord({
            kind: 'composite',
            name: input.name,
            source: input.source,
            tags: input.tags,
            inputMode: null,
            prompt: null,
            url: null,
            rules: input.rules,
            executableDefinition: input.executableDefinition,
            blocks: input.blocks,
            voteMethod: input.voteMethod,
            weights: input.weights,
          }),
        );
      },
    });
    const service = createService({ strategyRepository });

    const item = await service.createComposite('user-1', compositeInput);

    expect(attemptedNames).toEqual(['MA + RSI 2', 'MA + RSI 3']);
    expect(item.name).toBe('MA + RSI 3');
  });

  it('adds the latest run summary to each library item', async () => {
    const momentum = makeRecord({ name: 'Momentum' });
    const breakout = makeRecord({ name: 'Breakout' });
    const noRuns = makeRecord({ name: 'No runs yet' });
    const momentumLatest = makeRunRow({
      strategyId: momentum.id,
      runNumber: 2,
      netReturnPercent: '8.42',
      maxDrawdownPercent: '-3.03',
      startedAt: new Date('2026-03-02T00:00:00.000Z'),
    });
    const breakoutLatest = makeRunRow({
      strategyId: breakout.id,
      runNumber: 3,
      netReturnPercent: '-1.25',
      maxDrawdownPercent: '-2.00',
      startedAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    const momentumEarlier = makeRunRow({
      strategyId: momentum.id,
      runNumber: 1,
      netReturnPercent: '1.00',
      maxDrawdownPercent: '-1.00',
      startedAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    const service = createService({
      strategyRepository: createStrategyRepositoryStub({
        listByUser: () => Promise.resolve({ items: [momentum, breakout, noRuns], totalCount: 3 }),
      }),
      backtestRepository: createBacktestRepositoryStub({
        listByUser: () => Promise.resolve([momentumLatest, breakoutLatest, momentumEarlier]),
      }),
    });

    const response = await service.list('user-1');

    expect(response.items[0]?.lastRunSummary).toBe('+8.42% · max DD −3.03%');
    expect(response.items[1]?.lastRunSummary).toBe('−1.25% · max DD −2.00%');
    expect(response.items[2]?.lastRunSummary).toBeNull();
  });

  it('maps repository errors to their exact HTTP statuses', async () => {
    const service = createService({
      strategyRepository: createStrategyRepositoryStub({
        updateVersionWithOptimisticLock: () =>
          Promise.reject(
            new StrategyRepositoryError('STRATEGY_CONFLICT', 'This strategy changed.'),
          ),
        createWithLimitLock: () =>
          Promise.reject(
            new StrategyRepositoryError('LIBRARY_LIMIT_REACHED', 'Your library is full.'),
          ),
        restoreWithinWindow: () =>
          Promise.reject(
            new StrategyRepositoryError('RESTORE_WINDOW_EXPIRED', 'The undo window passed.'),
          ),
        duplicateWithLimitLock: () =>
          Promise.reject(
            new StrategyRepositoryError('STRATEGY_NOT_FOUND', 'That strategy is missing.'),
          ),
        findByIdForUser: (_userId, id) =>
          Promise.resolve(id === 'composite-id' ? makeRecord({ kind: 'composite' }) : makeRecord()),
      }),
    });

    await expect(service.update('user-1', 'strategy-id', updateInput)).rejects.toMatchObject({
      statusCode: 409,
      code: 'STRATEGY_CONFLICT',
    });
    await expect(service.update('user-1', 'composite-id', updateInput)).rejects.toMatchObject({
      statusCode: 404,
      code: 'STRATEGY_NOT_FOUND',
    });
    await expect(service.create('user-1', createInput)).rejects.toMatchObject({
      statusCode: 409,
      code: 'LIBRARY_LIMIT_REACHED',
    });
    await expect(service.restore('user-1', 'strategy-id')).rejects.toMatchObject({
      statusCode: 410,
      code: 'RESTORE_WINDOW_EXPIRED',
    });
    await expect(service.duplicate('user-1', 'strategy-id')).rejects.toMatchObject({
      statusCode: 404,
      code: 'STRATEGY_NOT_FOUND',
    });
  });
});
