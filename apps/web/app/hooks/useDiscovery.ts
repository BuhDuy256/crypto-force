import { useEffect, useRef, useState, type RefObject } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  SearchRequestError,
  getActiveSearch,
  getSearchDetail,
  getSearchNotifications,
  getSearchHistory,
  getSearchAudit,
  getSearchAttempts,
  preflightSearch,
  startSearch,
  retrySearch,
  controlSearch,
  retestSearchCandidate,
  saveSearchCandidate,
  markSearchNotificationRead,
} from '~/api/discovery';
import { createSearchSync, type SearchSync } from '~/lib/search-sync';
import { createSearchWs } from '~/lib/search-ws';
import {
  createSearchFormDefaults,
  replaceSearchBlock,
  searchFormSchema,
  type SearchBlockKind,
  type SearchFormValues,
} from '~/utils/discovery';
import type {
  SearchDetailResponse,
  SearchPreflightResponse,
  SearchRetryRequest,
  SearchSession,
  SearchStartRequest,
} from '@crypto-force/shared';

export function useSearchDiscovery(
  initialId: string | null,
  initialCandidateId: string | null = null,
) {
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState(initialId);
  const [candidateId, setCandidateId] = useState<string | null>(initialCandidateId);
  const [historyCursor, setHistoryCursor] = useState<string | undefined>();
  const [auditCursor, setAuditCursor] = useState<string | undefined>();
  const [attemptCursor, setAttemptCursor] = useState<string | undefined>();
  const [syncState, setSyncState] = useState<'syncing' | 'ready' | 'stale'>('syncing');
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [uncertainStart, setUncertainStart] = useState(false);

  const [routeSelection, setRouteSelection] = useState({ initialId, initialCandidateId });

  if (
    routeSelection.initialId !== initialId ||
    routeSelection.initialCandidateId !== initialCandidateId
  ) {
    setRouteSelection({ initialId, initialCandidateId });
    setSelectedId(initialId);
    setCandidateId(initialCandidateId);
  }
  const sync = useRef<SearchSync | null>(null);
  const seen = useRef(new Set<string>());
  const startOperation = useRef<{ key: string; input: SearchStartRequest } | null>(null);
  const retryOperations = useRef(
    new Map<string, { key: string; id: string; input: SearchRetryRequest }>(),
  );
  const bundle = useQuery<SearchDetailResponse | null>({
    queryKey: ['search', 'bundle'],
    queryFn: () => Promise.resolve(null),
    enabled: false,
  });
  const notifications = useQuery({
    queryKey: ['search', 'notifications'],
    queryFn: ({ signal }) => getSearchNotifications({ limit: 25, unreadOnly: false }, signal),
    enabled: !unauthenticated,
  });
  const history = useQuery({
    queryKey: ['search', 'history', historyCursor],
    queryFn: async ({ signal }) => {
      try {
        return await getSearchHistory(
          { limit: 25, ...(historyCursor ? { cursor: historyCursor } : {}) },
          signal,
        );
      } catch (error) {
        if (error instanceof SearchRequestError && error.body.error.code === 'INVALID_CURSOR')
          setHistoryCursor(undefined);
        throw error;
      }
    },
    enabled: !unauthenticated,
  });
  const audit = useQuery({
    queryKey: [
      'search',
      'audit',
      bundle.data?.session.id,
      bundle.data?.session.eventRevision,
      auditCursor,
    ],
    queryFn: ({ signal }) =>
      getSearchAudit(
        bundle.data?.session.id ?? '',
        {
          limit: 25,
          atEventRevision: bundle.data?.session.eventRevision ?? '0',
          ...(auditCursor ? { cursor: auditCursor } : {}),
        },
        signal,
      ),
    enabled: Boolean(candidateId && bundle.data) && !unauthenticated,
    retry: false,
  });
  const attempts = useQuery({
    queryKey: [
      'search',
      'attempts',
      bundle.data?.session.id,
      candidateId,
      bundle.data?.session.eventRevision,
      attemptCursor,
    ],
    queryFn: ({ signal }) =>
      getSearchAttempts(
        bundle.data?.session.id ?? '',
        candidateId ?? '',
        {
          limit: 25,
          atEventRevision: bundle.data?.session.eventRevision ?? '0',
          ...(attemptCursor ? { cursor: attemptCursor } : {}),
        },
        signal,
      ),
    enabled: Boolean(candidateId && bundle.data) && !unauthenticated,
    retry: false,
  });

  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return;
        const key = event.query.queryKey as readonly unknown[];

        if (key[0] !== 'search') return;
        const error: unknown = event.query.state.error;

        if (!(error instanceof SearchRequestError)) return;

        if (error.status === 401) setUnauthenticated(true);

        if (
          ['audit', 'attempts'].includes(String(key[1])) &&
          ['SNAPSHOT_CHANGED', 'INVALID_CURSOR'].includes(error.body.error.code)
        ) {
          setAuditCursor(undefined);
          setAttemptCursor(undefined);
          void sync.current?.refresh();
        }
      }),
    [client],
  );
  useEffect(() => {
    if (unauthenticated) return;
    let disposed = false;
    const transport = createSearchSync({
      read: async (id, signal) => {
        try {
          const active = id === null ? await getActiveSearch(signal) : null;
          const target = id ?? active?.session?.id;

          return target
            ? await getSearchDetail(target, { sort: 'score', limit: 100, candidateId }, signal)
            : null;
        } catch (error) {
          if (error instanceof SearchRequestError && error.status === 404) setUnavailable(true);

          if (error instanceof SearchRequestError && error.status === 401) {
            setUnauthenticated(true);
            socket.close();
          }
          throw error;
        }
      },
      apply: (value) => {
        setUnavailable(false);
        client.setQueryData(['search', 'bundle'], value);
      },
      onState: (state) => {
        if (!disposed) setSyncState(state);
      },
    });

    sync.current = transport;
    transport.select(selectedId);

    function resync() {
      void transport.refresh();
      void client.invalidateQueries({ queryKey: ['search', 'notifications'] });
    }

    const socket = createSearchWs({
      onEvent: (event) => {
        if (event.type === 'search_changed' || event.type === 'search_terminal')
          transport.hint(event.sessionId, event.eventRevision);

        if (event.type === 'search_terminal' || event.type === 'resync_required') resync();
      },
      onState: (state) => {
        if (state === 'open') resync();

        if (state === 'unauthenticated') {
          setUnauthenticated(true);
          transport.dispose();
        }
      },
    });

    void transport.refresh();
    const fallback = setInterval(() => {
      if (document.visibilityState === 'visible') resync();
    }, 5000);
    const visible = () => {
      if (document.visibilityState === 'visible') resync();
    };

    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);

    return () => {
      disposed = true;
      clearInterval(fallback);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
      socket.close();
      transport.dispose();
      sync.current = null;
    };
  }, [client, selectedId, candidateId, unauthenticated]);
  useEffect(() => {
    for (const notification of notifications.data?.items ?? []) {
      if (notification.readAt === null && !seen.current.has(notification.eventId)) {
        seen.current.add(notification.eventId);
        toast(`Search ${notification.terminalStatus}.`, { id: notification.eventId });
      }
    }
  }, [notifications.data]);

  async function checked() {
    await sync.current?.refresh();
    await client.invalidateQueries({ queryKey: ['search', 'history'] });
  }

  const preview = useMutation({
    mutationFn: (input: unknown) => preflightSearch(input),
    retry: false,
  });
  const start = useMutation({
    mutationFn: async (input: SearchPreflightResponse) => {
      startOperation.current ??= {
        key: crypto.randomUUID(),
        input: {
          configuration: input.configuration,
          evaluation: input.evaluation,
          preflightDigest: input.preflightDigest,
        },
      };
      const operation = startOperation.current;

      try {
        const response = await startSearch(operation.input, operation.key);

        startOperation.current = null;
        setUncertainStart(false);
        setSelectedId(response.session.id);

        return response;
      } catch (error) {
        if (error instanceof SearchRequestError) {
          startOperation.current = null;
          setUncertainStart(false);
        } else setUncertainStart(true);
        throw error;
      }
    },
    retry: false,
    onError: checked,
  });
  const control = useMutation({
    mutationFn: async (action: 'pause' | 'resume' | 'stop') => {
      const current = client.getQueryData<SearchDetailResponse | null>(['search', 'bundle']);

      if (!current || syncState !== 'ready' || unauthenticated)
        throw new Error('Refresh Search before this action.');
      setSyncState('syncing');

      return controlSearch(current.session.id, action, {
        expectedCommandRevision: current.session.commandRevision,
      });
    },
    onSettled: checked,
    retry: false,
  });
  const retry = useMutation({
    mutationFn: async (input: SearchRetryRequest) => {
      const current = client.getQueryData<SearchDetailResponse | null>(['search', 'bundle']);

      if (!current) throw new Error('Select a Search session.');
      const operation = retryOperations.current.get(current.session.id) ?? {
        key: crypto.randomUUID(),
        id: current.session.id,
        input: structuredClone(input),
      };

      retryOperations.current.set(current.session.id, operation);

      try {
        const response = await retrySearch(operation.id, operation.input, operation.key);

        retryOperations.current.delete(operation.id);
        setSelectedId(response.session.id);

        return response;
      } catch (error) {
        if (error instanceof SearchRequestError) retryOperations.current.delete(operation.id);
        throw error;
      }
    },
    onError: checked,
    retry: false,
  });
  const retest = useMutation({
    mutationFn: (candidateId: string) => {
      const current = client.getQueryData<SearchDetailResponse | null>(['search', 'bundle']);

      if (!current) throw new Error('Select a Search session.');

      return retestSearchCandidate(current.session.id, candidateId);
    },
    retry: false,
  });
  const save = useMutation({
    mutationFn: ({ candidateId, name }: { candidateId: string; name: string }) => {
      const current = client.getQueryData<SearchDetailResponse | null>(['search', 'bundle']);

      if (!current) throw new Error('Select a Search session.');

      return saveSearchCandidate(current.session.id, candidateId, name);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['strategies'] }),
    retry: false,
  });
  const markRead = useMutation({
    mutationFn: (eventId: string) => markSearchNotificationRead(eventId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['search', 'notifications'] }),
    retry: false,
  });

  return {
    bundle,
    notifications,
    history,
    audit,
    attempts,
    nextHistory: () => {
      setHistoryCursor(history.data?.nextCursor ?? undefined);
    },
    nextAudit: () => {
      setAuditCursor(audit.data?.candidates.nextCursor ?? undefined);
    },
    nextAttempts: () => {
      setAttemptCursor(attempts.data?.nextCursor ?? undefined);
    },
    preview,
    start,
    control,
    retry,
    retest,
    save,
    markRead,
    syncState,
    unauthenticated,
    unavailable,
    uncertainStart,
    select: setSelectedId,
    selectCandidate: setCandidateId,
    refresh: checked,
    acceptError: (error: unknown) => {
      if (error instanceof SearchRequestError && error.status === 401) setUnauthenticated(true);
    },
    changedPreview: (error: unknown) =>
      error instanceof SearchRequestError && error.body.error.code === 'PREFLIGHT_CHANGED'
        ? (error.body.error.preflight ?? null)
        : null,
  };
}
export function useDiscoverySettings(
  session: SearchSession | null,
  includeBlock: SearchBlockKind | null = null,
) {
  const form = useForm({
    resolver: zodResolver(searchFormSchema),
    defaultValues: (() => {
      const defaults = createSearchFormDefaults();

      return includeBlock
        ? {
            ...defaults,
            configuration: replaceSearchBlock(defaults.configuration, includeBlock, true),
          }
        : defaults;
    })(),
    mode: 'onChange',
  });
  const selected = useRef<string | null>(null);
  const appliedInclude = useRef<SearchBlockKind | null>(includeBlock);

  useEffect(() => {
    if (session === null) {
      selected.current = null;

      return;
    }

    if (selected.current === session.id) return;
    selected.current = session.id;
    const baseConfig = structuredClone(session.configuration);
    const shouldInclude =
      includeBlock !== null && !['running', 'pausing', 'paused'].includes(session.status);

    form.reset({
      configuration: shouldInclude
        ? replaceSearchBlock(baseConfig, includeBlock, true)
        : baseConfig,
      evaluation: structuredClone(session.evaluation),
    });
  }, [form, includeBlock, session]);

  useEffect(() => {
    if (includeBlock === null) {
      appliedInclude.current = null;

      return;
    }

    if (session !== null && ['running', 'pausing', 'paused'].includes(session.status)) return;

    if (appliedInclude.current === includeBlock) return;
    appliedInclude.current = includeBlock;
    const current = form.getValues('configuration');

    form.setValue(
      'configuration.space.blocks',
      replaceSearchBlock(current, includeBlock, true).space.blocks,
      { shouldDirty: true, shouldValidate: true },
    );
  }, [form, includeBlock, session]);

  return form;
}

