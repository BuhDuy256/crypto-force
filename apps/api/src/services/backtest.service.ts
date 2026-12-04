// Domain service for manual Backtest runs (ADR-017, ADR-018). It enforces the backtest rate limit
// and the candle-range guard, snapshots the strategy that the run used, hands the run to the
// `pg-boss` producer behind `BacktestJobQueue`, and waits for the worker across the cancellation
// race through `BacktestProgressBus`. Data access stays in the repositories, the queue and the bus
// stay behind their ports, and this module returns the shared HTTP contracts unchanged.
import type { BacktestTimeframe } from '@crypto-force/shared';
import {
  backtestRunDetailSchema,
  backtestRunSchema,
  backtestResultSummarySchema,
  executableStrategyDefinitionSchema,
  backtestTradesPageSchema,
  type ActiveBacktestResponse,
  type BacktestBusEvent,
  type BacktestCandleRange,
  type BacktestEquityPoint,
  type BacktestJobPayload,
  type BacktestJobQueue,
  type BacktestPriceCandle,
  type BacktestProgressBus,
  type BacktestRun,
  type BacktestResultSummary,
  type BacktestRunDetail,
  type BacktestRunListResponse,
  type BacktestTrade,
  type BacktestTradesPage,
  type CreateBacktestInput,
} from '@crypto-force/shared';
import { ENGINE_VERSION } from '@crypto-force/engine';
import type { Logger } from 'pino';
import { AppError } from '../errors/app-error';
import {
  BacktestRepositoryError,
  type BacktestRepository,
  type BacktestRunDetailRow,
  type BacktestRunRow,
  type BacktestTradeRow,
  type CreateRunningBacktestRowInput,
} from '../repositories/backtest.repository';
import type { StrategyRepository } from '../repositories/strategy.repository';
import type { RateLimitService } from './rate-limit.service';

/** BT-86: the API waits this long for the worker to stop before it rejects the cancel request. */
export const DEFAULT_CANCEL_TIMEOUT_MS = 30_000;
/** BT-77: the largest trading range the service accepts before it reads any candle. */
export const MAX_BACKTEST_CANDLES = 500_000;
/** Cap inline trades in `GET /api/backtests/:id`; full trade history uses paginated `/trades`. */
const MAX_DETAIL_TRADES = 200;

const DAY_MS = 86_400_000;

const TIMEFRAME_MS: Record<BacktestTimeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The HTTP contract has no queue-specific failure code, so the stored code matches the 500 reply.
const ENQUEUE_FAILURE_CODE = 'INTERNAL_ERROR';
const ENQUEUE_FAILURE_REASON = 'The job queue rejected the run.';

const ALREADY_RUNNING_MESSAGE =
  'A backtest is already running. Wait for it to finish, or cancel it before you start another.';
const CANDLE_LIMIT_MESSAGE =
  'This date range is too long for that timeframe. Pick a shorter range.';
const RUN_NOT_FOUND_MESSAGE = 'That backtest run does not exist.';
const STRATEGY_NOT_FOUND_MESSAGE = 'That strategy is not in your library.';
const CANCEL_TIMEOUT_MESSAGE = 'Could not cancel the backtest. Try again.';
const START_FAILED_MESSAGE = 'The backtest could not be started.';

export interface BacktestService {
  createRun(
    userId: string,
    input: CreateBacktestInput,
    idempotencyKey?: string,
  ): Promise<BacktestRun>;
  listRuns(
    userId: string,
    filters?: { strategyId?: string; limit?: number },
  ): Promise<BacktestRunListResponse>;
  getActiveRun(userId: string): Promise<ActiveBacktestResponse>;
  getRunDetail(userId: string, runId: string): Promise<BacktestRunDetail>;
  listTrades(
    userId: string,
    runId: string,
    page: number,
    pageSize: number,
  ): Promise<BacktestTradesPage>;
  cancelRun(userId: string, runId: string): Promise<BacktestRun>;
}

