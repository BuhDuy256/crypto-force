import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  marketPairPriceDecimals,
  type CandleHistory,
  type RealtimeOverlayTone,
  type RealtimeSignalSnapshot,
} from '@crypto-force/shared';
import { formatDateTime, toChartSeries } from '~/utils/market-chart';

/** Chart time values are UTC seconds (toChartSeries); labels use the device time zone (MK-43). */
function timeLabel(time: Time, options: Intl.DateTimeFormatOptions) {
  return typeof time === 'number'
    ? new Intl.DateTimeFormat('en-US', { hourCycle: 'h23', ...options }).format(time * 1000)
    : '';
}

function overlayColor(style: CSSStyleDeclaration, tone: RealtimeOverlayTone): string {
  switch (tone) {
    case 'primary':
      return style.getPropertyValue('--warning').trim() || '#f59e0b';
    case 'secondary':
      return style.getPropertyValue('--info').trim() || '#38bdf8';
    case 'upper':
      return style.getPropertyValue('--chart-2').trim() || '#38bdf8';
    case 'lower':
      return style.getPropertyValue('--chart-4').trim() || '#a78bfa';
    case 'support':
      return style.getPropertyValue('--success').trim() || '#22c55e';
    case 'resistance':
      return style.getPropertyValue('--destructive').trim() || '#ef4444';
  }
}

function overlayLineStyle(tone: RealtimeOverlayTone): LineStyle {
  if (tone === 'support' || tone === 'resistance') return LineStyle.Dashed;

  return LineStyle.Solid;
}

/**
 * Draws the visible candles, volume, dynamic strategy overlays (falling back to MA(20)), and
 * BUY/SELL signal markers of one history. Returns the open time of the candle that the pointer or
 * the keyboard selected, so the card can show its values (MK-41).
 */
