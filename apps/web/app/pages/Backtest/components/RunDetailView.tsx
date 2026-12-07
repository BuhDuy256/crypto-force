import type { ReactNode } from 'react';
import type { BacktestRunDetail, BacktestRunStatus } from '@crypto-force/shared';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { useBacktestRunDetail, useCancelBacktest } from '~/hooks/useBacktests';
import { formatRunPeriod } from '~/utils/strategy-draft';
import {
  formatBacktestError,
  formatBacktestFailureReason,
  formatBacktestTimestamp,
} from '../backtest-display';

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

function versionLabel(version: string): string {
  if (version === 'built-in') return 'built-in';

  if (version === 'unsaved') return 'not saved in the library';

  return `v${version}`;
}

interface RunDetailViewProps {
  runId: string;
  onBack: () => void;
  onRunAgain: (run: BacktestRunDetail) => void;
  onCopySettings: (run: BacktestRunDetail) => void;
  renderResults?: (detail: BacktestRunDetail) => ReactNode;
}

export function RunDetailView({
  runId,
  onBack,
  onRunAgain,
  onCopySettings,
  renderResults,
}: RunDetailViewProps) {
  const query = useBacktestRunDetail(runId);
  const cancel = useCancelBacktest();

  return (
    <div className="flex flex-col gap-4">
      <Button type="button" variant="ghost" className="self-start" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        All runs
      </Button>

      {query.isPending ? (
        <Card className="gap-3 py-4 sm:py-5" aria-busy="true">
          <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
      ) : query.isError && query.data === undefined ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load this run</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <p>{formatBacktestError(query.error, 'Could not load this run.')}</p>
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
      ) : (
        <RunDetailContent
          detail={query.data}
          isCancelling={cancel.isPending}
          onCancel={() => {
            cancel.mutate(query.data.id, {
              onSuccess: (run) => {
                const options = { id: `backtest-terminal:${run.id}` };

                if (run.status === 'cancelled')
                  toast('Backtest cancelled. No result was saved.', options);
                else if (run.status === 'completed')
                  toast.info('The backtest completed before cancellation.', options);
                else if (run.status === 'failed')
                  toast.error(
                    formatBacktestFailureReason(
                      run.failureReason,
                      'The backtest failed before cancellation.',
                    ),
                    options,
                  );
              },
              onError: (error) => {
                toast.error(formatBacktestError(error, 'Could not cancel this backtest run.'));
              },
            });
          }}
          onRunAgain={onRunAgain}
          onCopySettings={onCopySettings}
          renderResults={renderResults}
        />
      )}
    </div>
  );
}

interface RunDetailContentProps {
  detail: BacktestRunDetail;
  isCancelling: boolean;
  onCancel: () => void;
  onRunAgain: (run: BacktestRunDetail) => void;
  onCopySettings: (run: BacktestRunDetail) => void;
  renderResults?: ((detail: BacktestRunDetail) => ReactNode) | undefined;
}

