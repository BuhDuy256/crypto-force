import { useId, useMemo } from 'react';
import type { CandleHistory, RealtimeSignalSnapshot } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { useCandlestickChart } from '~/hooks/useCandlestickChart';
import { formatDateTime, formatPrice, formatVolume, toChartSeries } from '~/utils/market-chart';

/**
 * Chart canvas with a fixed-height OHLCV and overlay readout. `describedBy` names the readout
 * element for screen readers (MK-47). Shows the hovered or keyboard-selected candle when active
 * and falls back to the latest candle when idle to avoid vertical layout shift (MK-41).
 */
export function CandlestickChart({
  history,
  signal,
  signalState,
  describedBy,
  chartId,
}: {
  history: CandleHistory;
  signal?: RealtimeSignalSnapshot | undefined;
  signalState?: 'paused' | 'unavailable' | undefined;
  describedBy: string;
  chartId?: number;
}) {
  const { containerRef, selected, onKeyDown } = useCandlestickChart(history, signal);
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
  const price = (value: number) => formatPrice(history.pair, value);
  const overlayReadouts = useMemo(() => {
    if (!activeCandle) return [];

    if (signal && signal.overlays.length > 0) {
      return signal.overlays.map((overlay) => {
        const point = overlay.points.find(
          (candidate) => candidate.openTime === activeCandle.openTime,
        );

        return {
          id: overlay.id,
          label: overlay.label,
          value: point?.value,
        };
      });
    }

    const ma = ma20.find((point) => point.time * 1000 === activeCandle.openTime);

    return [{ id: 'ma-20', label: 'MA(20)', value: ma?.value }];
  }, [activeCandle, ma20, signal]);

  const readoutLabel = selectedCandle
    ? 'Selected candle'
    : chartId !== undefined
      ? `Chart ${chartId} values`
      : 'Chart values';
  const signalDescription = signalState
    ? `, signals ${signalState}`
    : signal
      ? `, signal ${signal.latestSignal}${signal.provisional ? ' provisional' : ''}`
      : '';
  const metrics = activeCandle
    ? [
        { label: 'O', value: price(activeCandle.open) },
        { label: 'H', value: price(activeCandle.high) },
        { label: 'L', value: price(activeCandle.low) },
        { label: 'C', value: price(activeCandle.close) },
        { label: 'V', value: formatVolume(activeCandle.volume) },
        ...overlayReadouts.map((overlay) => ({
          label: overlay.label,
          value: overlay.value !== undefined ? price(overlay.value) : 'Not enough data',
        })),
      ]
    : [];

  return (
    <div className="@container flex min-w-0 flex-col gap-2">
      <div className="flex h-9 min-w-0 items-center justify-between gap-2">
        <span className="truncate font-mono text-lg font-semibold tabular-nums">
          {activeCandle ? price(activeCandle.close) : '?'}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {selectedCandle
            ? 'Selected candle'
            : activeCandle?.isClosed
              ? 'Closed candle'
              : 'Open candle'}
        </span>
      </div>
      <div
        ref={containerRef}
        role="group"
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={`${history.pair} ${history.timeframe} candlesticks, volume and overlays${signalDescription}`}
        aria-describedby={`${describedBy} ${hintId}`}
        className="h-[280px] min-w-0 rounded-md bg-card text-card-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      />
      <div
        id={describedBy}
        aria-label={readoutLabel}
        className="min-w-0 border-t pt-2 text-xs tabular-nums"
      >
        <dl className="grid h-12 min-w-0 grid-cols-3 content-start gap-x-3 gap-y-2 overflow-y-auto @min-[720px]:grid-cols-6">
          {metrics.map((metric) => (
            <div key={metric.label} className="flex min-w-0 items-baseline gap-1.5">
              <dt className="shrink-0 text-muted-foreground">{metric.label}</dt>
              <dd className="truncate font-mono" title={metric.value}>
                {metric.value}
              </dd>
            </div>
          ))}
        </dl>
        <details className="mt-1 text-muted-foreground">
          <summary className="w-fit cursor-pointer rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Details
          </summary>
          {activeCandle ? (
            <div className="flex min-w-0 flex-col gap-2 py-2">
              <span>{formatDateTime(activeCandle.openTime)}</span>
              <Badge variant="outline" className="w-fit">
                {activeCandle.isClosed ? 'Closed' : 'Open (provisional)'}
              </Badge>
              <dl className="grid min-w-0 grid-cols-2 gap-2">
                {metrics.map((metric) => (
                  <div key={metric.label} className="min-w-0">
                    <dt>{metric.label}</dt>
                    <dd className="font-mono break-all text-foreground">{metric.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </details>
      </div>
      <span id={hintId} className="sr-only">
        Left and Right arrows select a candle. Plus and minus zoom.
      </span>
    </div>
  );
}
