import {
  candleHistoryInputSchema,
  marketSummaryInputSchema,
  realtimeSignalSnapshotInputSchema,
} from '@crypto-force/shared';
import type { RequestHandler } from 'express';
import { AppError } from '../../errors/app-error';
import type { createMarketDataService } from '../../services/market-data.service';
import type { RealtimeSignalService } from '../../services/realtime-signal.service';

export function createMarketDataController(
  service: ReturnType<typeof createMarketDataService>,
  realtimeSignalService?: RealtimeSignalService,
) {
  const candles: RequestHandler = async (req, res) => {
    const input = candleHistoryInputSchema.safeParse(req.query);

    if (!input.success) throw new AppError(400, 'INVALID_QUERY', 'The query is not valid.');
    res.json(await service.getCandleHistory(input.data));
  };
  const summary: RequestHandler = async (req, res) => {
    const input = marketSummaryInputSchema.safeParse(req.query);

    if (!input.success) throw new AppError(400, 'INVALID_QUERY', 'The query is not valid.');
    res.json(await service.getMarketSummary(input.data.pair));
  };
  const signals: RequestHandler = async (req, res) => {
    if (!realtimeSignalService) {
      throw new AppError(503, 'SIGNALS_UNAVAILABLE', 'Realtime signals are not configured.');
    }
    const input = realtimeSignalSnapshotInputSchema.safeParse(req.query);

    if (!input.success) throw new AppError(400, 'INVALID_QUERY', 'The query is not valid.');
    const locals: Record<string, unknown> = res.locals;
    const userId = locals.userId;

    if (typeof userId !== 'string' || userId === '') {
      throw new AppError(401, 'UNAUTHENTICATED', 'The session is not valid.');
    }
    res.json(
      await realtimeSignalService.getSignalSnapshot({
        userId,
        pair: input.data.pair,
        timeframe: input.data.timeframe,
        strategyId: input.data.strategyId,
      }),
    );
  };

  return { candles, summary, signals };
}