/** A 409 that the error handler can read without a cast (BT-18, BT-19). */
export class BacktestAlreadyRunningError extends AppError {
  constructor(
    readonly activeRun: BacktestRun,
    cause?: unknown,
  ) {
    super(
      409,
      'BACKTEST_ALREADY_RUNNING',
      ALREADY_RUNNING_MESSAGE,
      cause === undefined ? undefined : { cause },
    );
    this.name = 'BacktestAlreadyRunningError';
  }
}

function runNotFound(): AppError {
  return new AppError(404, 'RUN_NOT_FOUND', RUN_NOT_FOUND_MESSAGE);
}

function strategyNotFound(): AppError {
  return new AppError(404, 'STRATEGY_NOT_FOUND', STRATEGY_NOT_FOUND_MESSAGE);
}

function isTerminal(status: string): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

interface WakeSignal {
  notify(): void;
  wait(): Promise<void>;
}

/** Wakes a waiter on an event or on the cancel timeout without a busy loop. */
function createWakeSignal(): WakeSignal {
  let pending = false;
  const waiters = new Set<() => void>();

  return {
    notify() {
      if (waiters.size === 0) {
        pending = true;

        return;
      }

      for (const resolve of waiters) resolve();
      waiters.clear();
    },
    wait() {
      if (pending) {
        pending = false;

        return Promise.resolve();
      }

      return new Promise<void>((resolve) => {
        waiters.add(resolve);
      });
    },
  };
}

function parseUtcDate(value: string): number {
  const [year, month, day] = value.split('-').map(Number);

  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

/**
 * Same trading-range count as the worker candle loader, so the API rejects a range before the
 * worker would reject it after a network fetch (BT-77).
 */
function estimatedCandleCount(timeframe: BacktestTimeframe, from: string, to: string): number {
  const fromMs = parseUtcDate(from);
  const toMs = parseUtcDate(to);
  const endMs = toMs + DAY_MS - 1;

  return Math.ceil((endMs - fromMs + 1) / TIMEFRAME_MS[timeframe]);
}

function signedPercent(value: string | null): string | null {
  if (value === null) return null;
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) return null;
  const body = `${Math.abs(numeric).toFixed(2)}%`;

  if (numeric > 0) return `+${body}`;

  if (numeric < 0) return `−${body}`;

  return body;
}

function resultLabelOf(row: BacktestRunRow): string {
  if (row.status === 'running') return 'Running';

  if (row.status === 'cancelled') return 'Cancelled';

  if (row.status === 'failed') return 'Failed';
  const net = signedPercent(row.netReturnPercent);
  const drawdown = signedPercent(row.maxDrawdownPercent);

  if (net === null || drawdown === null) return 'Completed';

  return `${net} · max DD ${drawdown}`;
}

function toBacktestRun(row: BacktestRunRow): BacktestRun {
  return backtestRunSchema.parse({
    id: row.id,
    status: row.status,
    progressPercent: row.progressPercent,
    strategyId: row.strategyId,
    strategyName: row.strategyNameSnapshot,
    strategyVersion: row.strategyVersionSnapshot,
    strategyKind:
      row.strategyKindSnapshot === 'strategy' || row.strategyKindSnapshot === 'composite'
        ? row.strategyKindSnapshot
        : 'builtin',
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
    resultLabel: resultLabelOf(row),
    failureReason: row.failureReason,
  });
}

function candleRangeOf(row: BacktestRunRow): BacktestCandleRange | null {
  if (
    row.candleFirstTime === null ||
    row.candleLastTime === null ||
    row.candleCount === null ||
    row.missingCandleCount === null
  ) {
    return null;
  }

  return {
    firstTimeSec: Math.floor(row.candleFirstTime / 1_000),
    lastTimeSec: Math.floor(row.candleLastTime / 1_000),
    candleCount: row.candleCount,
    missingCandleCount: row.missingCandleCount,
  };
}

const backtestResultScalarSchema = backtestResultSummarySchema.omit({
  priceSeries: true,
  equityCurve: true,
  trades: true,
});

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNonPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value <= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNullablePositiveFinite(value: unknown): value is number | null {
  return value === null || isPositiveFinite(value);
}

