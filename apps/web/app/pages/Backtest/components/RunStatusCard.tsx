import type { BacktestRun, BacktestRunStatus } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader } from '~/components/ui/card';
import { formatRunPeriod } from '~/utils/strategy-draft';
import { formatBacktestFailureReason, formatBacktestTimestamp } from '../backtest-display';

const STATUS_LABEL: Record<BacktestRunStatus, string> = {
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const STATUS_VARIANT: Record<BacktestRunStatus, 'info' | 'success' | 'destructive' | 'outline'> = {
  running: 'info',
  completed: 'success',
  failed: 'destructive',
  cancelled: 'outline',
};

interface RunStatusCardProps {
  run: BacktestRun;
  isCancelling: boolean;
  onCancel: () => void;
  onViewDetails: () => void;
  onDismiss: () => void;
}

export function RunStatusCard({
  run,
  isCancelling,
  onCancel,
  onViewDetails,
  onDismiss,
}: RunStatusCardProps) {
  return (
    <Card role="region" aria-live="polite" className="gap-3 py-4 sm:py-5">
      <CardHeader className="gap-1.5 px-4 sm:px-5">
        <h2 className="text-base font-semibold [overflow-wrap:anywhere]">{run.strategyName}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <Badge variant="secondary" className="tabular-nums">
            {run.pair} {run.timeframe}
          </Badge>
          <span className="tabular-nums">{formatRunPeriod(run.from, run.to)}</span>
          <span className="tabular-nums">Started {formatBacktestTimestamp(run.startedAt)}</span>
        </div>
        <CardAction>
          <Badge variant={STATUS_VARIANT[run.status]}>{STATUS_LABEL[run.status]}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
        {run.status === 'running' ? (
          <>
            <div
              role="progressbar"
              aria-label="Backtest progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={run.progressPercent}
              className="h-2 overflow-hidden rounded-full bg-secondary"
            >
              <div
                className="h-full bg-info transition-[width] duration-500"
                style={{ width: `${String(run.progressPercent)}%` }}
              />
            </div>
            <p className="text-sm text-muted-foreground tabular-nums">
              Simulating {run.pair} {run.timeframe} candles ({run.progressPercent}%). You can switch
              to other tabs.
            </p>
          </>
        ) : null}

        {run.status === 'completed' ? (
          <p className="text-sm text-muted-foreground">Finished. {run.resultLabel}.</p>
        ) : null}

        {run.status === 'failed' ? (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {formatBacktestFailureReason(run.failureReason, 'The run failed.')}
          </p>
        ) : null}

        {run.status === 'cancelled' ? (
          <p className="text-sm text-muted-foreground">
            Cancelled before it finished. Nothing was kept from this run.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {run.status === 'running' ? (
            <Button type="button" variant="outline" disabled={isCancelling} onClick={onCancel}>
              {isCancelling ? 'Cancelling…' : 'Cancel run'}
            </Button>
          ) : null}
          {run.status === 'completed' || run.status === 'failed' ? (
            <Button type="button" onClick={onViewDetails}>
              View run details
            </Button>
          ) : null}
          {run.status === 'running' ? null : (
            <Button type="button" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