export function useAutoSearchPreflight({
  form,
  checked,
  locked,
  currentFingerprint,
  matchesPreview,
  lastPreflightFingerprintRef,
  onPreflight,
  onSuccess,
  onError,
}: {
  form: UseFormReturn<SearchFormValues>;
  checked: boolean;
  locked: boolean;
  currentFingerprint: string | null;
  matchesPreview: boolean;
  lastPreflightFingerprintRef: RefObject<string | null>;
  onPreflight: (
    input: SearchFormValues,
    callbacks: {
      onSuccess: (response: SearchPreflightResponse) => void;
      onError: (error: unknown) => void;
    },
  ) => void;
  onSuccess: (response: SearchPreflightResponse) => void;
  onError: (error: unknown) => void;
}) {
  const callbacksRef = useRef({ onPreflight, onSuccess, onError });

  useEffect(() => {
    callbacksRef.current = { onPreflight, onSuccess, onError };
  });

  useEffect(() => {
    if (!checked || locked || currentFingerprint === null || matchesPreview) return;

    if (lastPreflightFingerprintRef.current === currentFingerprint) return;

    const targetFingerprint = currentFingerprint;
    const timer = window.setTimeout(() => {
      const parsed = searchFormSchema.safeParse(form.getValues());

      if (!parsed.success || JSON.stringify(parsed.data) !== targetFingerprint) return;

      lastPreflightFingerprintRef.current = targetFingerprint;
      callbacksRef.current.onPreflight(parsed.data, {
        onSuccess: (response) => {
          const latest = searchFormSchema.safeParse(form.getValues());

          if (!latest.success || JSON.stringify(latest.data) !== targetFingerprint) return;

          if (response.configuration.seed !== latest.data.configuration.seed) {
            form.setValue('configuration.seed', response.configuration.seed);
          }
          lastPreflightFingerprintRef.current = JSON.stringify({
            configuration: response.configuration,
            evaluation: response.evaluation,
          });
          callbacksRef.current.onSuccess(response);
        },
        onError: (err) => {
          const latest = searchFormSchema.safeParse(form.getValues());

          if (!latest.success || JSON.stringify(latest.data) !== targetFingerprint) return;
          callbacksRef.current.onError(err);
        },
      });
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [checked, locked, currentFingerprint, matchesPreview, form, lastPreflightFingerprintRef]);
}

export function useFocusFirstInvalidControl(
  containerId: string,
  triggerCount: number,
  isOpen: boolean,
) {
  useEffect(() => {
    if (triggerCount === 0 || !isOpen) return;

    const container = document.getElementById(containerId);
    const invalidControl = container?.querySelector<HTMLElement>(
      'input[aria-invalid="true"]:not(:disabled), select[aria-invalid="true"]:not(:disabled), textarea[aria-invalid="true"]:not(:disabled), [aria-invalid="true"]',
    );

    invalidControl?.focus();
  }, [containerId, triggerCount, isOpen]);
}
