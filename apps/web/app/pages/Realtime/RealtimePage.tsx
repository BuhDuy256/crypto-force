import { useState } from 'react';
import { Badge } from '~/components/ui/badge';
import { useRealtimeWorkspace } from '~/hooks/useRealtimeWorkspace';
import { useClearSignalSource, useSetSignalSource, useStrategyList } from '~/hooks/useStrategies';
import { cn } from '~/utils/cn';
import { MarketChartCard } from './components/MarketChartCard';
import { MarketSummary } from './components/MarketSummary';
import { RealtimeToolbar } from './components/RealtimeToolbar';
import { SignalSourcePanel } from './components/SignalSourcePanel';

export function RealtimePage() {
  const [saveError, setSaveError] = useState(false);
  const strategyList = useStrategyList();
  const setSignalSource = useSetSignalSource();
  const clearSignalSource = useClearSignalSource();
  const [selectedOverride, setSelectedOverride] = useState<string | null | undefined>(undefined);
  const items = strategyList.data?.items ?? [];
  const persistedSource = items.find((item) => item.isSignalSource)?.id ?? null;
  const rawStrategyId = selectedOverride === undefined ? persistedSource : selectedOverride;
  const strategyDeleted =
    rawStrategyId !== null &&
    strategyList.data !== undefined &&
    !items.some((item) => item.id === rawStrategyId);
  const activeStrategyId = strategyDeleted ? null : rawStrategyId;
  const fallbackNotice = strategyDeleted
    ? 'The selected strategy was deleted from your library. Showing MA Crossover (built-in).'
    : undefined;

  const workspace = useRealtimeWorkspace(activeStrategyId);
  const signalsPaused =
    !workspace.live ||
    workspace.connectionState === 'disconnected' ||
    workspace.connectionState === 'reconnecting' ||
    workspace.connectionState === 'unavailable';

  function handleSelectSignalSource(nextId: string | null) {
    setSaveError(false);
    setSelectedOverride(nextId);

    if (nextId === null) {
      clearSignalSource.mutate(undefined, {
        onError: () => {
          setSaveError(true);
        },
        onSettled: () => {
          setSelectedOverride(undefined);
        },
      });
    } else {
      setSignalSource.mutate(nextId, {
        onError: () => {
          setSaveError(true);
        },
        onSettled: () => {
          setSelectedOverride(undefined);
        },
      });
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7">
      {import.meta.env.DEV && import.meta.env.VITE_API_MOCKING === 'true' ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="outline">Development preview</Badge>
          <span>Mock market data</span>
        </div>
      ) : null}
      <RealtimeToolbar
        pair={workspace.pair}
        onPairChange={workspace.setPair}
        chartCount={workspace.chartCount}
        onChartCountChange={workspace.setChartCount}
        live={workspace.live}
        pausedAt={workspace.pausedAt}
        connectionState={workspace.connectionState}
        disconnectedAt={workspace.disconnectedAt}
        isConnectingManual={workspace.isConnectingManual}
        onToggleLive={workspace.toggleLive}
        onReconnect={workspace.reconnectNow}
        onResync={workspace.resyncNow}
      />
      {/* Chart times use the device time zone; the page names it (docs/UCs/market-data.md, MK-43). */}
      <p className="text-xs text-muted-foreground">
        Times in {Intl.DateTimeFormat().resolvedOptions().timeZone}
      </p>
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div
          className={cn(
            'order-2 grid min-w-0 gap-4 xl:order-1',
            workspace.chartCount > 1 && 'lg:grid-cols-2',
          )}
        >
          {workspace.slots.map((slot) => (
            <MarketChartCard
              key={slot.id}
              chartId={slot.id}
              pair={workspace.pair}
              timeframe={slot.timeframe}
              onTimeframeChange={workspace.setTimeframe}
              live={workspace.live}
              strategyId={activeStrategyId}
              signalsPaused={signalsPaused}
            />
          ))}
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-4 xl:order-2">
          <SignalSourcePanel
            items={items}
            selectedId={activeStrategyId}
            loading={strategyList.isPending}
            loadError={strategyList.isError}
            saveError={saveError}
            onRetry={() => void strategyList.refetch()}
            pending={setSignalSource.isPending || clearSignalSource.isPending}
            fallbackNotice={fallbackNotice}
            onSelect={handleSelectSignalSource}
          />
          <MarketSummary pair={workspace.pair} live={workspace.live} />
        </div>
      </div>
    </section>
  );
}
