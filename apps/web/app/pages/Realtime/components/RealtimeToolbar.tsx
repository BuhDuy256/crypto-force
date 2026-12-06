import { Pause, Play } from 'lucide-react';
import { marketPairSchema, type MarketPair } from '@crypto-force/shared';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { Button } from '~/components/ui/button';
import type { RealtimeConnectionState } from '~/hooks/useRealtimeWorkspace';
import { cn } from '~/utils/cn';
import { formatDateTime } from '~/utils/market-chart';

interface ConnectionStatusMeta {
  label: string;
  dotClass: string;
  title?: string;
}

function getConnectionStatus(
  state: RealtimeConnectionState,
  pausedAt: number | null,
  disconnectedAt: number | null,
): ConnectionStatusMeta {
  switch (state) {
    case 'live':
      return { label: 'Live', dotClass: 'bg-success' };
    case 'syncing':
      return { label: 'Syncing', dotClass: 'bg-warning' };
    case 'stale':
      return { label: 'Stale data', dotClass: 'bg-warning' };
    case 'reconnecting':
      return {
        label: 'Reconnecting',
        dotClass: 'bg-warning',
        ...(disconnectedAt !== null
          ? { title: `Disconnected at ${formatDateTime(disconnectedAt)}, retrying` }
          : {}),
      };
    case 'disconnected':
      return {
        label: 'Disconnected',
        dotClass: 'bg-destructive',
        ...(disconnectedAt !== null
          ? { title: `Disconnected at ${formatDateTime(disconnectedAt)}` }
          : {}),
      };
    case 'unavailable':
      return {
        label: 'Unavailable',
        dotClass: 'bg-destructive',
        title: 'Data source temporarily unavailable',
      };
    case 'partial_sync':
      return { label: 'Sync incomplete', dotClass: 'bg-warning' };
    case 'limit_exceeded':
      return {
        label: 'Limit reached',
        dotClass: 'bg-destructive',
        title: 'Connection limit reached',
      };
    case 'paused':
      return {
        label: 'Paused',
        dotClass: 'bg-muted-foreground',
        ...(pausedAt !== null ? { title: `Paused at ${formatDateTime(pausedAt)}` } : {}),
      };
  }
}

export function RealtimeToolbar({
  pair,
  onPairChange,
  chartCount,
  onChartCountChange,
  live,
  pausedAt,
  connectionState = live ? 'live' : 'paused',
  disconnectedAt = null,
  isConnectingManual = false,
  onToggleLive,
  onReconnect,
  onResync,
}: {
  pair: MarketPair;
  onPairChange: (pair: MarketPair) => void;
  chartCount: 1 | 2 | 4;
  onChartCountChange: (count: 1 | 2 | 4) => void;
  live: boolean;
  pausedAt: number | null;
  connectionState?: RealtimeConnectionState;
  disconnectedAt?: number | null;
  isConnectingManual?: boolean;
  onToggleLive: () => void;
  onReconnect?: () => void;
  onResync?: () => void;
}) {
  const status = getConnectionStatus(connectionState, pausedAt, disconnectedAt);
  const showReconnect =
    live && (connectionState === 'reconnecting' || connectionState === 'disconnected');
  const showResync = live && connectionState === 'partial_sync';

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Realtime</h1>
        <p className="text-sm text-muted-foreground">Candlesticks, volume and strategy overlays</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div
          data-testid="realtime-connection-status"
          className="flex flex-wrap items-center gap-2 text-sm"
        >
          <span
            role="status"
            aria-live="polite"
            title={status.title}
            className="inline-flex h-9 min-w-[8rem] items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium whitespace-nowrap text-foreground"
          >
            <span
              aria-hidden="true"
              className={cn('size-2 shrink-0 rounded-full', status.dotClass)}
            />
            <span>{status.label}</span>
          </span>
          <Button
            type="button"
            onClick={onToggleLive}
            variant={live ? 'outline' : 'default'}
            aria-pressed={!live}
            className={cn('h-9', !live && 'bg-primary text-primary-foreground hover:bg-primary/90')}
          >
            {live ? (
              <>
                <Pause className="size-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="size-3.5" aria-hidden="true" />
                Resume
              </>
            )}
          </Button>
          {showReconnect && onReconnect ? (
            <Button
              type="button"
              onClick={onReconnect}
              disabled={isConnectingManual}
              variant="outline"
              className="h-9"
            >
              Reconnect
            </Button>
          ) : null}
          {showResync && onResync ? (
            <Button type="button" onClick={onResync} variant="outline" className="h-9">
              Resync
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span id="pair-label" className="text-sm text-muted-foreground">
            Pair
          </span>
          <Select
            value={pair}
            onValueChange={(value) => {
              onPairChange(marketPairSchema.parse(value));
            }}
          >
            <SelectTrigger aria-labelledby="pair-label" className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {marketPairSchema.options.map((option) => (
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
        </div>
        <div className="flex items-center gap-2">
          <span id="chart-count-label" className="text-sm text-muted-foreground">
            Charts
          </span>
          <ToggleGroup
            type="single"
            value={String(chartCount)}
            onValueChange={(value) => {
              if (value === '1' || value === '2' || value === '4')
                onChartCountChange(Number(value) as 1 | 2 | 4);
            }}
            variant="outline"
            aria-labelledby="chart-count-label"
          >
            {[1, 2, 4].map((count) => (
              <ToggleGroupItem
                key={count}
                value={String(count)}
                aria-label={`${count} chart${count === 1 ? '' : 's'}`}
                className="h-9 data-[state=on]:bg-primary data-[state=on]:font-medium data-[state=on]:text-primary-foreground"
              >
                {count}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>
    </div>
  );
}