function parseEquityCurveStrict(raw: unknown): BacktestEquityPoint[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const points: BacktestEquityPoint[] = new Array<BacktestEquityPoint>(raw.length);

  for (let index = 0; index < raw.length; index += 1) {
    const item: unknown = raw[index];

    if (typeof item !== 'object' || item === null) return null;
    const point = item as Record<string, unknown>;

    if (
      !isPositiveInt(point.timeMs) ||
      !isNonNegativeFinite(point.accountValueUsd) ||
      !isNonNegativeFinite(point.buyAndHoldUsd) ||
      !isNonPositiveFinite(point.drawdownUsd)
    ) {
      return null;
    }
    const timeSec = Math.floor(point.timeMs / 1000);

    if (!isPositiveInt(timeSec)) return null;
    points[index] = {
      timeSec,
      accountValueUsd: point.accountValueUsd,
      buyAndHoldUsd: point.buyAndHoldUsd,
      drawdownUsd: point.drawdownUsd,
    };
  }

  return points;
}

function parsePriceSeriesStrict(raw: unknown): BacktestPriceCandle[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const candles: BacktestPriceCandle[] = new Array<BacktestPriceCandle>(raw.length);

  for (let index = 0; index < raw.length; index += 1) {
    const item: unknown = raw[index];

    if (typeof item !== 'object' || item === null) return null;
    const candle = item as Record<string, unknown>;

    if (
      !isPositiveInt(candle.timeSec) ||
      !isPositiveFinite(candle.open) ||
      !isPositiveFinite(candle.high) ||
      !isPositiveFinite(candle.low) ||
      !isPositiveFinite(candle.close) ||
      !isNonNegativeFinite(candle.volume) ||
      !isNullablePositiveFinite(candle.ma20) ||
      !isNullablePositiveFinite(candle.ma50)
    ) {
      return null;
    }
    candles[index] = {
      timeSec: candle.timeSec,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
      ma20: candle.ma20,
      ma50: candle.ma50,
    };
  }

  return candles;
}

function resultOf(detail: BacktestRunDetailRow): BacktestResultSummary | null {
  const { run, series } = detail;

  if (run.status !== 'completed' || series === null) return null;
  const required = [
    run.netReturnUsd,
    run.netReturnPercent,
    run.maxDrawdownUsd,
    run.maxDrawdownPercent,
    run.winRatePercent,
    run.winningTrades,
    run.totalTrades,
    run.buyAndHoldPercent,
    run.grossPnlUsd,
    run.totalFeeUsd,
    run.totalSlippageUsd,
    run.netPnlUsd,
  ];

  if (required.some((value) => value === null)) return null;
  const equityCurve = parseEquityCurveStrict(series.equityCurveJson);
  const priceSeries = parsePriceSeriesStrict(series.priceSeriesJson);

  if (equityCurve === null || priceSeries === null) return null;
  const total = Number(run.totalTrades);
  const fee = Number(run.totalFeeUsd);
  const slippage = Number(run.totalSlippageUsd);
  const gross = Number(run.grossPnlUsd);
  const parsed = backtestResultScalarSchema.safeParse({
    netReturnUsd: Number(run.netReturnUsd),
    netReturnPercent: Number(run.netReturnPercent),
    maxDrawdownUsd: Number(run.maxDrawdownUsd),
    maxDrawdownPercent: Number(run.maxDrawdownPercent),
    winRatePercent: Number(run.winRatePercent),
    winningTrades: run.winningTrades,
    totalTrades: total,
    avgNetPerTradeUsd: total > 0 ? Number(run.netPnlUsd) / total : 0,
    avgCostPerTradeUsd: total > 0 ? (fee + slippage) / total : 0,
    buyAndHoldPercent: Number(run.buyAndHoldPercent),
    vsBuyAndHoldPts: Number(run.netReturnPercent) - Number(run.buyAndHoldPercent),
    grossPnlUsd: gross,
    totalFeeUsd: fee,
    totalSlippageUsd: slippage,
    netPnlUsd: Number(run.netPnlUsd),
    costShareOfGrossPercent: gross > 0 ? ((fee + slippage) / gross) * 100 : 0,
    supportLevel: Number(series.supportLevel),
    resistanceLevel: Number(series.resistanceLevel),
    score: run.score === null ? undefined : Number(run.score),
    profitFactor: run.profitFactor === null ? null : Number(run.profitFactor),
    sharpeRatio: run.sharpeRatio === null ? null : Number(run.sharpeRatio),
    assumptions: series.assumptionsJson,
  });

  return parsed.success ? { ...parsed.data, priceSeries, equityCurve, trades: [] } : null;
}

