import { useId, useMemo } from 'react';
import type { CandleHistory } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { useCandlestickChart } from '~/hooks/useCandlestickChart';
import { formatDateTime, formatPrice, formatVolume, toChartSeries } from '~/utils/market-chart';

/**
 * Chart canvas with a fixed-height OHLCV + MA(20) readout bar. `describedBy` names the readout
 * element for screen readers (MK-47). Shows the hovered or keyboard-selected candle when active
 * and falls back to the latest candle when idle to avoid vertical layout shift (MK-41).
 */
export function CandlestickChart({
  history,
  describedBy,
  chartId,
}: {
  history: CandleHistory;
  describedBy: string;
  chartId?: number;
}) {
  const { containerRef, selected, onKeyDown } = useCandlestickChart(history);
  const hintId = useId();
  const ma20 = useMemo(() => toChartSeries(history).ma20, [history]);
  const visibleCandles = useMemo(
    () => history.candles.slice(history.warmupCount),
    [history.candles, history.warmupCount],
  );
  const selectedCandle =
    selected === null
      ? undefined
      : visibleCandles.find((candidate) => candidate.openTime === selected);
  const latestCandle = visibleCandles.at(-1) ?? history.candles.at(-1);
  const activeCandle = selectedCandle ?? latestCandle;
  const ma = activeCandle
    ? ma20.find((point) => point.time * 1000 === activeCandle.openTime)
    : undefined;
  const price = (value: number) => formatPrice(history.pair, value);
  const readoutLabel = selectedCandle
    ? 'Selected candle'
    : chartId !== undefined
      ? `Chart ${chartId} values`
      : 'Chart values';

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        id={describedBy}
        aria-label={readoutLabel}
        className="flex h-7 items-center gap-x-3 overflow-x-auto text-xs whitespace-nowrap tabular-nums"
      >
        {activeCandle ? (
          <>
            <span className="text-muted-foreground">{formatDateTime(activeCandle.openTime)}</span>
            {!activeCandle.isClosed ? (
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                Open
              </Badge>
            ) : null}
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">O</span>
              <span className="font-mono text-foreground">{price(activeCandle.open)}</span>
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">H</span>
              <span className="font-mono text-foreground">{price(activeCandle.high)}</span>
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">L</span>
              <span className="font-mono text-foreground">{price(activeCandle.low)}</span>
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">C</span>
              <span className="font-mono text-foreground">{price(activeCandle.close)}</span>
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">V</span>
              <span className="font-mono text-foreground">{formatVolume(activeCandle.volume)}</span>
            </span>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-muted-foreground">MA(20)</span>
              <span className="font-mono text-foreground">
                {ma
                  ? `${price(ma.value)}${activeCandle.isClosed ? '' : ' (provisional)'}`
                  : 'Not enough data'}
              </span>
            </span>
          </>
        ) : null}
      </div>
      <div
        ref={containerRef}
        role="group"
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={`${history.pair} ${history.timeframe} candlesticks, volume and MA(20)`}
        aria-describedby={`${describedBy} ${hintId}`}
        className="h-[280px] min-w-0 rounded-md bg-card text-card-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      />
      <span id={hintId} className="sr-only">
        Left and Right arrows select a candle. Plus and minus zoom.
      </span>
    </div>
  );
}
