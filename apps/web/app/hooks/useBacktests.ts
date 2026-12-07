import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { useRevalidator } from 'react-router';
import { toast } from 'sonner';
import type {
  ActiveBacktestResponse,
  BacktestRun,
  BacktestRunDetail,
  BacktestRunListResponse,
  CreateBacktestInput,
  BacktestWsServerEvent,
} from '@crypto-force/shared';
import { createBacktestWsClient } from '~/api/backtest-ws';
import {
  BacktestApiError,
  cancelBacktestRun,
  createBacktestRun,
  getActiveBacktest,
  getBacktestRun,
  listBacktestRuns,
  listBacktestTrades,
} from '~/api/backtest';

export const backtestKeys = {
  all: ['backtests'] as const,
  list: () => [...backtestKeys.all, 'list'] as const,
  active: () => [...backtestKeys.all, 'active'] as const,
  detail: (id: string) => [...backtestKeys.all, 'detail', id] as const,
  trades: (id: string, page: number, pageSize: number) =>
    [...backtestKeys.all, 'trades', id, page, pageSize] as const,
};

export function useBacktestTrades(id: string, page: number, pageSize: number) {
  return useQuery({
    queryKey: backtestKeys.trades(id, page, pageSize),
    queryFn: ({ signal }) => listBacktestTrades(id, page, pageSize, signal),
    placeholderData: keepPreviousData,
  });
}

export function useBacktestRealtime(onEvent: (event: BacktestWsServerEvent) => void) {
  const queryClient = useQueryClient();
  const { revalidate } = useRevalidator();
  const handleEvent = useEffectEvent(onEvent);
  const expireSession = useEffectEvent(() => {
    void revalidate();
  });

  useEffect(() => {
    const client = createBacktestWsClient({
      url: `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/backtests/ws`,
      onEvent(event) {
        if (event.type === 'backtest_progress') {
          const update = <T extends BacktestRun>(run: T): T =>
            run.id === event.runId && run.status === 'running'
              ? { ...run, progressPercent: Math.max(run.progressPercent, event.progressPercent) }
              : run;
          const active = queryClient.getQueryData<ActiveBacktestResponse>(backtestKeys.active());

          queryClient.setQueryData<ActiveBacktestResponse>(backtestKeys.active(), (previous) =>
            previous ? { run: previous.run ? update(previous.run) : null } : previous,
          );
          queryClient.setQueryData<BacktestRunListResponse>(backtestKeys.list(), (previous) =>
            previous ? { runs: previous.runs.map(update) } : previous,
          );
          queryClient.setQueryData<BacktestRunDetail>(
            backtestKeys.detail(event.runId),
            (previous) => (previous ? update(previous) : previous),
          );

          if (active?.run?.id !== event.runId)
            void queryClient.invalidateQueries({ queryKey: backtestKeys.all });
        } else if (
          event.type === 'backtest_completed' ||
          event.type === 'backtest_failed' ||
          event.type === 'backtest_cancelled'
        ) {
          queryClient.setQueryData<ActiveBacktestResponse>(backtestKeys.active(), (previous) =>
            previous?.run?.id === event.run.id ? { run: null } : previous,
          );
          void queryClient.invalidateQueries({ queryKey: backtestKeys.all });
        }
        handleEvent(event);
      },
      onReconnect() {
        void queryClient.invalidateQueries({ queryKey: backtestKeys.all });
      },
      onSessionExpired() {
        expireSession();
      },
      onConnectionLimit() {
        toast.error('Too many Backtest tabs are open. Close a tab, then reload this page.');
      },
    });

    client.connect();

    return () => {
      client.close();
    };
  }, [queryClient]);
}

function runningPollDelay(isRunning: boolean) {
  return isRunning ? 1000 : false;
}

export function useBacktestRuns() {
  return useQuery<BacktestRunListResponse>({
    queryKey: backtestKeys.list(),
    queryFn: ({ signal }) => listBacktestRuns(signal),
    refetchInterval: (query) =>
      runningPollDelay(query.state.data?.runs.some((run) => run.status === 'running') ?? false),
  });
}

/**
 * The run that blocks a new manual backtest. A `404` means the backend does not serve this route
 * yet (Phase 5), so the existing workspace routes read it as no active run.
 */
export function useActiveBacktest() {
  return useQuery<ActiveBacktestResponse>({
    queryKey: backtestKeys.active(),
    queryFn: async ({ signal }) => {
      try {
        return await getActiveBacktest(signal);
      } catch (error) {
        if (error instanceof BacktestApiError && error.status === 404) {
          return { run: null };
        }
        throw error;
      }
    },
    retry: false,
    refetchInterval: (query) => runningPollDelay(query.state.data?.run != null),
  });
}

export function useBacktestRunDetail(id: string | null) {
  return useQuery<BacktestRunDetail>({
    queryKey: backtestKeys.detail(id ?? ''),
    enabled: id !== null,
    queryFn: ({ signal }) => getBacktestRun(id ?? '', signal),
    refetchInterval: (query) => runningPollDelay(query.state.data?.status === 'running'),
  });
}

function useInvalidateBacktests() {
  const queryClient = useQueryClient();

  return async () => {
    await queryClient.invalidateQueries({ queryKey: backtestKeys.all });
  };
}

export function useCreateBacktest() {
  const invalidate = useInvalidateBacktests();

  return useMutation<BacktestRun, Error, CreateBacktestInput>({
    mutationFn: (input) => createBacktestRun(input),
    onSuccess: invalidate,
  });
}

export function useCancelBacktest() {
  const invalidate = useInvalidateBacktests();

  return useMutation<BacktestRun, Error, string>({
    mutationFn: (id) => cancelBacktestRun(id),
    onSuccess: invalidate,
  });
}
