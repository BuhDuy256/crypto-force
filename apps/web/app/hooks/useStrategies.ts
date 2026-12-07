import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompositeInput,
  CreateStrategyInput,
  RenameStrategyInput,
  StrategyLibraryItem,
  StrategyListResponse,
  StrategyPreviewRequest,
  StrategyPreviewResponse,
  UpdateStrategyInput,
  DeleteStrategyResponse,
} from '@crypto-force/shared';
import {
  clearCompositeDraft,
  isCompositeDraftDirty,
  writeCompositeDraft,
  type CompositeDraftContent,
} from '~/utils/composite-draft';
import { clearNewsConditionHandoff } from '~/utils/news-strategy-handoff';
import {
  clearStrategyDraft,
  isStrategyDraftDirty,
  writeStrategyDraft,
  type StrategyDraftSnapshot,
} from '~/utils/strategy-draft';
import {
  createComposite,
  createStrategy,
  deleteStrategy,
  duplicateStrategy,
  listStrategies,
  previewStrategy,
  renameStrategy,
  restoreStrategy,
  updateComposite,
  updateStrategy,
  getStrategyDetail,
  setSignalSource,
  clearSignalSource,
} from '~/api/strategies';

type StrategyListFilters = { kind?: 'all' | 'strategy' | 'composite'; q?: string };

const strategyKeys = {
  all: ['strategies'] as const,
  list: (filters?: StrategyListFilters) => [...strategyKeys.all, 'list', filters ?? {}] as const,
  detail: (id: string) => [...strategyKeys.all, 'detail', id] as const,
};

export function useStrategyDetail(id: string) {
  return useQuery({
    queryKey: strategyKeys.detail(id),
    queryFn: ({ signal }) => getStrategyDetail(id, signal),
  });
}

export function useSetSignalSource() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation({ mutationFn: setSignalSource, onSuccess: invalidate });
}

export function useClearSignalSource() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation({ mutationFn: clearSignalSource, onSuccess: invalidate });
}

export function useStrategyList(filters?: StrategyListFilters) {
  return useQuery<StrategyListResponse>({
    queryKey: strategyKeys.list(filters),
    queryFn: ({ signal }) => listStrategies(filters, signal),
  });
}

export function usePreviewStrategy() {
  return useMutation<StrategyPreviewResponse, Error, StrategyPreviewRequest>({
    mutationFn: (input) => previewStrategy(input),
  });
}

function useInvalidateStrategyLibrary() {
  const queryClient = useQueryClient();

  return async () => {
    await queryClient.invalidateQueries({ queryKey: strategyKeys.all });
  };
}

export function useCreateStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<StrategyLibraryItem, Error, CreateStrategyInput>({
    mutationFn: (input) => createStrategy(input),
    onSuccess: invalidate,
  });
}

export function useUpdateStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<
    StrategyLibraryItem,
    Error,
    { id: string; input: UpdateStrategyInput & { expectedRevision: number | undefined } }
  >({
    mutationFn: ({ id, input }) => updateStrategy(id, input),
    onSuccess: invalidate,
  });
}

export function useRenameStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<
    StrategyLibraryItem,
    Error,
    { id: string; input: RenameStrategyInput & { expectedRevision: number | undefined } }
  >({
    mutationFn: ({ id, input }) => renameStrategy(id, input),
    onSuccess: invalidate,
  });
}

export function useDuplicateStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<StrategyLibraryItem, Error, string>({
    mutationFn: (id) => duplicateStrategy(id),
    onSuccess: invalidate,
  });
}

export function useDeleteStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<DeleteStrategyResponse, Error, string>({
    mutationFn: (id) => deleteStrategy(id),
    onSuccess: invalidate,
  });
}

export function useRestoreStrategy() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<StrategyLibraryItem, Error, string>({
    mutationFn: (id) => restoreStrategy(id),
    onSuccess: invalidate,
  });
}

export function useCreateComposite() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<StrategyLibraryItem, Error, CompositeInput>({
    mutationFn: (input) => createComposite(input),
    onSuccess: invalidate,
  });
}

export function useUpdateComposite() {
  const invalidate = useInvalidateStrategyLibrary();

  return useMutation<
    StrategyLibraryItem,
    Error,
    { id: string; input: CompositeInput & { expectedRevision: number | undefined } }
  >({
    mutationFn: ({ id, input }) => updateComposite(id, input),
    onSuccess: invalidate,
  });
}

function formatClockTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${hours}:${minutes}`;
}

/**
 * Keeps the browser draft in step with the Strategy Engine form. While the form is enabled and
 * differs from the baseline, each change stores the draft; otherwise the stored draft is removed.
 * Blocked or full browser storage leaves the page working without draft recovery.
 */
export function useStrategyDraftSync({
  ownerId,
  current,
  baseline,
  enabled,
}: {
  ownerId: string;
  current: Omit<StrategyDraftSnapshot, 'savedAt'>;
  baseline: Omit<StrategyDraftSnapshot, 'savedAt'>;
  enabled: boolean;
}) {
  const currentKey = JSON.stringify(current);
  const baselineKey = JSON.stringify(baseline);

  useEffect(() => {
    if (ownerId === '') return;
    const currentDraft = JSON.parse(currentKey) as Omit<StrategyDraftSnapshot, 'savedAt'>;
    const baselineDraft = JSON.parse(baselineKey) as Omit<StrategyDraftSnapshot, 'savedAt'>;

    try {
      if (enabled && isStrategyDraftDirty(currentDraft, baselineDraft)) {
        writeStrategyDraft(
          window.localStorage,
          {
            ...currentDraft,
            savedAt: formatClockTime(new Date()),
          },
          ownerId,
        );

        return;
      }
      clearStrategyDraft(window.localStorage, ownerId);
    } catch {
      // The draft is a convenience. A blocked or full storage must not stop the page.
    }
  }, [ownerId, currentKey, baselineKey, enabled]);
}

/**
 * Keeps the composite draft in step with the form once the edit target is ready. While the form
 * differs from the baseline, each change stores the draft. A clean form removes only a draft
 * with the same edit context.
 * A form that is not ready leaves the stored draft untouched. Blocked or full browser storage
 * leaves the page working without draft recovery.
 */
export function useCompositeDraftSync({
  ownerId,
  current,
  baseline,
  enabled,
}: {
  ownerId: string;
  current: CompositeDraftContent;
  baseline: CompositeDraftContent;
  enabled: boolean;
}) {
  const currentKey = JSON.stringify(current);
  const baselineKey = JSON.stringify(baseline);

  useEffect(() => {
    if (ownerId === '' || !enabled) return;
    const currentDraft = JSON.parse(currentKey) as CompositeDraftContent;
    const baselineDraft = JSON.parse(baselineKey) as CompositeDraftContent;

    try {
      if (isCompositeDraftDirty(currentDraft, baselineDraft)) {
        writeCompositeDraft(window.localStorage, ownerId, {
          ...currentDraft,
          savedAt: formatClockTime(new Date()),
        });

        return;
      }
      clearCompositeDraft(window.localStorage, ownerId, currentDraft.editId);
    } catch {
      // The draft is a convenience. A blocked or full storage must not stop the page.
    }
  }, [ownerId, currentKey, baselineKey, enabled]);
}

/** Clears the one-shot News sentiment handoff from browser storage after mount consumes it. */
export function useClearNewsConditionHandoff(consumed: boolean): void {
  useEffect(() => {
    if (!consumed) return;
    clearNewsConditionHandoff(window.localStorage);
  }, [consumed]);
}
