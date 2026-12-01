// Behaviour of the Strategy and Composite service: the per-account preview and backtest rate
// limits, the URL import boundary, composite weight normalization and naming, and the mapping of
// repository and fetch errors to the HTTP contract. The rate-limit service runs on the real
// PostgreSQL test database that `apps/api/test/global-setup.ts` rebuilds from `apps/api/drizzle/`;
// every other collaborator is a fake passed through the factory parameters. The repository fakes do
// not model the unique name index, the 200-item capacity, or the row lock; the rate-limit test uses
// the real repository for the atomic window.
//
// How these tests run: `pnpm db:up`, then
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-28-strategy-and-rate-limit-services.md`,
// the error table in `docs/architecture/22-api-endpoints.md`, the rate-limit decision in
// `docs/architecture/23-security.md`, and BT-66 and SE-69 in `docs/UCs/backtest.md` and
// `docs/UCs/strategy-engine.md`.
//
// Each test failed on a product mutant before the change was accepted: MAX_REQUESTS 10 -> 11, a
// preview key without the `api:` prefix, and a reset branch that never resets broke the rate-limit
// test; URL_NOT_PUBLIC 400 -> 422, PREVIEW_UNREADABLE_PAGE 422 -> 500, and PREVIEW_NO_STRATEGY
// 422 -> 400 broke the URL test; a no-op weight normalizer and no name retry broke the composite
// tests; STRATEGY_CONFLICT 409 -> 410 and a missing kind guard broke the error-mapping test; and a
// null summary, an ASCII minus, or a first-run lookup broke the list test. The command and results
// are in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-28-strategy-and-rate-limit-services.md`.
import { randomUUID } from 'node:crypto';
import type {
  CompositeInput,
  CreateStrategyInput,
  StrategyPreviewRequest,
  UpdateStrategyInput,
} from '@crypto-force/shared';
import { pino } from 'pino';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/database/client';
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
import { createStrategyService } from '../../src/services/strategy.service';
import { getTestDatabaseUrl } from '../test-database';

const { db, pool } = createDatabase(getTestDatabaseUrl().testUrl);
const logger = pino({ level: 'silent' });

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
  now = () => Date.UTC(2026, 0, 1),
}: {
  strategyRepository?: StrategyRepository;
  backtestRepository?: BacktestRepository;
  safeUrlFetcher?: SafeUrlFetcher;
  now?: () => number;
} = {}) {
  return createStrategyService({
    strategyRepository,
    backtestRepository,
    safeUrlFetcher,
    rateLimitService: createRateLimitService({
      repository: createRateLimitRepository(db),
      now,
    }),
    logger,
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

  it('reads a URL preview through the safe fetcher and maps its failures', async () => {
    const url = 'https://example.com/strategy';
    const requested: string[] = [];
    const service = createService({
      safeUrlFetcher: createSafeUrlFetcherStub((value) => {
        requested.push(value);
        return Promise.resolve({
          finalUrl: value,
          text: '<p>LONG when RSI(14) is below 30. Stop loss 2%, take profit 4%.</p>',
        });
      }),
    });

    const preview = await service.preview(`url-user-${randomUUID()}`, { inputMode: 'url', url });
    expect(requested).toEqual([url]);
    expect(preview.rules[0]).toContain('RSI(14)');

    const blocked = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('URL_NOT_PUBLIC')),
      ),
    });
    await expect(
      blocked.preview(`blocked-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'URL_NOT_PUBLIC' });

    const timedOut = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('PREVIEW_TIMEOUT')),
      ),
    });
    await expect(
      timedOut.preview(`timeout-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 504, code: 'PREVIEW_TIMEOUT' });

    const unreadable = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.reject(new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE')),
      ),
    });
    await expect(
      unreadable.preview(`unreadable-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'PREVIEW_UNREADABLE_PAGE' });

    const noStrategy = createService({
      safeUrlFetcher: createSafeUrlFetcherStub(() =>
        Promise.resolve({ finalUrl: url, text: '<p>Welcome to my blog.</p>' }),
      ),
    });
    await expect(
      noStrategy.preview(`empty-user-${randomUUID()}`, { inputMode: 'url', url }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'PREVIEW_NO_STRATEGY' });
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
