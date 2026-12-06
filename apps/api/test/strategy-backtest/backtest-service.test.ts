// Behaviour of the Backtest orchestration service: the candle-range guard, the job queue
// hand-off and its failure path, the 409 conflict contract, and the cancellation race between the
// API and the worker. A fake BacktestRepository models the active-run lock and the terminal
// status, so the tests do not need PostgreSQL. The queue and the progress bus are fakes too.
//
// How these tests run:
// `pnpm --filter @crypto-force/api test -- test/strategy-backtest/backtest-service.test.ts`.
// Expected values come from
// `docs/build/feat/strategy-backtest/implementation/plan/task-29-backtest-service.md`,
// `docs/architecture/20-state-machine.md` (Vòng đời Backtest Run), the error table in
// `docs/architecture/22-api-endpoints.md`, and BT-77, BT-85, BT-86, BT-112 in
// `docs/UCs/backtest.md`.
//
// The fakes omit the partial unique index, the transactional terminal update, and the real
// LISTEN/NOTIFY delivery. Each test supplies the one state it needs: the progress bus keeps its
// listeners so a test can deliver a terminal event, and `findByIdForUser` returns the running row
// until that event is delivered. The cancellation tests inject a short `cancelTimeoutMs`; they
// never wait for the production 30-second timeout.
//
// Before accepting the doubles I broke the state that they replace. A progress bus that drops the
// terminal event made `returns the completed run when it finishes before cancellation takes
// effect` fail. A job queue that rejects the second enqueue made `records the enqueue failure and
// frees the active-run lock when the enqueue throws` fail.
//
// Mutation evidence: removing the candle guard, skipping `markEnqueueFailed`, returning the first
// row regardless of status, skipping `clearCancelRequest`, rethrowing the repository conflict
// without mapping, removing the conflict retry, removing the active-run read, using the request
// name for a Library snapshot, and marking a built-in run as unsaved each made at least one test
// fail. The commands and results are in
// `docs/build/feat/strategy-backtest/implementation/reports/task-29-backtest-service.md`.
import { randomUUID } from 'node:crypto';
import {
  backtestRunSchema,
  type BacktestBusEvent,
  type BacktestJobPayload,
  type BacktestRun,
  type CreateBacktestInput,
} from '@crypto-force/shared';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import {
  BacktestRepositoryError,
  type BacktestRepository,
  type BacktestRunRow,
  type CreateRunningBacktestRowInput,
} from '../../src/repositories/backtest.repository';
import type {
  StrategyRecord,
  StrategyRepository,
} from '../../src/repositories/strategy.repository';
import { createBacktestService } from '../../src/services/backtest.service';
import type { RateLimitService } from '../../src/services/rate-limit.service';

const logger = pino({ level: 'silent' });

function makeRunRow(overrides: Partial<BacktestRunRow> = {}): BacktestRunRow {
  return {
    id: randomUUID(),
    userId: 'user-1',
    runNumber: 1,
    origin: 'manual',
    status: 'running',
    progressPercent: 0,
    strategyId: null,
    strategyOrigin: 'unsaved',
    strategyNameSnapshot: 'Momentum',
    strategyVersionSnapshot: 'unsaved',
    strategyKindSnapshot: 'strategy',
    rulesSnapshot: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
    executableDefinitionSnapshot: null,
    engineVersion: '1.0.0',
    pair: 'BTCUSDT',
    timeframe: '1h',
    fromDate: '2026-01-01',
    toDate: '2026-02-01',
    capitalUsd: '10000',
    feePercent: '0.1',
    slippageBps: 5,
    candleFirstTime: null,
    candleLastTime: null,
    candleCount: null,
    missingCandleCount: null,
    netReturnUsd: null,
    netReturnPercent: null,
    maxDrawdownUsd: null,
    maxDrawdownPercent: null,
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
    endedAt: null,
    ...overrides,
  };
}

