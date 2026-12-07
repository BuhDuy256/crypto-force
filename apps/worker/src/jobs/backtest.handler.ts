import {
  BacktestEngineError,
  calculateSma,
  defaultStrategyRegistry,
  ENGINE_VERSION,
} from '@crypto-force/engine';
import {
  backtestJobPayloadSchema,
  engineBacktestConfigSchema,
  executableStrategyDefinitionSchema,
  type BacktestJobPayload,
  type BacktestPriceCandle,
  type BacktestProgressBus,
  newsAssetSchema,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import type { WorkerNewsRepository } from '../repositories/worker-news.repository';
import type { WorkerBacktestRepository } from '../repositories/worker-backtest.repository';
import type {
  BacktestThreadHandle,
  BacktestThreadOutcome,
  StartBacktestThreadParams,
} from '../services/backtest-thread-runner';
import { loadHistoricalCandles, type CandleBatchSource } from '../services/candle-loader';
import { downsampleSeries } from '../services/chart-series';

export function createBacktestJobHandler({
  repository,
  candleSource,
  newsSentimentSource,
  newsSentimentVersion,
  progressBus,
  threadRunner,
  logger,
  now,
}: {
  repository: WorkerBacktestRepository;
  newsSentimentSource?: Pick<WorkerNewsRepository, 'listSentimentForBacktest'>;
  newsSentimentVersion?: { model: string; promptVersion: string };
  candleSource: CandleBatchSource;
  progressBus: BacktestProgressBus;
  threadRunner: (params: StartBacktestThreadParams) => BacktestThreadHandle;
  logger: Logger;
  now: () => Date;
}) {
  return async function handleJob(input: BacktestJobPayload): Promise<void> {
    const payload = backtestJobPayloadSchema.parse(input);
    const snapshot = await repository.loadRunningSnapshot(payload.runId, payload.userId);

    if (!snapshot) return;
    const started = now().getTime();
    const run = snapshot.run;
    const controller = new AbortController();
    let thread: BacktestThreadHandle | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let unsubscribe: (() => Promise<void>) | undefined;
    const execution: { pending: Promise<void> | undefined; failure: Error | undefined } = {
      pending: undefined,
      failure: undefined,
    };
    let cancelPending = Promise.resolve();
    let progressPercent = run.progressPercent;

    let candleFetchMs = 0;
    let candleFetchStarted: number | undefined;
    let workerThreadMs = 0;
    let supportLevel = 0;
    let resistanceLevel = 0;
    let priceSeries: BacktestPriceCandle[] = [];
    let candleCount = 0;
    let missingCandleCount = 0;
    const completion = { committed: false };

    function requestCancel() {
      controller.abort();
      thread?.requestCancel();
    }

    async function checkCancellation() {
      if (await repository.isCancelRequested(run.id)) requestCancel();
    }

    async function tick() {
      await checkCancellation();
      const current = now();
      const active = await repository.updateProgressAndHeartbeat(run.id, progressPercent, current);

      if (!active) {
        requestCancel();

        return;
      }
      await progressBus.publish({
        type: 'progress',
        runId: run.id,
        userId: payload.userId,
        progressPercent,
        updatedAt: current.toISOString(),
      });
    }

    function logTerminal(status: 'completed' | 'failed' | 'cancelled', failureCode?: string) {
      const enqueued = Date.parse(payload.enqueuedAt);

      logger.info(
        {
          event: `backtest.${status}`,
          runId: run.id,
          userId: payload.userId,
          pair: run.pair,
          timeframe: run.timeframe,
          strategyKind: run.strategyKind,
          engineVersion: ENGINE_VERSION,
          candleCount,
          missingCandleCount,
          status,
          failureCode,
          queueWaitMs: Number.isFinite(enqueued) ? Math.max(0, started - enqueued) : 0,
          candleFetchMs,
          workerThreadMs,
          durationMs: Math.max(0, now().getTime() - started),
        },
        'The Backtest job finished.',
      );
    }

    async function finish(outcome: BacktestThreadOutcome) {
      const endedAt = now();
      let changed: boolean;

      if (outcome.status === 'completed') {
        changed = await repository.commitCompleted(
          run.id,
          {
            engine: {
              ...outcome.output,
              equityCurve: downsampleSeries(outcome.output.equityCurve),
            },
            supportLevel,
            resistanceLevel,
            priceSeries,
          },
          endedAt,
        );
        missingCandleCount = outcome.output.missingCandleCount;
      } else if (outcome.status === 'cancelled') {
        changed = await repository.commitCancelled(run.id, endedAt);
      } else {
        changed = await repository.commitFailed(run.id, outcome.code, outcome.message, endedAt);
      }

      if (!changed) return;
      completion.committed = true;
      logTerminal(outcome.status, outcome.status === 'failed' ? outcome.code : undefined);
      const terminal = await repository.loadRun(run.id);

      if (!terminal) throw new Error('The committed Backtest run is absent.');
      await progressBus.publish({
        type: outcome.status,
        runId: run.id,
        userId: payload.userId,
        run: terminal,
      });
    }

    try {
      const parsed = executableStrategyDefinitionSchema.safeParse(snapshot.definition);

      if (!parsed.success)
        throw new BacktestEngineError(
          'INVALID_STRATEGY_RULES',
          'The saved strategy definition is invalid.',
        );
      const definition = parsed.data;
      const blocks = definition.kind === 'composite' ? definition.blocks : [definition];
      const warmupCount = Math.max(
        ...blocks.map((block) => defaultStrategyRegistry.require(block.kind).getWarmupBars(block)),
      );
      const config = engineBacktestConfigSchema.parse({
        pair: run.pair,
        timeframe: run.timeframe,
        capitalUsd: run.capitalUsd,
        feePercent: run.feePercent,
        slippageBps: run.slippageBps,
        warmupCount,
      });

      if (snapshot.cancelRequested) requestCancel();
      await repository.updateProgressAndHeartbeat(run.id, progressPercent, now());
      unsubscribe = await progressBus.subscribe((event) => {
        if (
          event.type !== 'cancel_requested' ||
          event.runId !== run.id ||
          event.userId !== payload.userId
        )
          return;
        cancelPending = cancelPending.then(checkCancellation).catch((error: unknown) => {
          execution.failure =
            error instanceof Error
              ? error
              : new Error('The progress update failed.', { cause: error });
          requestCancel();
        });
      });
      timer = setInterval(() => {
        if (execution.pending) return;
        execution.pending = tick()
          .catch((error: unknown) => {
            execution.failure =
              error instanceof Error
                ? error
                : new Error('The progress update failed.', { cause: error });
            requestCancel();
          })
          .finally(() => {
            execution.pending = undefined;
          });
      }, 1000);
      await checkCancellation();

      if (controller.signal.aborted) {
        await finish({ status: 'cancelled', forced: false, workerThreadMs: 0 });

        return;
      }
      const fetchStarted = now().getTime();

      candleFetchStarted = fetchStarted;
      logger.info(
        {
          event: 'backtest.started',
          runId: run.id,
          userId: payload.userId,
          pair: run.pair,
          timeframe: run.timeframe,
          strategyKind: run.strategyKind,
          engineVersion: ENGINE_VERSION,
        },
        'The Backtest job started.',
      );
      const loaded = await loadHistoricalCandles({
        source: candleSource,
        pair: run.pair,
        timeframe: run.timeframe,
        fromDate: run.from,
        toDate: run.to,
        warmupCount,
        maxCandles: config.maxCandles,
        signal: controller.signal,
      });

      candleFetchMs = Math.max(0, now().getTime() - fetchStarted);
      candleCount = loaded.candles.length;
      const closes = loaded.candles.map((candle) => candle.close);
      const ma20 = calculateSma(closes, 20);
      const ma50 = calculateSma(closes, 50);
      const tradingIndices: number[] = [];
      let minLow = Infinity;
      let maxHigh = 0;

      for (let index = 0; index < loaded.candles.length; index += 1) {
        const candle = loaded.candles[index];

        if (!candle || candle.openTime < loaded.tradingStartTimeMs) continue;
        tradingIndices.push(index);

        if (candle.low < minLow) minLow = candle.low;

        if (candle.high > maxHigh) maxHigh = candle.high;
      }
      supportLevel = minLow;
      resistanceLevel = maxHigh;
      const sampledIndices = downsampleSeries(tradingIndices);

      priceSeries = sampledIndices.flatMap((index) => {
        const candle = loaded.candles[index];

        if (!candle) return [];

        return [
          {
            timeSec: Math.floor(candle.openTime / 1000),
            open: candle.open,
            high: candle.high,
            low: candle.low,
            close: candle.close,
            volume: candle.volume,
            ma20: ma20[index] ?? null,
            ma50: ma50[index] ?? null,
          },
        ];
      });
      logger.info(
        {
          event: 'backtest.candles_loaded',
          runId: run.id,
          userId: payload.userId,
          candleCount,
          candleFetchMs,
        },
        'The historical candles loaded.',
      );
      controller.signal.throwIfAborted();
      const newsLookbacks = blocks.flatMap((block) => {
        if (block.kind === 'news_sentiment') return [block.lookbackHours];

        if (block.kind !== 'rule_set') return [];

        return [block.entryLong, block.entryShort, block.exitLong, block.exitShort]
          .flatMap((group) => group?.conditions ?? [])
          .flatMap((node) => ('kind' in node ? [node] : node.conditions))
          .filter((leaf) => leaf.kind === 'news_sentiment')
          .map((leaf) => leaf.lookbackHours);
      });
      const firstCandle = loaded.candles[0];
      const lastCandle = loaded.candles.at(-1);
      const newsItems =
        newsLookbacks.length > 0 && newsSentimentSource && firstCandle && lastCandle
          ? await newsSentimentSource.listSentimentForBacktest({
              asset: newsAssetSchema.parse(run.pair.replace(/USDT$/, '')),
              fromMs: firstCandle.openTime - Math.max(...newsLookbacks) * 3_600_000,
              toMs: lastCandle.openTime,
              ...(newsSentimentVersion ?? {}),
            })
          : undefined;

      controller.signal.throwIfAborted();
      thread = threadRunner({
        ...(newsItems ? { newsItems } : {}),
        definition,
        config,
        candles: loaded.candles,
        onProgress(percent) {
          if (Number.isFinite(percent))
            progressPercent = Math.max(
              progressPercent,
              Math.min(100, Math.max(0, Math.floor(percent))),
            );
        },
      });
      const outcome = await thread.result;

      workerThreadMs = outcome.workerThreadMs;

      if (execution.pending) await execution.pending;

      if (execution.failure) throw execution.failure;
      await finish(outcome);
    } catch (error) {
      if (candleFetchStarted !== undefined && candleFetchMs === 0) {
        candleFetchMs = Math.max(0, now().getTime() - candleFetchStarted);
      }

      if (completion.committed) throw error;

      if (controller.signal.aborted && !execution.failure) {
        await finish({ status: 'cancelled', forced: false, workerThreadMs });
      } else {
        logger.error(
          { err: error, runId: run.id, userId: payload.userId },
          'The Backtest job failed.',
        );
        await finish({
          status: 'failed',
          code: error instanceof BacktestEngineError ? error.code : 'WORKER_ERROR',
          message:
            error instanceof BacktestEngineError
              ? error.message
              : 'The Backtest worker could not finish the run.',
          workerThreadMs,
        });
      }
    } finally {
      if (timer) clearInterval(timer);
      await execution.pending;
      await cancelPending;
      await unsubscribe?.();
    }
  };
}