function toRunDetail(detail: BacktestRunDetailRow): BacktestRunDetail {
  const { run } = detail;
  const candleRange = candleRangeOf(run);
  const definition = executableStrategyDefinitionSchema.safeParse(run.executableDefinitionSnapshot);
  const result = resultOf(detail);
  const base = backtestRunDetailSchema.parse({
    ...toBacktestRun(run),
    drift: detail.drift,
    result: null,
    executableDefinition: definition.success ? definition.data : null,
    engineVersion: run.engineVersion,
    currentEngineVersion: ENGINE_VERSION,
    ...(candleRange === null ? {} : { candleRange }),
  });

  return { ...base, result };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function openedAtLabel(timeSec: number): string {
  const date = new Date(timeSec * 1_000);

  return `${pad2(date.getUTCDate())} ${MONTHS[date.getUTCMonth()] ?? ''}, ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
}

function heldDurationLabel(openedTimeSec: number, closedTimeSec: number): string {
  const minutes = Math.max(0, Math.round((closedTimeSec - openedTimeSec) / 60));

  return `${String(Math.floor(minutes / 60))}h ${pad2(minutes % 60)}m`;
}

function toBacktestTrade(row: BacktestTradeRow): BacktestTrade {
  return {
    index: row.tradeIndex,
    openedAt: openedAtLabel(row.openedTimeSec),
    openedTimeSec: row.openedTimeSec,
    closedTimeSec: row.closedTimeSec,
    side: row.side === 'SHORT' ? 'SHORT' : 'LONG',
    pnlUsd: Number(row.netPnlUsd),
    pnlPercent: Number(row.pnlPercent),
    entryPrice: Number(row.entryPrice),
    exitPrice: Number(row.exitPrice),
    stopLoss: row.stopLoss === null ? null : Number(row.stopLoss),
    takeProfit: row.takeProfit === null ? null : Number(row.takeProfit),
    feeUsd: Number(row.feeUsd),
    slippageUsd: Number(row.slippageUsd),
    heldDuration: heldDurationLabel(row.openedTimeSec, row.closedTimeSec),
  };
}

export function createBacktestService({
  backtestRepository,
  strategyRepository,
  jobQueue,
  progressBus,
  rateLimitService,
  logger,
  now,
  cancelTimeoutMs = DEFAULT_CANCEL_TIMEOUT_MS,
}: {
  backtestRepository: BacktestRepository;
  strategyRepository: StrategyRepository;
  jobQueue: BacktestJobQueue;
  progressBus: BacktestProgressBus;
  rateLimitService: RateLimitService;
  logger: Logger;
  now: () => Date;
  cancelTimeoutMs?: number;
}): BacktestService {
  async function snapshotOf(
    userId: string,
    input: CreateBacktestInput,
  ): Promise<CreateRunningBacktestRowInput> {
    const runSettings = {
      pair: input.pair,
      timeframe: input.timeframe,
      fromDate: input.from,
      toDate: input.to,
      capitalUsd: String(input.capitalUsd),
      feePercent: String(input.feePercent),
      slippageBps: input.slippageBps,
      engineVersion: ENGINE_VERSION,
    };

    if (input.strategyId !== null) {
      const record = await strategyRepository.findByIdForUser(userId, input.strategyId);

      if (record === null) throw strategyNotFound();

      return {
        strategyId: record.id,
        strategyOrigin: 'library',
        strategyNameSnapshot: record.name,
        strategyVersionSnapshot: record.currentVersion,
        strategyKindSnapshot: record.kind === 'composite' ? 'composite' : 'strategy',
        rulesSnapshot: record.rules,
        executableDefinitionSnapshot: record.executableDefinition,
        ...runSettings,
      };
    }

    const unsaved = input.unsavedDefinition !== undefined || input.unsavedRules !== undefined;
    const builtin = !unsaved && input.strategyName === 'MA Crossover';
    const rules =
      input.unsavedRules !== undefined && input.unsavedRules.length > 0
        ? input.unsavedRules
        : builtin
          ? ['LONG when MA(20) crosses above MA(50)', 'SHORT when MA(20) crosses below MA(50)']
          : [input.strategyName];
    const kind =
      input.unsavedDefinition?.kind === 'composite'
        ? 'composite'
        : unsaved
          ? 'strategy'
          : 'builtin';

    return {
      strategyId: null,
      strategyOrigin: unsaved ? 'unsaved' : 'builtin',
      strategyNameSnapshot: input.strategyName,
      strategyVersionSnapshot: unsaved ? 'unsaved' : 'built-in',
      strategyKindSnapshot: kind,
      rulesSnapshot: rules,
      executableDefinitionSnapshot:
        input.unsavedDefinition ??
        (builtin
          ? {
              kind: 'ma_crossover',
              maType: 'sma',
              fastPeriod: 20,
              slowPeriod: 50,
              signalMode: 'crossover',
              allowShort: true,
              stopLossPercent: null,
              takeProfitPercent: null,
            }
          : null),
      ...runSettings,
    };
  }

  /**
   * Waits for the worker to write a terminal status. The bus event may arrive before the API
   * subscribed, so every wake reads the row as well (BT-85). A run that stays `running` until the
   * timeout keeps its `cancel_requested_at` cleared and the API rejects the cancel (BT-86).
   */
  async function waitForTerminal(userId: string, runId: string): Promise<BacktestRunRow> {
    const wake = createWakeSignal();
    let timedOut = false;
    const hasTimedOut = () => timedOut;
    const timer = setTimeout(() => {
      timedOut = true;
      wake.notify();
    }, cancelTimeoutMs);
    let unsubscribe: (() => Promise<void>) | undefined;

    try {
      unsubscribe = await progressBus.subscribe((event: BacktestBusEvent) => {
        if (event.runId === runId) wake.notify();
      });

      for (;;) {
        const current = await backtestRepository.findByIdForUser(userId, runId);

        if (current === null) throw runNotFound();

        if (isTerminal(current.status)) return current;

        if (hasTimedOut()) break;
        await wake.wait();
      }
    } finally {
      clearTimeout(timer);

      if (unsubscribe !== undefined) await unsubscribe();
    }

    await backtestRepository.clearCancelRequest(userId, runId);
    throw new AppError(504, 'CANCEL_TIMEOUT', CANCEL_TIMEOUT_MESSAGE);
  }

  /**
   * Maps the unique-index conflict to the 409 contract. When the repository sees the conflict but
   * finds no active run (it finished in between), the insert is retried once. If the second attempt
   * still reports no active run, one read looks for the run that now holds the lock. The client
   * never receives a 409 without `activeRun`; an unresolvable conflict becomes a 500 (BT-18, BT-19).
   */
  async function insertRunningRun(
    userId: string,
    snapshot: CreateRunningBacktestRowInput,
  ): Promise<BacktestRunRow> {
    let lastConflict: unknown;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await backtestRepository.createRunningRun(userId, snapshot);
      } catch (error) {
        if (
          !(error instanceof BacktestRepositoryError) ||
          error.code !== 'BACKTEST_ALREADY_RUNNING'
        ) {
          throw error;
        }

        if (error.activeRun !== undefined) {
          throw new BacktestAlreadyRunningError(toBacktestRun(error.activeRun), error);
        }
        lastConflict = error;
      }
    }

    const activeRun = await backtestRepository.findActiveByUser(userId);

    if (activeRun !== null) {
      throw new BacktestAlreadyRunningError(toBacktestRun(activeRun), lastConflict);
    }

    throw new AppError(500, 'INTERNAL_ERROR', START_FAILED_MESSAGE, { cause: lastConflict });
  }

  return {
    async createRun(userId, input, _idempotencyKey) {
      await rateLimitService.assertWithinLimit('backtest', userId);

      const candleCount = estimatedCandleCount(input.timeframe, input.from, input.to);

      if (candleCount > MAX_BACKTEST_CANDLES) {
        throw new AppError(400, 'CANDLE_LIMIT_EXCEEDED', CANDLE_LIMIT_MESSAGE);
      }

      const snapshot = await snapshotOf(userId, input);
      const run = await insertRunningRun(userId, snapshot);

      const payload: BacktestJobPayload = {
        runId: run.id,
        userId,
        origin: 'manual',
        enqueuedAt: now().toISOString(),
      };

      let jobId: string;

      try {
        ({ jobId } = await jobQueue.enqueue(payload));
      } catch (error) {
        await backtestRepository.markEnqueueFailed(
          run.id,
          ENQUEUE_FAILURE_CODE,
          ENQUEUE_FAILURE_REASON,
        );
        logger.error(
          {
            event: 'backtest.failed',
            runId: run.id,
            userId,
            pair: run.pair,
            timeframe: run.timeframe,
            strategyKind: run.strategyKindSnapshot,
            engineVersion: run.engineVersion,
            status: 'failed',
            failureCode: ENQUEUE_FAILURE_CODE,
          },
          'The Backtest job could not be queued.',
        );
        throw new AppError(500, 'INTERNAL_ERROR', START_FAILED_MESSAGE, { cause: error });
      }

      logger.info(
        {
          event: 'backtest.enqueued',
          runId: run.id,
          userId,
          jobId,
          pair: run.pair,
          timeframe: run.timeframe,
          strategyKind: run.strategyKindSnapshot,
          engineVersion: run.engineVersion,
        },
        'The Backtest job was queued.',
      );

      return toBacktestRun(run);
    },

    async listRuns(userId, filters) {
      const rows = await backtestRepository.listByUser(userId, filters);

      return { runs: rows.map(toBacktestRun) };
    },

    async getActiveRun(userId) {
      const row = await backtestRepository.findActiveByUser(userId);

      return { run: row === null ? null : toBacktestRun(row) };
    },

    async getRunDetail(userId, runId) {
      const detail = await backtestRepository.findDetailByIdForUser(userId, runId);

      if (detail === null) throw runNotFound();
      const mapped = toRunDetail(detail);

      if (mapped.result !== null && mapped.result.totalTrades > 0) {
        const trades = await backtestRepository.listTradesPage(
          userId,
          runId,
          1,
          Math.min(mapped.result.totalTrades, MAX_DETAIL_TRADES),
        );

        if (trades === null) throw runNotFound();
        mapped.result.trades = trades.items.map(toBacktestTrade);
      }

      return mapped;
    },

    async listTrades(userId, runId, page, pageSize) {
      const result = await backtestRepository.listTradesPage(userId, runId, page, pageSize);

      if (result === null) throw runNotFound();

      return backtestTradesPageSchema.parse({
        items: result.items.map(toBacktestTrade),
        page,
        pageSize,
        total: result.total,
      });
    },

    async cancelRun(userId, runId) {
      const requested = await backtestRepository.requestCancel(userId, runId);

      if (requested === null) throw runNotFound();

      if (isTerminal(requested.status)) return toBacktestRun(requested);

      const requestedAt = requested.cancelRequestedAt?.toISOString() ?? now().toISOString();

      await progressBus.publish({ type: 'cancel_requested', runId, userId, requestedAt });
      logger.info(
        { event: 'backtest.cancel_requested', runId, userId, requestedAt },
        'The user asked to cancel the Backtest run.',
      );

      return toBacktestRun(await waitForTerminal(userId, runId));
    },
  };
}