function RunDetailContent({
  detail,
  isCancelling,
  onCancel,
  onRunAgain,
  onCopySettings,
  renderResults,
}: RunDetailContentProps) {
  const renamed =
    !detail.drift.deletedFromLibrary &&
    detail.drift.currentName !== null &&
    detail.drift.currentName !== detail.strategyName;
  const newerVersion =
    !detail.drift.deletedFromLibrary &&
    detail.drift.currentVersion !== null &&
    detail.drift.currentVersion !== detail.strategyVersion;
  const rerunLabel =
    detail.status === 'failed' ? 'Retry with these settings' : 'Run again with these settings';

  return (
    <>
      <Card role="region" aria-labelledby="backtest-run-heading" className="gap-4 py-4 sm:py-5">
        <CardHeader className="gap-1.5 px-4 sm:px-5">
          <h2 id="backtest-run-heading" className="text-xl font-semibold [overflow-wrap:anywhere]">
            {detail.strategyName}
          </h2>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <Badge variant="secondary" className="tabular-nums">
                {detail.pair} {detail.timeframe}
              </Badge>
              <span className="tabular-nums">{formatRunPeriod(detail.from, detail.to)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <span>Started {formatBacktestTimestamp(detail.startedAt)}</span>
              {detail.endedAt === null ? null : (
                <span>Ended {formatBacktestTimestamp(detail.endedAt)}</span>
              )}
            </div>
          </div>
          <CardAction>
            <Badge variant={STATUS_VARIANT[detail.status]}>{STATUS_LABEL[detail.status]}</Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4 sm:px-5">
          {detail.drift.deletedFromLibrary ? (
            <p
              role="note"
              className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm [overflow-wrap:anywhere] text-warning"
            >
              {`${detail.strategyName} is no longer in your library. The settings and rules below are the copy this run used.`}
            </p>
          ) : (
            <>
              {renamed ? (
                <p
                  role="note"
                  className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm [overflow-wrap:anywhere] text-warning"
                >
                  {`This strategy is now called ${detail.drift.currentName ?? ''}.`}
                </p>
              ) : null}
              {newerVersion ? (
                <p
                  role="note"
                  className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
                >
                  {`It is now at v${detail.drift.currentVersion ?? ''}. This run used v${detail.strategyVersion}, shown below.`}
                </p>
              ) : null}
            </>
          )}

          {detail.status === 'running' ? (
            <>
              <div
                role="progressbar"
                aria-label="Backtest progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={detail.progressPercent}
                className="h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full bg-info transition-[width] duration-500"
                  style={{ width: `${String(detail.progressPercent)}%` }}
                />
              </div>
              <p className="text-sm text-muted-foreground tabular-nums">
                Running ({detail.progressPercent}%). Results appear here when it finishes.
              </p>
            </>
          ) : null}

          {detail.status === 'failed' ? (
            <p
              role="status"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {formatBacktestFailureReason(detail.failureReason, 'The run failed.')}
            </p>
          ) : null}

          {detail.status === 'cancelled' ? (
            <p
              role="status"
              className="rounded-lg border border-info/40 bg-info/10 p-3 text-sm text-info"
            >
              Cancelled before it finished. Nothing was kept from this run.
            </p>
          ) : null}

          <h3 className="text-sm font-semibold">Settings used</h3>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Strategy</dt>
              <dd className="flex flex-wrap items-center gap-1.5 text-sm [overflow-wrap:anywhere]">
                <span>{detail.strategyName}</span>
                <Badge variant="outline">{versionLabel(detail.strategyVersion)}</Badge>
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Pair</dt>
              <dd className="text-sm">{detail.pair}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Timeframe</dt>
              <dd className="text-sm tabular-nums">{detail.timeframe}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Period</dt>
              <dd className="text-sm break-words tabular-nums">
                {formatRunPeriod(detail.from, detail.to)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Capital</dt>
              <dd className="text-sm tabular-nums">{detail.capitalUsd} USD</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Fee</dt>
              <dd className="text-sm tabular-nums">{detail.feePercent}%</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Slippage</dt>
              <dd className="text-sm tabular-nums">{detail.slippageBps} bps</dd>
            </div>
          </dl>

          <h3 className="text-sm font-semibold">Strategy rules at run time</h3>
          <ul className="list-disc pl-5 text-sm leading-relaxed text-muted-foreground">
            {detail.rules.map((rule, index) => (
              <li key={`${String(index)}-${rule}`}>{rule}</li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            {detail.status === 'running' ? (
              <Button type="button" variant="outline" disabled={isCancelling} onClick={onCancel}>
                {isCancelling ? 'Cancelling…' : 'Cancel run'}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  onRunAgain(detail);
                }}
              >
                {rerunLabel}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onCopySettings(detail);
              }}
            >
              Copy settings to a new backtest
            </Button>
          </div>
        </CardContent>
      </Card>

      {detail.status === 'completed' && detail.result !== null ? renderResults?.(detail) : null}
    </>
  );
}