export function useCandlestickChart(history: CandleHistory, signal?: RealtimeSignalSnapshot) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instance = useRef<{
    chart: IChartApi;
    candles: ISeriesApi<'Candlestick'>;
    volume: ISeriesApi<'Histogram'>;
    markers: ISeriesMarkersPluginApi<Time>;
    overlays: Map<string, ISeriesApi<'Line'>>;
    colors: {
      success: string;
      destructive: string;
      style: CSSStyleDeclaration;
    };
  } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const selectedTime = useRef<number | null>(null);
  const selection = useRef<string | null>(null);
  const series = useRef<ReturnType<typeof toChartSeries>>({ candles: [], volume: [], ma20: [] });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;
    selection.current = null;
    const style = getComputedStyle(container);
    const success = style.getPropertyValue('--success').trim();
    const destructive = style.getPropertyValue('--destructive').trim();
    const chart = createChart(container, {
      height: 280,
      layout: {
        background: { type: ColorType.Solid, color: style.backgroundColor },
        textColor: style.color,
        attributionLogo: true,
      },
      localization: {
        timeFormatter: (time: Time) => formatDateTime(Number(time) * 1000),
      },
      timeScale: {
        timeVisible: true,
        tickMarkFormatter: (time: Time) =>
          timeLabel(time, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
      },
      grid: {
        vertLines: { color: style.getPropertyValue('--border').trim() },
        horzLines: { color: style.getPropertyValue('--border').trim() },
      },
    });
    // Rising candles have an empty body and falling candles a filled body, so the direction does
    // not depend on color alone (MK-49).
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: 'rgba(0, 0, 0, 0)',
      downColor: destructive,
      borderVisible: true,
      borderUpColor: success,
      borderDownColor: destructive,
      wickUpColor: success,
      wickDownColor: destructive,
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      color: style.getPropertyValue('--info').trim(),
      priceScaleId: 'volume',
    });

    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.25 } });
    const markers = createSeriesMarkers(candles, []);

    chart.subscribeCrosshairMove((param) => {
      selectedTime.current = typeof param.time === 'number' ? param.time * 1000 : null;
      setSelected(selectedTime.current);
    });
    instance.current = {
      chart,
      candles,
      volume,
      markers,
      overlays: new Map(),
      colors: { success, destructive, style },
    };
    const observer = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth });
    });

    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      instance.current = null;
    };
  }, []);

  useEffect(() => {
    if (!instance.current) return;
    const key = `${history.pair}:${history.timeframe}`;
    const sameSelection = selection.current === key;
    const timeScale = instance.current.chart.timeScale();
    const range = timeScale.getVisibleRange();
    const logicalRange = timeScale.getVisibleLogicalRange();
    const previousPoints = series.current.candles;
    const lastTime = previousPoints.at(-1)?.time;
    const followsLast =
      range && typeof range.to === 'number' && lastTime !== undefined && range.to >= lastTime;
    const selectedBefore = selectedTime.current;
    const digits = marketPairPriceDecimals[history.pair];
    const priceFormat = { type: 'price', precision: digits, minMove: 10 ** -digits } as const;

    series.current = toChartSeries(history);
    instance.current.candles.applyOptions({ priceFormat });
    instance.current.candles.setData(series.current.candles);
    instance.current.volume.setData(series.current.volume);
    performance.mark('market-data:apply', {
      detail: { pair: history.pair, timeframe: history.timeframe, ...series.current },
    });
    performance.clearMarks('market-data:apply');

    if (!sameSelection) {
      timeScale.fitContent();
      instance.current.chart.clearCrosshairPosition();
      selectedTime.current = null;
      setSelected(null);
    } else {
      if (followsLast && logicalRange) {
        const shift = series.current.candles.length - previousPoints.length;

        timeScale.setVisibleLogicalRange({
          from: logicalRange.from + shift,
          to: logicalRange.to + shift,
        });
      } else if (logicalRange && lastTime !== undefined) {
        const anchor = series.current.candles.findIndex((point) => point.time === lastTime);

        if (anchor >= 0) {
          const shift = anchor - (previousPoints.length - 1);

          timeScale.setVisibleLogicalRange({
            from: logicalRange.from + shift,
            to: logicalRange.to + shift,
          });
        } else if (range) {
          timeScale.setVisibleRange(range);
        }
      }
      const point = series.current.candles.find((item) => item.time * 1000 === selectedBefore);

      if (point) {
        instance.current.chart.setCrosshairPosition(
          point.close,
          point.time,
          instance.current.candles,
        );
        selectedTime.current = selectedBefore;
        setSelected(selectedBefore);
      } else {
        instance.current.chart.clearCrosshairPosition();
        selectedTime.current = null;
        setSelected(null);
      }
    }
    selection.current = key;
  }, [history]);

  // Sync dynamic strategy overlays and BUY/SELL markers without resetting the visible range.
  useEffect(() => {
    const current = instance.current;

    if (!current) return;
    const digits = marketPairPriceDecimals[history.pair];
    const priceFormat = { type: 'price', precision: digits, minMove: 10 ** -digits } as const;
    const desiredOverlays =
      signal && signal.overlays.length > 0
        ? signal.overlays.map((overlay) => ({
            id: overlay.id,
            tone: overlay.tone,
            points: overlay.points.map((point) => ({
              time: (point.openTime / 1000) as UTCTimestamp,
              value: point.value,
            })),
          }))
        : [
            {
              id: 'fallback-ma-20',
              tone: 'primary' as const,
              points: toChartSeries(history).ma20,
            },
          ];

    const desiredIds = new Set(desiredOverlays.map((overlay) => overlay.id));

    for (const [id, lineSeries] of current.overlays) {
      if (!desiredIds.has(id)) {
        current.chart.removeSeries(lineSeries);
        current.overlays.delete(id);
      }
    }

    for (const overlay of desiredOverlays) {
      let lineSeries = current.overlays.get(overlay.id);

      if (!lineSeries) {
        lineSeries = current.chart.addSeries(LineSeries, {
          color: overlayColor(current.colors.style, overlay.tone),
          lineWidth: 2,
          lineStyle: overlayLineStyle(overlay.tone),
        });
        current.overlays.set(overlay.id, lineSeries);
      }
      lineSeries.applyOptions({
        priceFormat,
        color: overlayColor(current.colors.style, overlay.tone),
        lineStyle: overlayLineStyle(overlay.tone),
      });
      lineSeries.setData(overlay.points);
    }

    const visibleTimes = new Set(
      history.candles.slice(history.warmupCount).map((candle) => candle.openTime),
    );
    const chartMarkers: SeriesMarker<Time>[] = (signal?.markers ?? [])
      .filter((marker) => visibleTimes.has(marker.openTime))
      .map((marker) => ({
        time: (marker.openTime / 1000) as UTCTimestamp,
        position: marker.signal === 'BUY' ? 'belowBar' : 'aboveBar',
        shape: marker.signal === 'BUY' ? 'arrowUp' : 'arrowDown',
        color: marker.signal === 'BUY' ? current.colors.success : current.colors.destructive,
        text: marker.signal,
      }));

    current.markers.setMarkers(chartMarkers);
  }, [history, signal]);

  /**
   * Keyboard access to the chart functions (MK-46): Left/Right/Home/End select a candle, + and -
   * zoom in and out. The visible range follows the selected candle.
   */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = instance.current;
    const points = series.current.candles;

    if (!current || points.length === 0) return;
    const timeScale = current.chart.timeScale();
    const range = timeScale.getVisibleLogicalRange();

    if ((event.key === '+' || event.key === '=' || event.key === '-') && range) {
      event.preventDefault();
      const center = (range.from + range.to) / 2;
      const half = ((range.to - range.from) / 2) * (event.key === '-' ? 1.5 : 1 / 1.5);

      timeScale.setVisibleLogicalRange({ from: center - half, to: center + half });

      return;
    }
    const index = points.findIndex((point) => point.time * 1000 === selected);
    const last = points.length - 1;
    const next =
      event.key === 'ArrowLeft'
        ? Math.max(0, (index === -1 ? last : index) - 1)
        : event.key === 'ArrowRight'
          ? Math.min(last, index === -1 ? last : index + 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;

    if (next === undefined) return;
    event.preventDefault();
    const point = points[next];

    if (!point) return;

    if (range && (next < range.from || next > range.to)) {
      const shift = next < range.from ? next - range.from : next - range.to;

      timeScale.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
    }
    current.chart.setCrosshairPosition(point.close, point.time, current.candles);
    selectedTime.current = point.time * 1000;
    setSelected(selectedTime.current);
  }

  return { containerRef, selected, onKeyDown };
}
