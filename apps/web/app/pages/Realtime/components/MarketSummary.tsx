import type { MarketPair } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { useMarketSummary } from '~/hooks/useMarketData';
import { useRetryFocus } from '~/hooks/useRetryFocus';
import { cn } from '~/utils/cn';
import { formatPrice } from '~/utils/market-chart';

/**
 * Pair information and its data status only. MA and volume depend on the chart timeframe, so they
 * stay on each chart (docs/UCs/market-data.md, MK-29, MK-60).
 */
export function MarketSummary({ pair, live }: { pair: MarketPair; live: boolean }) {
  const summary = useMarketSummary(pair, live);
  const loading = summary.isFetching && !summary.data;
  const status = loading
    ? 'Loading market summary…'
    : summary.isError
      ? 'Cannot load the market summary.'
      : '';
  // Same rule as the chart Retry: keep the button from the first error until data arrives.
  const showRetry = !summary.data && summary.errorUpdateCount > 0;
  const { containerRef, onRetry } = useRetryFocus<HTMLDivElement>(showRetry);

  return (
    <Card
      ref={containerRef}
      role="region"
      tabIndex={-1}
      aria-label="Market summary"
      className="h-fit min-w-0 gap-3 py-4 outline-none"
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-4">
        <h2 className="font-semibold">Market summary</h2>
        <Badge variant="secondary">{pair}</Badge>
      </CardHeader>
      <CardContent className="relative flex min-h-[92px] flex-col gap-3 px-4">
        <p
          role="status"
          aria-live="polite"
          className={status ? 'absolute inset-x-4 bottom-0 text-xs' : 'sr-only'}
        >
          {status}
        </p>
        {showRetry ? (
          <Button
            variant="outline"
            className="absolute top-6 left-4 h-9 self-start aria-disabled:pointer-events-none aria-disabled:opacity-50"
            aria-disabled={summary.isFetching}
            onClick={(event) => {
              if (summary.isFetching) return;
              onRetry(event.currentTarget);
              void summary.refetch();
            }}
          >
            {summary.isFetching ? 'Retrying…' : 'Retry summary'}
          </Button>
        ) : null}
        {summary.data ? (
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Last price</dt>
            <dd
              className="text-right font-mono whitespace-nowrap tabular-nums"
              aria-label="Last price"
            >
              {formatPrice(pair, summary.data.lastPrice)} USDT
            </dd>
            <dt className="text-muted-foreground">Change (24h)</dt>
            <dd
              aria-label="Change 24h"
              className={cn(
                'text-right font-mono whitespace-nowrap tabular-nums',
                summary.data.change24hPercent > 0 && 'text-success',
                summary.data.change24hPercent < 0 && 'text-destructive',
              )}
            >
              {summary.data.change24hPercent > 0 ? '+' : ''}
              {summary.data.change24hPercent.toFixed(2)}%
            </dd>
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}
