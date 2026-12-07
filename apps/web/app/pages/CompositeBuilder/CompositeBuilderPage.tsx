import { useState, type JSX } from 'react';
import type { CompositeInput, StrategyLibraryItem } from '@crypto-force/shared';
import { toCompositeStrategyDefinition } from '@crypto-force/shared';
import { Link, useNavigate, useRouteLoaderData, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { Skeleton } from '~/components/ui/skeleton';
import {
  useCompositeDraftSync,
  useCreateComposite,
  useStrategyList,
  useUpdateComposite,
} from '~/hooks/useStrategies';
import type { clientLoader as workspaceLayoutLoader } from '~/routes/workspace-layout';
import {
  clearCompositeDraft,
  isCompositeDraftDirty,
  readCompositeDraft,
  type CompositeDraftContent,
  type CompositeDraftSnapshot,
} from '~/utils/composite-draft';
import { CompositeBuilderForm } from './components/CompositeBuilderForm';

type Block = CompositeInput['blocks'][number];

interface BuilderForm {
  blocks: CompositeInput['blocks'];
  voteMethod: CompositeInput['voteMethod'];
  weights: Record<Block, number>;
}

const INITIAL_BLOCKS: CompositeInput['blocks'] = ['MA', 'RSI', 'Support / Resistance'];
const SUPPORTED_BLOCKS: readonly string[] = [
  'MA',
  'RSI',
  'Bollinger Bands',
  'Support / Resistance',
  'News Sentiment',
];

function isSupportedBlock(value: string): value is Block {
  return SUPPORTED_BLOCKS.includes(value);
}

const INITIAL_WEIGHTS: Record<Block, number> = {
  MA: 0.3,
  RSI: 0.3,
  'Bollinger Bands': 0.3,
  'Support / Resistance': 0.3,
  'News Sentiment': 0.3,
};

const SAVED_TOAST_DURATION_MS = 8000;

const SHORT_BLOCK_LABELS: Record<Block, string> = {
  MA: 'MA',
  RSI: 'RSI',
  'Bollinger Bands': 'Bollinger',
  'Support / Resistance': 'S/R',
  'News Sentiment': 'News',
};

function normalizedWeights(input: CompositeInput): number[] {
  if (input.voteMethod !== 'weighted') return [...input.weights];
  const total = input.weights.reduce((sum, weight) => sum + weight, 0);

  return input.weights.map((weight) => weight / total);
}

function autoCompositeName(blocks: CompositeInput['blocks']): string {
  return blocks.map((block) => SHORT_BLOCK_LABELS[block]).join(' + ');
}

function compositeRules(input: CompositeInput): string[] {
  const names = input.blocks.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const decision =
    input.voteMethod === 'weighted'
      ? `Weighted vote (${normalizedWeights(input)
          .map((weight) => weight.toFixed(2))
          .join(' / ')}) decides the signal`
      : 'Majority vote decides the signal; ties hold';

  return [`${names} each vote BUY, SELL or HOLD on every candle`, decision];
}

function initialForm(): BuilderForm {
  return {
    blocks: [...INITIAL_BLOCKS],
    voteMethod: 'weighted',
    weights: { ...INITIAL_WEIGHTS, MA: 0.4 },
  };
}

function formFromItem(item: StrategyLibraryItem): BuilderForm {
  const blocks: Block[] = [];
  const weights = { ...INITIAL_WEIGHTS };

  (item.blocks ?? []).forEach((block, index) => {
    if (!isSupportedBlock(block)) return;
    blocks.push(block);
    const weight = item.weights?.[index];

    if (weight !== undefined) weights[block] = weight;
  });

  return { blocks, voteMethod: item.voteMethod ?? 'weighted', weights };
}

function formFromContent(content: CompositeDraftContent): BuilderForm {
  const weights = { ...INITIAL_WEIGHTS };

  content.blocks.forEach((block, index) => {
    const weight = content.weights[index];

    if (weight !== undefined) weights[block] = weight;
  });

  return { blocks: [...content.blocks], voteMethod: content.voteMethod, weights };
}

function toInput(form: BuilderForm): CompositeInput {
  return {
    blocks: [...form.blocks],
    voteMethod: form.voteMethod,
    weights: form.blocks.map((block) => form.weights[block]),
  };
}

function toDraftContent(form: BuilderForm, editId: string | null): CompositeDraftContent {
  const input = toInput(form);

  return {
    editId,
    blocks: input.blocks,
    voteMethod: input.voteMethod,
    weights: input.weights,
  };
}

export function CompositeBuilderPage({
  embedded = false,
  onUseBlocksInSearch,
  useBlocksDisabled = false,
}: {
  embedded?: boolean;
  onUseBlocksInSearch?: (blocks: CompositeInput['blocks']) => void;
  useBlocksDisabled?: boolean;
}): JSX.Element {
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('edit');

  return (
    <CompositeBuilderContent
      key={editId ?? 'new'}
      editId={editId}
      embedded={embedded}
      onUseBlocksInSearch={onUseBlocksInSearch}
      useBlocksDisabled={useBlocksDisabled}
    />
  );
}

function CompositeBuilderContent({
  editId,
  embedded,
  onUseBlocksInSearch,
  useBlocksDisabled,
}: {
  editId: string | null;
  embedded: boolean;
  onUseBlocksInSearch: ((blocks: CompositeInput['blocks']) => void) | undefined;
  useBlocksDisabled: boolean;
}): JSX.Element {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const listQuery = useStrategyList();
  const layoutData = useRouteLoaderData<typeof workspaceLayoutLoader>('routes/workspace-layout');
  const createMutation = useCreateComposite();
  const updateMutation = useUpdateComposite();

  const ownerId = layoutData?.user.id ?? '';
  const items = listQuery.data?.items ?? [];
  const currentItem = editId === null ? null : (items.find((item) => item.id === editId) ?? null);
  const [editSnapshot, setEditSnapshot] = useState<StrategyLibraryItem | null>(currentItem);

  if (editSnapshot === null && currentItem !== null) setEditSnapshot(currentItem);
  const editItem = editSnapshot ?? currentItem;
  const editLoading =
    editId !== null &&
    (listQuery.isPending ||
      (editItem === null &&
        (listQuery.isFetching || (listQuery.failureCount > 0 && !listQuery.isError))));
  const ready = editId === null || (editItem !== null && editItem.kind === 'composite');

  const [initialDraft] = useState<CompositeDraftSnapshot | null>(() => {
    if (ownerId === '') return null;

    try {
      return readCompositeDraft(window.localStorage, ownerId);
    } catch {
      return null;
    }
  });
  const [formOverride, setFormOverride] = useState<BuilderForm | null>(null);
  const [recoveryIgnored, setRecoveryIgnored] = useState(false);
  const [noticeHidden, setNoticeHidden] = useState(false);
  const [stopEditOpen, setStopEditOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const baseline =
    editItem !== null && editItem.kind === 'composite' ? formFromItem(editItem) : initialForm();
  const baselineContent = toDraftContent(baseline, editId);
  const storedDraft =
    initialDraft !== null && initialDraft.editId === editId
      ? {
          content: {
            editId: initialDraft.editId,
            blocks: initialDraft.blocks,
            voteMethod: initialDraft.voteMethod,
            weights: initialDraft.weights,
          } satisfies CompositeDraftContent,
          savedAt: initialDraft.savedAt,
        }
      : null;
  const recoveredDraft =
    storedDraft !== null && ready && isCompositeDraftDirty(storedDraft.content, baselineContent)
      ? storedDraft
      : null;
  const recoveredForm =
    recoveredDraft !== null && !recoveryIgnored ? formFromContent(recoveredDraft.content) : null;
  const form = formOverride ?? recoveredForm ?? baseline;
  const formContent = toDraftContent(form, editId);
  const dirty = isCompositeDraftDirty(formContent, baselineContent);
  const isSaving = createMutation.isPending || updateMutation.isPending;

  useCompositeDraftSync({
    ownerId,
    current: formContent,
    baseline: baselineContent,
    enabled: ready,
  });
  const noticeVisible = recoveredDraft !== null && !noticeHidden && !recoveryIgnored;
  const editError =
    editId === null
      ? null
      : editItem !== null
        ? editItem.kind !== 'composite'
          ? 'That library item is not a composite.'
          : null
        : listQuery.isError
          ? listQuery.error.message
          : !editLoading
            ? 'That composite is no longer in your library.'
            : null;

  function handleChange(next: CompositeInput): void {
    setSaveError(null);
    setFormOverride((current) => {
      const base = current ?? recoveredForm ?? baseline;
      const weights = { ...base.weights };

      next.blocks.forEach((block, index) => {
        if (!base.blocks.includes(block)) return;
        const weight = next.weights[index];

        if (weight !== undefined) weights[block] = weight;
      });

      return { blocks: [...next.blocks], voteMethod: next.voteMethod, weights };
    });
  }

  function clearOwnerDraft(): void {
    if (ownerId === '') return;

    try {
      clearCompositeDraft(window.localStorage, ownerId, editId);
    } catch {
      // The draft is a convenience. A blocked or full storage must not stop the page.
    }
  }

  function handleDiscardDraft(): void {
    clearOwnerDraft();
    setRecoveryIgnored(true);
    setNoticeHidden(true);
    setFormOverride(null);
    setSaveError(null);
    toast('Draft discarded.');
  }

  function handleStopEditing(): void {
    if (dirty) {
      setStopEditOpen(true);

      return;
    }
    void navigate('/library');
  }

  function handleDiscardChanges(): void {
    clearOwnerDraft();
    setStopEditOpen(false);
    void navigate('/library');
  }

  async function handleSave(): Promise<void> {
    if (!ready || isSaving) return;
    setSaveError(null);
    const input = toInput(form);

    if (input.blocks.length < 2) {
      toast.error('Pick at least two building blocks to save a composite.');

      return;
    }

    if (
      input.voteMethod === 'weighted' &&
      input.weights.reduce((total, weight) => total + weight, 0) <= 0
    ) {
      setSaveError('Weighted vote needs a weight above zero.');

      return;
    }
    setSaveError(null);

    try {
      const saved =
        editItem === null
          ? await createMutation.mutateAsync(input)
          : await updateMutation.mutateAsync({
              id: editItem.id,
              input: { ...input, expectedRevision: editItem.revision },
            });

      await listQuery.refetch();

      setFormOverride(formFromItem(saved));
      setEditSnapshot(saved);
      setRecoveryIgnored(true);
      setNoticeHidden(true);
      clearOwnerDraft();

      if (editItem === null) {
        setSearchParams({ edit: saved.id }, { replace: true });
      }

      toast.success(
        editItem === null
          ? `Composite ${saved.name} saved to your library.`
          : `Saved changes to ${saved.name} (v${saved.version}).`,
        {
          duration: SAVED_TOAST_DURATION_MS,
          action: {
            label: 'Backtest it',
            onClick: () => {
              void navigate(`/backtest?strategy=${encodeURIComponent(saved.id)}`, {
                state: { from: 'your library' },
              });
            },
          },
        },
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the composite.');
    }
  }

  function handleBacktestNow(): void {
    if (!ready || isSaving) return;
    const input = toInput(form);

    if (input.blocks.length < 2) {
      setSaveError('Pick at least two building blocks.');

      return;
    }

    if (
      input.voteMethod === 'weighted' &&
      input.weights.reduce((total, weight) => total + weight, 0) <= 0
    ) {
      setSaveError('Weighted vote needs a weight above zero.');

      return;
    }
    setSaveError(null);
    void navigate('/backtest', {
      state: {
        from: 'the Composite builder (current settings)',
        strategyName: editItem?.name ?? autoCompositeName(input.blocks),
        unsavedRules: compositeRules(input),
        unsavedDefinition: toCompositeStrategyDefinition(input),
      },
    });
  }

  return (
    <section
      className={
        embedded
          ? 'flex min-w-0 flex-col gap-6'
          : 'mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7'
      }
    >
      {!embedded && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto flex flex-col gap-1">
            <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
              <ol className="flex flex-wrap items-center gap-2">
                <li>
                  <Link to="/strategy" className="font-semibold">
                    Strategy Engine
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page">Composite builder</li>
              </ol>
            </nav>
            <h1 className="text-3xl font-semibold tracking-tight">Composite builder</h1>
            <p className="text-sm text-muted-foreground">
              Combine signal sources and adjust how they contribute to a candidate strategy.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/library" className="text-sm font-semibold">
              Strategy library
            </Link>
          </div>
        </div>
      )}

      {editLoading ? (
        <Card>
          {embedded && (
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b pb-4">
              <div className="flex flex-col gap-1">
                <CardTitle>
                  <h2 id="discovery-composite-heading" className="text-lg font-semibold">
                    Composite builder
                  </h2>
                </CardTitle>
                <CardDescription>
                  Combine signal sources and adjust how they contribute to a candidate strategy.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onUseBlocksInSearch && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="cursor-pointer"
                    disabled={useBlocksDisabled || form.blocks.length === 0}
                    onClick={() => {
                      onUseBlocksInSearch([...form.blocks]);
                    }}
                  >
                    Use blocks in Search
                  </Button>
                )}
                <Link to="/library" className="text-sm font-semibold">
                  Strategy library
                </Link>
              </div>
            </CardHeader>
          )}
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-2" aria-busy="true">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-2/3" />
            </div>
            <p className="text-sm text-muted-foreground">Loading composite…</p>
          </CardContent>
        </Card>
      ) : editError !== null ? (
        <Card>
          {embedded && (
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b pb-4">
              <div className="flex flex-col gap-1">
                <CardTitle>
                  <h2 id="discovery-composite-heading" className="text-lg font-semibold">
                    Composite builder
                  </h2>
                </CardTitle>
                <CardDescription>
                  Combine signal sources and adjust how they contribute to a candidate strategy.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onUseBlocksInSearch && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="cursor-pointer"
                    disabled={useBlocksDisabled || form.blocks.length === 0}
                    onClick={() => {
                      onUseBlocksInSearch([...form.blocks]);
                    }}
                  >
                    Use blocks in Search
                  </Button>
                )}
                <Link to="/library" className="text-sm font-semibold">
                  Strategy library
                </Link>
              </div>
            </CardHeader>
          )}
          <CardContent className="flex flex-col gap-4">
            <Alert variant="destructive">
              <AlertTitle>Could not open that composite</AlertTitle>
              <AlertDescription>
                <p>{editError}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void listQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
            <div className="flex flex-wrap gap-3">
              <Button type="button" size="lg" className="w-full sm:flex-1" disabled>
                Save composite
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="w-full sm:flex-1"
                disabled
              >
                Backtest now
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          {embedded && (
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b pb-4">
              <div className="flex flex-col gap-1">
                <CardTitle>
                  <h2 id="discovery-composite-heading" className="text-lg font-semibold">
                    Composite builder
                  </h2>
                </CardTitle>
                <CardDescription>
                  Combine signal sources and adjust how they contribute to a candidate strategy.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onUseBlocksInSearch && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="cursor-pointer"
                    disabled={useBlocksDisabled || form.blocks.length === 0}
                    onClick={() => {
                      onUseBlocksInSearch([...form.blocks]);
                    }}
                  >
                    Use blocks in Search
                  </Button>
                )}
                <Link to="/library" className="text-sm font-semibold">
                  Strategy library
                </Link>
              </div>
            </CardHeader>
          )}
          <CardContent className="@container flex flex-col gap-6">
            {noticeVisible ? (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
              >
                <span>
                  Restored your unsaved composite changes from {recoveredDraft.savedAt}. Drafts are
                  kept in this browser until you save or discard them.
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={handleDiscardDraft}>
                    Discard draft
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setNoticeHidden(true);
                    }}
                  >
                    Keep
                  </Button>
                </div>
              </div>
            ) : null}

            {editItem !== null ? (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info/10 p-3 text-sm"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="wrap-anywhere">Editing {editItem.name}</strong>
                    <Badge variant="info" className="tabular-nums">
                      v{editItem.version}
                    </Badge>
                  </div>
                  <span className="text-muted-foreground">
                    Saving updates this composite in your library. Past backtest runs keep the
                    configuration they ran with.
                  </span>
                </div>
                {dirty ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleStopEditing}>
                    Stop editing
                  </Button>
                ) : (
                  <Link to="/library" className="text-sm font-semibold">
                    Stop editing
                  </Link>
                )}
              </div>
            ) : null}

            <CompositeBuilderForm
              value={toInput(form)}
              onChange={handleChange}
              actions={
                <div className="flex flex-col gap-3">
                  {saveError !== null ? (
                    <p role="alert" className="text-sm text-destructive">
                      {saveError}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-3">
                    <Button
                      type="button"
                      size="lg"
                      className="w-full sm:flex-1"
                      disabled={isSaving}
                      aria-busy={isSaving}
                      onClick={() => {
                        void handleSave();
                      }}
                    >
                      {isSaving ? 'Saving…' : editItem === null ? 'Save composite' : 'Save changes'}
                    </Button>
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="w-full sm:flex-1"
                      disabled={isSaving}
                      onClick={handleBacktestNow}
                    >
                      Backtest now
                    </Button>
                  </div>
                </div>
              }
            />
          </CardContent>
        </Card>
      )}

      <Dialog open={stopEditOpen} onOpenChange={setStopEditOpen}>
        <DialogContent role="alertdialog" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Discard changes to {editItem?.name ?? 'this composite'}?</DialogTitle>
            <DialogDescription>
              Your building blocks, vote and weight changes since the last save will be lost. The
              saved composite in your library stays as it is.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStopEditOpen(false);
              }}
            >
              Keep editing
            </Button>
            <Button type="button" variant="destructive" onClick={handleDiscardChanges}>
              Discard changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
