import { useId } from 'react';
import {
  marketTimeframeSchema,
  type MarketPair,
  type MarketTimeframe,
  type RealtimeSignalValue,
} from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import { useCandleHistory, useRealtimeSignals } from '~/hooks/useMarketData';
import { useRetryFocus } from '~/hooks/useRetryFocus';
import { CandlestickChart } from './CandlestickChart';
import { formatDateTime } from '~/utils/market-chart';

function signalBadgeVariant(signal: RealtimeSignalValue): 'success' | 'destructive' | 'secondary' {
  if (signal === 'BUY') return 'success';

  if (signal === 'SELL') return 'destructive';

  return 'secondary';
}

export function MarketChartCard({
  chartId,
  pair,
  timeframe,
  onTimeframeChange,
  live,
  strategyId = null,
  signalsPaused = false,
}: {
  chartId: number;
  pair: MarketPair;
  timeframe: MarketTimeframe;
  onTimeframeChange: (id: number, timeframe: MarketTimeframe) => void;
  live: boolean;
  strategyId?: string | null;
  signalsPaused?: boolean;
}) {
  const query = useCandleHistory(pair, timeframe, live);
  const signalQuery = useRealtimeSignals(pair, timeframe, strategyId, live);
  const valuesId = useId();
  const history = query.data;
  const signalSnapshot = signalQuery.data;
  const paused = signalsPaused || !live;
  const last = history?.candles.at(-1);
  const loading = query.isFetching && !history;
  // The status element stays in the DOM and only its text changes, so assistive technology
  // announces each change without a focus move (MK-48).
  const status = loading
    ? 'Loading candles…'
    : query.isError
      ? 'Cannot load candle history.'
      : history && !last
        ? 'No candle history for this selection.'
        : '';
  // A retry without data puts the query back to pending. Keep the Retry button from the first error
  // until data arrives, so it keeps focus while the retry loads (MK-38, MK-46).
  const showRetry = !history && query.errorUpdateCount > 0;
  const { containerRef, onRetry } = useRetryFocus<HTMLDivElement>(showRetry);

  return (
    <Card
      ref={containerRef}
      role="region"
      tabIndex={-1}
      aria-label={`Chart ${chartId}`}
      className="min-w-0 gap-3 py-4 outline-none"
    >
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold">{pair}</h2>
            <Badge variant="secondary">Chart {chartId}</Badge>
          </div>
          <div className="flex h-6 items-center">
            {paused ? (
              <Badge variant="outline" aria-label={`Chart ${chartId} signal paused`}>
                Signals paused
              </Badge>
            ) : signalSnapshot && !signalQuery.isError ? (
              <Badge
                variant={signalBadgeVariant(signalSnapshot.latestSignal)}
                aria-label={`Chart ${chartId} signal ${signalSnapshot.latestSignal}`}
              >
                {signalSnapshot.latestSignal}
                {signalSnapshot.provisional ? ' (provisional)' : ''}
              </Badge>
            ) : (
              <Badge variant="outline">
                {signalQuery.isError ? 'Signals unavailable' : 'Loading signals...'}
              </Badge>
            )}
          </div>
        </div>
        <Select
          value={timeframe}
          onValueChange={(value) => {
            onTimeframeChange(chartId, marketTimeframeSchema.parse(value));
          }}
        >
          <SelectTrigger aria-label={`Timeframe for chart ${chartId}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {marketTimeframeSchema.options.map((option) => (
                <SelectItem
                  className="data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                  key={option}
                  value={option}
                >
                  {option}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="relative flex flex-col gap-3 px-4">
        <div
          className="pointer-events-none absolute inset-x-4 top-14 z-10 max-h-16 overflow-y-auto text-xs [&_button]:pointer-events-auto [&:not(:empty)]:rounded-md [&:not(:empty)]:bg-card/95 [&:not(:empty)]:p-2"
          role="status"
          aria-live="polite"
        >
          {status ? <p>{status}</p> : null}
          {signalQuery.isError ? (
            <div className="flex items-center justify-between gap-2">
              <span>Cannot update signals.</span>
              <Button
                className="h-9"
                variant="outline"
                disabled={signalQuery.isFetching}
                onClick={() => void signalQuery.refetch()}
              >
                Retry signals
              </Button>
            </div>
          ) : (
            (signalSnapshot?.fallbackNotice ?? '')
          )}
        </div>
        <div className="relative min-h-[420px]">
          {loading ? <Skeleton className="h-[420px] w-full" /> : null}
          {showRetry ? (
            // aria-disabled keeps focus on the button while the retry loads (MK-38).
            <Button
              variant="outline"
              className="absolute top-36 left-0 h-9 self-start aria-disabled:pointer-events-none aria-disabled:opacity-50"
              aria-disabled={query.isFetching}
              onClick={(event) => {
                if (query.isFetching) return;
                onRetry(event.currentTarget);
                void query.refetch();
              }}
            >
              {query.isFetching ? 'Retrying…' : `Retry chart ${chartId}`}
            </Button>
          ) : null}
          {history && last ? (
            <CandlestickChart
              history={history}
              signal={signalSnapshot}
              signalState={paused ? 'paused' : signalQuery.isError ? 'unavailable' : undefined}
              chartId={chartId}
              describedBy={valuesId}
            />
          ) : null}
        </div>
        <div className="h-4 overflow-hidden">
          {history ? (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">Data time {formatDateTime(history.dataTime)}</span>
              <span className="font-medium">{timeframe}</span>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