function makeStrategyRecord(overrides: Partial<StrategyRecord> = {}): StrategyRecord {
  return {
    id: randomUUID(),
    userId: 'user-1',
    kind: 'strategy',
    name: 'Momentum',
    source: 'Written by you',
    tags: ['momentum'],
    currentVersion: '3.2.1',
    revision: 7,
    isSignalSource: false,
    deletedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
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

function toSharedRun(row: BacktestRunRow): BacktestRun {
  return backtestRunSchema.parse({
    id: row.id,
    status: row.status,
    progressPercent: row.progressPercent,
    strategyId: row.strategyId,
    strategyName: row.strategyNameSnapshot,
    strategyVersion: row.strategyVersionSnapshot,
    strategyKind: row.strategyKindSnapshot,
    rules: row.rulesSnapshot,
    pair: row.pair,
    timeframe: row.timeframe,
    from: row.fromDate,
    to: row.toDate,
    capitalUsd: Number(row.capitalUsd),
    feePercent: Number(row.feePercent),
    slippageBps: row.slippageBps,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt === null ? null : row.endedAt.toISOString(),
    resultLabel: 'Completed',
    failureReason: row.failureReason,
  });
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

function createProgressBusStub(onDeliver?: (event: BacktestBusEvent) => void) {
  const listeners = new Set<(event: BacktestBusEvent) => void>();
  const published: BacktestBusEvent[] = [];

  return {
    published,
    emit(event: BacktestBusEvent) {
      onDeliver?.(event);

      for (const listener of listeners) listener(event);
    },
    bus: {
      publish(event: BacktestBusEvent) {
        published.push(event);

        return Promise.resolve();
      },
      subscribe(onEvent: (event: BacktestBusEvent) => void) {
        listeners.add(onEvent);

        return Promise.resolve(() => {
          listeners.delete(onEvent);

          return Promise.resolve();
        });
      },
      close() {
        return Promise.resolve();
      },
    },
  };
}

function createJobQueueStub(enqueue: (payload: BacktestJobPayload) => Promise<{ jobId: string }>) {
  return {
    start: () => Promise.resolve(),
    enqueue,
    hasActiveJob: () => Promise.resolve(false),
    stop: () => Promise.resolve(),
  };
}

const baseInput: CreateBacktestInput = {
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2026-01-01',
  to: '2026-02-01',
  capitalUsd: 10_000,
  strategyName: 'Momentum',
  strategyId: null,
  feePercent: 0.1,
  slippageBps: 5,
  unsavedRules: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
};

function createService({
  backtestRepository = createBacktestRepositoryStub(),
  strategyRepository = createStrategyRepositoryStub(),
  jobQueue = createJobQueueStub(() => Promise.resolve({ jobId: 'job-1' })),
  progressBus = createProgressBusStub().bus,
  rateLimitService = { assertWithinLimit: () => Promise.resolve() },
  now = () => new Date('2026-01-01T00:00:00.000Z'),
  cancelTimeoutMs,
}: {
  backtestRepository?: BacktestRepository;
  strategyRepository?: StrategyRepository;
  jobQueue?: ReturnType<typeof createJobQueueStub>;
  progressBus?: ReturnType<typeof createProgressBusStub>['bus'];
  rateLimitService?: RateLimitService;
  now?: () => Date;
  cancelTimeoutMs?: number;
} = {}) {
  return createBacktestService({
    backtestRepository,
    strategyRepository,
    jobQueue,
    progressBus,
    rateLimitService,
    logger,
    now,
    ...(cancelTimeoutMs === undefined ? {} : { cancelTimeoutMs }),
  });
}

describe('Backtest service', () => {
  it('rejects a 1m range over the candle limit before creating the run or enqueueing', async () => {
    let rateLimitCalls = 0;
    let repositoryCalls = 0;
    let enqueueCalls = 0;
    const service = createService({
      rateLimitService: {
        assertWithinLimit: () => {
          rateLimitCalls += 1;

          return Promise.resolve();
        },
      },
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: () => {
          repositoryCalls += 1;

          return Promise.reject(new Error('The repository must not be called.'));
        },
      }),
      jobQueue: createJobQueueStub(() => {
        enqueueCalls += 1;

        return Promise.resolve({ jobId: 'job-1' });
      }),
    });

    await expect(
      service.createRun('user-1', {
        ...baseInput,
        timeframe: '1m',
        from: '2024-01-01',
        to: '2026-01-01',
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'CANDLE_LIMIT_EXCEEDED' });

    expect(rateLimitCalls).toBe(1);
    expect(repositoryCalls).toBe(0);
    expect(enqueueCalls).toBe(0);
  });

  it('records the enqueue failure and frees the active-run lock when the enqueue throws', async () => {
    let activeRun: BacktestRunRow | null = null;
    let queueDown = true;
    let enqueued: BacktestJobPayload | null = null;
    const failures: Array<{ runId: string; failureCode: string }> = [];

    const backtestRepository = createBacktestRepositoryStub({
      createRunningRun: (_userId, input: CreateRunningBacktestRowInput) => {
        if (activeRun !== null) {
          return Promise.reject(
            new BacktestRepositoryError('BACKTEST_ALREADY_RUNNING', 'Already running.', {
              activeRun,
            }),
          );
        }
        activeRun = makeRunRow({
          status: 'running',
          strategyId: input.strategyId,
          strategyOrigin: input.strategyOrigin,
          pair: input.pair,
          timeframe: input.timeframe,
          fromDate: input.fromDate,
          toDate: input.toDate,
        });

        return Promise.resolve(activeRun);
      },
      markEnqueueFailed: (runId, failureCode) => {
        failures.push({ runId, failureCode });
        activeRun = null;

        return Promise.resolve();
      },
    });
    const jobQueue = createJobQueueStub((payload) => {
      if (queueDown) return Promise.reject(new Error('The job queue is down.'));
      enqueued = payload;

      return Promise.resolve({ jobId: 'job-2' });
    });
    const service = createService({ backtestRepository, jobQueue });

    await expect(service.createRun('user-1', baseInput)).rejects.toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]?.failureCode).toBe('INTERNAL_ERROR');

    queueDown = false;
    expect((await service.createRun('user-1', baseInput)).status).toBe('running');
    expect(enqueued).toMatchObject({ userId: 'user-1', origin: 'manual' });
    expect(failures).toHaveLength(1);
  });

  it('snapshots the Library item instead of the request name', async () => {
    const item = makeStrategyRecord();
    let snapshot: CreateRunningBacktestRowInput | null = null;
    const service = createService({
      strategyRepository: createStrategyRepositoryStub({
        findByIdForUser: () => Promise.resolve(item),
      }),
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: (_userId, input) => {
          snapshot = input;

          return Promise.resolve(makeRunRow({ status: 'running' }));
        },
      }),
    });

    await service.createRun('user-1', {
      ...baseInput,
      strategyId: item.id,
      strategyName: 'Typed name',
    });

    expect(snapshot).toMatchObject({
      strategyId: item.id,
      strategyOrigin: 'library',
      strategyNameSnapshot: 'Momentum',
      strategyVersionSnapshot: '3.2.1',
      strategyKindSnapshot: 'strategy',
      rulesSnapshot: ['LONG when RSI(14) is below 30', 'SHORT when RSI(14) is above 70'],
      executableDefinitionSnapshot: { kind: 'rsi', period: 14 },
    });
  });

  it('keeps a built-in run when the request has no unsaved rules or definition', async () => {
    let snapshot: CreateRunningBacktestRowInput | null = null;
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: (_userId, input) => {
          snapshot = input;

          return Promise.resolve(makeRunRow({ status: 'running' }));
        },
      }),
    });

    const builtinInput: CreateBacktestInput = {
      pair: baseInput.pair,
      timeframe: baseInput.timeframe,
      from: baseInput.from,
      to: baseInput.to,
      capitalUsd: baseInput.capitalUsd,
      strategyName: 'MA Crossover',
      strategyId: null,
      feePercent: baseInput.feePercent,
      slippageBps: baseInput.slippageBps,
    };

    await service.createRun('user-1', builtinInput);

    expect(snapshot).toMatchObject({
      strategyOrigin: 'builtin',
      strategyVersionSnapshot: 'built-in',
      strategyKindSnapshot: 'builtin',
      executableDefinitionSnapshot: {
        kind: 'ma_crossover',
        maType: 'sma',
        fastPeriod: 20,
        slowPeriod: 50,
        signalMode: 'crossover',
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    });
  });

  it('returns the active run with the 409 conflict contract', async () => {
    const active = makeRunRow({ status: 'running' });
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: () =>
          Promise.reject(
            new BacktestRepositoryError('BACKTEST_ALREADY_RUNNING', 'Already running.', {
              activeRun: active,
            }),
          ),
      }),
    });

    await expect(service.createRun('user-1', baseInput)).rejects.toMatchObject({
      statusCode: 409,
      code: 'BACKTEST_ALREADY_RUNNING',
      activeRun: { id: active.id, status: 'running' },
    });
  });

  it('retries the insert when the conflict reports no active run', async () => {
    let attempts = 0;
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: () => {
          attempts += 1;

          if (attempts === 1) {
            return Promise.reject(
              new BacktestRepositoryError('BACKTEST_ALREADY_RUNNING', 'Already running.'),
            );
          }

          return Promise.resolve(makeRunRow({ status: 'running' }));
        },
      }),
    });

    await expect(service.createRun('user-1', baseInput)).resolves.toMatchObject({
      status: 'running',
    });
  });

  it('reads the active run instead of returning a 409 without it', async () => {
    const active = makeRunRow({ status: 'running' });
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        createRunningRun: () =>
          Promise.reject(
            new BacktestRepositoryError('BACKTEST_ALREADY_RUNNING', 'Already running.'),
          ),
        findActiveByUser: () => Promise.resolve(active),
      }),
    });

    await expect(service.createRun('user-1', baseInput)).rejects.toMatchObject({
      statusCode: 409,
      code: 'BACKTEST_ALREADY_RUNNING',
      activeRun: { id: active.id, status: 'running' },
    });
  });

  it('returns the completed run when it finishes before cancellation takes effect', async () => {
    const running = makeRunRow({ status: 'running' });
    const completed = makeRunRow({
      id: running.id,
      status: 'completed',
      progressPercent: 100,
      endedAt: new Date('2026-03-01T00:01:00.000Z'),
    });
    let delivered = false;
    let cleared = 0;
    const progress = createProgressBusStub(() => {
      delivered = true;
    });
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        requestCancel: () => Promise.resolve(running),
        findByIdForUser: () => Promise.resolve(delivered ? completed : running),
        clearCancelRequest: () => {
          cleared += 1;

          return Promise.resolve();
        },
      }),
      progressBus: progress.bus,
      cancelTimeoutMs: 1_000,
    });

    const pending = service.cancelRun('user-1', running.id);

    setTimeout(() => {
      progress.emit({
        type: 'completed',
        runId: running.id,
        userId: 'user-1',
        run: toSharedRun(completed),
      });
    }, 0);

    const result = await pending;

    expect(result.status).toBe('completed');
    expect(cleared).toBe(0);
    expect(progress.published).toMatchObject([{ type: 'cancel_requested', runId: running.id }]);
  });

  it('clears the cancel request and throws CANCEL_TIMEOUT when the worker keeps running', async () => {
    const running = makeRunRow({ status: 'running' });
    let cleared = 0;
    const service = createService({
      backtestRepository: createBacktestRepositoryStub({
        requestCancel: () => Promise.resolve(running),
        findByIdForUser: () => Promise.resolve(running),
        clearCancelRequest: () => {
          cleared += 1;

          return Promise.resolve();
        },
      }),
      cancelTimeoutMs: 25,
    });

    await expect(service.cancelRun('user-1', running.id)).rejects.toMatchObject({
      statusCode: 504,
      code: 'CANCEL_TIMEOUT',
    });
    expect(cleared).toBe(1);
  });
});
