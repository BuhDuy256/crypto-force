import { useCallback, useEffect, useRef } from 'react';
import type { BacktestRun, BacktestWsServerEvent } from '@crypto-force/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { getBacktestRun } from '~/api/backtest';
import { backtestKeys, useBacktestRealtime } from './useBacktests';

const NOTICE_DURATION_MS = 8000;

/**
 * Shows a toast when the running backtest finishes or fails, on any workspace screen.
 * WebSocket events and polling share a notice guard for each terminal run.
 */
export function useBacktestFinishNotice(activeRun: BacktestRun | null): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const noticed = useRef(new Set<string>());
  const notify = useCallback(
    (run: BacktestRun) => {
      if (run.status === 'running' || noticed.current.has(run.id)) return;
      noticed.current.add(run.id);
      const options = {
        id: `backtest-terminal:${run.id}`,
        duration: NOTICE_DURATION_MS,
        action: {
          label: 'View run',
          onClick: () => {
            void navigate(`/backtest?view=runs&run=${encodeURIComponent(run.id)}`);
          },
        },
      };

      if (run.status === 'completed')
        toast.success(`Backtest finished for ${run.strategyName}: ${run.resultLabel}.`, options);
      else if (run.status === 'failed')
        toast.error(
          run.failureReason ?? `Backtest failed for ${run.strategyName}. Open the run to see why.`,
          options,
        );
      else toast.info(`Backtest cancelled for ${run.strategyName}.`, options);
    },
    [navigate],
  );
  const onEvent = useCallback(
    (event: BacktestWsServerEvent) => {
      if (
        event.type === 'backtest_completed' ||
        event.type === 'backtest_failed' ||
        event.type === 'backtest_cancelled'
      )
        notify(event.run);
    },
    [notify],
  );

  useBacktestRealtime(onEvent);
  const lastRunningId = useRef<string | null>(null);
  const runningId = activeRun?.status === 'running' ? activeRun.id : null;

  useEffect(() => {
    const previousId = lastRunningId.current;

    lastRunningId.current = runningId;

    if (previousId === null || previousId === runningId) return;

    let ignore = false;

    queryClient
      .query({
        queryKey: backtestKeys.detail(previousId),
        queryFn: ({ signal }) => getBacktestRun(previousId, signal),
        staleTime: 0,
      })
      .then((run) => {
        if (ignore) return;
        notify(run);
      })
      .catch(() => {
        // The run list still shows the final status when the detail request fails.
      });

    return () => {
      ignore = true;
    };
  }, [runningId, queryClient, notify]);
}
