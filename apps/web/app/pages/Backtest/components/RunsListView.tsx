import type { BacktestRun, BacktestRunStatus } from '@crypto-force/shared';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { useBacktestRuns } from '~/hooks/useBacktests';
import { formatRunPeriod } from '~/utils/strategy-draft';
import { formatBacktestError, formatBacktestTimestamp } from '../backtest-display';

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

const SKELETON_ROWS = [0, 1, 2];

function versionLabel(run: BacktestRun): string {
  if (run.strategyVersion === 'built-in') return 'built-in strategy';

  if (run.strategyVersion === 'unsaved') return 'unsaved strategy';

  return `strategy v${run.strategyVersion}`;
}

interface RunsListViewProps {
  onOpenRun: (runId: string) => void;
  onSetUp: () => void;
}

export function RunsListView({ onOpenRun, onSetUp }: RunsListViewProps) {
  const query = useBacktestRuns();

  if (query.isPending) {
    return (
      <Card className="gap-3 py-4 sm:py-5" aria-busy="true">
        <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
          {SKELETON_ROWS.map((row) => (
            <Skeleton key={row} className="h-16 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (query.isError && query.data === undefined) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load your backtest runs</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <p>{formatBacktestError(query.error, 'Could not load your backtest runs.')}</p>
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={query.isFetching}
              onClick={() => {
                void query.refetch();
              }}
            >
              {query.isFetching ? 'Retrying…' : 'Retry'}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  const runs = [...query.data.runs].sort((left, right) =>
    right.startedAt.localeCompare(left.startedAt),
  );

  if (runs.length === 0) {
    return (
      <Card role="status" className="gap-2 border-dashed py-8 text-center">
        <CardContent className="flex flex-col items-center gap-2 px-4 sm:px-5">
          <strong className="text-base">No runs yet</strong>
          <p className="max-w-md text-sm text-muted-foreground">
            Set up a backtest and run it. Every run is kept here with its settings.
          </p>
          <Button type="button" onClick={onSetUp}>
            Set up a backtest
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card role="region" aria-labelledby="backtest-runs-heading" className="gap-3 py-4 sm:py-5">
      <CardHeader className="gap-1 px-4 sm:px-5">
        <h2 id="backtest-runs-heading" className="text-lg font-semibold">
          Runs
        </h2>
        <CardDescription>
          Manual backtests, newest first. Each run keeps the settings and strategy rules it ran
          with.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 sm:px-5">
        <ul className="flex flex-col border-t">
          {runs.map((run) => (
            <li
              key={run.id}
              className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b py-4 last:border-b-0"
            >
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <button
                  type="button"
                  className="max-w-full self-start text-left text-base font-bold [overflow-wrap:anywhere] underline decoration-border underline-offset-4 hover:decoration-foreground"
                  onClick={() => {
                    onOpenRun(run.id);
                  }}
                >
                  {run.strategyName}
                </button>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Badge variant="secondary" className="tabular-nums">
                    {run.pair} {run.timeframe}
                  </Badge>
                  <span className="[overflow-wrap:anywhere] text-foreground tabular-nums">
                    {formatRunPeriod(run.from, run.to)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Started {formatBacktestTimestamp(run.startedAt)}
                  </span>
                  <span>{versionLabel(run)}</span>
                </div>
              </div>
              <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto sm:justify-end">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS_VARIANT[run.status]}>{STATUS_LABEL[run.status]}</Badge>
                  <span className="text-sm text-foreground tabular-nums">
                    {run.status === 'running' ? `${run.progressPercent}%` : run.resultLabel}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Open ${run.strategyName} (${run.pair} ${run.timeframe})`}
                  onClick={() => {
                    onOpenRun(run.id);
                  }}
                >
                  Open
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
