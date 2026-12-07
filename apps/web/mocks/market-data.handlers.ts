import {
  candleHistoryInputSchema,
  marketPairSchema,
  realtimeSignalSnapshotInputSchema,
  realtimeSignalSnapshotSchema,
} from '@crypto-force/shared';
import { http, HttpResponse } from 'msw';
import { candleFixture, summaryFixture } from './fixtures/market-data';

export const marketDataHandlers = [
  http.get('/api/market-data/candles', ({ request }) => {
    const input = candleHistoryInputSchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );

    if (!input.success)
      return HttpResponse.json({ message: 'Invalid market selection.' }, { status: 400 });

    return HttpResponse.json(candleFixture(input.data.pair, input.data.timeframe));
  }),
  http.get('/api/market-data/summary', ({ request }) => {
    const pair = marketPairSchema.safeParse(new URL(request.url).searchParams.get('pair'));

    if (!pair.success)
      return HttpResponse.json({ message: 'Invalid market pair.' }, { status: 400 });

    return HttpResponse.json(summaryFixture(pair.data));
  }),
  http.get('/api/market-data/signals', ({ request }) => {
    const input = realtimeSignalSnapshotInputSchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );

    if (!input.success)
      return HttpResponse.json({ message: 'Invalid signal selection.' }, { status: 400 });

    const history = candleFixture(input.data.pair, input.data.timeframe);
    const visible = history.candles.slice(history.warmupCount);
    const last = visible.at(-1);

    return HttpResponse.json(
      realtimeSignalSnapshotSchema.parse({
        pair: input.data.pair,
        timeframe: input.data.timeframe,
        strategyId: input.data.strategyId ?? null,
        strategyName: 'MA Crossover (built-in)',
        strategyKind: input.data.strategyId ? 'strategy' : 'builtin',
        latestSignal: 'BUY',
        provisional: last ? !last.isClosed : false,
        lastEvaluatedOpenTime: last ? last.openTime : null,
        markers: visible
          .filter((candle, index) => candle.isClosed && index > 0 && index % 40 === 0)
          .map((candle, index) => ({
            openTime: candle.openTime,
            signal: index % 2 === 0 ? 'BUY' : 'SELL',
          })),
        overlays: [
          {
            id: 'ma-20',
            label: 'MA(20)',
            tone: 'primary',
            points: visible.map((candle) => ({ openTime: candle.openTime, value: candle.close })),
          },
        ],
        dataTime: history.dataTime,
      }),
    );
  }),
];
