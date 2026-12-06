import { useRef, useState, type JSX } from 'react';
import type {
  StrategyInputMode,
  StrategyLibraryItem,
  StrategyPreviewResponse,
  StrategyValidationCheck,
} from '@crypto-force/shared';
import {
  executableStrategyDefinitionSchema,
  type ExecutableStrategyDefinition,
} from '@crypto-force/shared';
import { Link, useNavigate, useRouteLoaderData, useSearchParams } from 'react-router';
import type { clientLoader as workspaceLayoutLoader } from '~/routes/workspace-layout';
import { toast } from 'sonner';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import {
  useClearNewsConditionHandoff,
  useCreateStrategy,
  usePreviewStrategy,
  useStrategyDraftSync,
  useStrategyList,
  useUpdateStrategy,
} from '~/hooks/useStrategies';
import { clearLandingIdea, readLandingIdea } from '~/utils/landing-idea';
import { readNewsConditionHandoff, type NewsConditionHandoff } from '~/utils/news-strategy-handoff';
import {
  bumpPatchVersion,
  clearStrategyDraft,
  isStrategyDraftDirty,
  readStrategyDraft,
  type StrategyDraftSnapshot,
} from '~/utils/strategy-draft';
import { RecentLibraryCard } from './components/RecentLibraryCard';
import { StrategyInputCard } from './components/StrategyInputCard';
import { StrategyPreviewCard } from './components/StrategyPreviewCard';
import { StrategySaveCard } from './components/StrategySaveCard';

interface EngineForm {
  inputMode: StrategyInputMode;
  prompt: string;
  url: string;
  tags: string[];
  saveName: string;
  hasShort: boolean;
}

type DraftContent = Omit<StrategyDraftSnapshot, 'savedAt'>;

const URL_PATTERN = /^https?:\/\/[^\s/]+\.[^\s/]+/;
const DESCRIPTION_CLEARED_DURATION_MS = 8000;

function emptyForm(): EngineForm {
  return { inputMode: 'prompt', prompt: '', url: '', tags: [], saveName: '', hasShort: false };
}

function hasShortRule(rules: readonly string[]): boolean {
  return rules.some((rule) => rule.trim().toUpperCase().startsWith('SHORT'));
}

function formFromItem(item: StrategyLibraryItem): EngineForm {
  return {
    inputMode: item.inputMode ?? 'prompt',
    prompt: item.prompt ?? '',
    url: item.url ?? '',
    tags: [...item.tags],
    saveName: item.name,
    hasShort: hasShortRule(item.rules),
  };
}

function formFromDraft(draft: StrategyDraftSnapshot): EngineForm {
  return {
    inputMode: draft.inputMode,
    prompt: draft.prompt,
    url: draft.url,
    tags: [...draft.tags],
    saveName: draft.saveName,
    hasShort: draft.hasShort,
  };
}

function applyNewsHandoff(baseForm: EngineForm, handoff: NewsConditionHandoff): EngineForm {
  if (handoff.mode === 'new') {
    return {
      ...emptyForm(),
      inputMode: 'prompt',
      prompt: handoff.text,
      saveName: 'NewsSentiment_BTC_LONG',
      tags: ['News', 'Sentiment', 'Long'],
    };
  }

  const trimmedBase = baseForm.prompt.trimEnd();

  return {
    ...baseForm,
    inputMode: 'prompt',
    prompt: trimmedBase === '' ? handoff.text : `${trimmedBase} ${handoff.text}`,
  };
}

function toDraftContent(form: EngineForm, editId: string | null): DraftContent {
  return {
    editId,
    inputMode: form.inputMode,
    prompt: form.prompt,
    url: form.url,
    tags: form.tags,
    saveName: form.saveName,
    hasShort: form.hasShort,
  };
}

function isValidStrategyUrl(value: string): boolean {
  return URL_PATTERN.test(value);
}

function rulesForSave(preview: StrategyPreviewResponse, hasShort: boolean): string[] {
  if (hasShort) return preview.rules;
  const shortParts = new Set(
    preview.shortRuleText
      .split(' · ')
      .map((part) => part.trim())
      .filter((part) => part !== ''),
  );

  return preview.rules.filter((rule) => {
    const trimmed = rule.trim();

    return !shortParts.has(trimmed) && !trimmed.toUpperCase().startsWith('SHORT');
  });
}

function validationTitleForPath(path: readonly PropertyKey[]): string {
  const first = path[0];

  if (first === 'exitLong' || first === 'exitShort') return 'Exit rule';

  if (first === 'entryLong' || first === 'entryShort') return 'Entry rule';

  return 'Strategy definition';
}

function parseDefinitionForSave(
  preview: StrategyPreviewResponse,
  hasShort: boolean,
): { definition: ExecutableStrategyDefinition | null; issues: StrategyValidationCheck[] } {
  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(preview.definitionJson) as unknown;
  } catch {
    return {
      definition: null,
      issues: [
        {
          title: 'Strategy definition',
          detail: 'Generate a new preview before saving this strategy.',
          passed: false,
        },
      ],
    };
  }

  const initial = executableStrategyDefinitionSchema.safeParse(parsedJson);

  if (!initial.success) {
    return {
      definition: null,
      issues: initial.error.issues.map((issue) => ({
        title: validationTitleForPath(issue.path),
        detail: issue.message,
        passed: false,
      })),
    };
  }

  const definition = initial.data;
  const candidate =
    definition.kind === 'composite'
      ? {
          ...definition,
          blocks: definition.blocks.map((block) => ({ ...block, allowShort: hasShort })),
        }
      : definition.kind === 'rule_set'
        ? hasShort
          ? { ...definition, allowShort: true }
          : { ...definition, allowShort: false, entryShort: null, exitShort: null }
        : { ...definition, allowShort: hasShort };

  const reparsed = executableStrategyDefinitionSchema.safeParse(candidate);

  if (!reparsed.success) {
    return {
      definition: null,
      issues: reparsed.error.issues.map((issue) => ({
        title: validationTitleForPath(issue.path),
        detail: issue.message,
        passed: false,
      })),
    };
  }

  return { definition: reparsed.data, issues: [] };
}

function definitionForSave(
  preview: StrategyPreviewResponse,
  hasShort: boolean,
): ExecutableStrategyDefinition | null {
  return parseDefinitionForSave(preview, hasShort).definition;
}

function mergeValidationChecks(
  preview: StrategyPreviewResponse | null,
  issues: readonly StrategyValidationCheck[],
): StrategyValidationCheck[] {
  if (preview === null) return [];

  if (preview.canSave === false || issues.length === 0) return preview.checks;
  const merged = [...preview.checks];

  for (const issue of issues) {
    const existingIndex = merged.findIndex((check) => check.title === issue.title);

    if (existingIndex >= 0) {
      merged[existingIndex] = issue;
    } else {
      merged.push(issue);
    }
  }

  return merged;
}

/** Returns the name, or the name with the first free number when the library already has it. */
function freeName(base: string, items: StrategyLibraryItem[], exceptId: string | null): string {
  const taken = new Set(
    items.filter((item) => item.id !== exceptId).map((item) => item.name.trim().toLowerCase()),
  );

  if (!taken.has(base.toLowerCase())) return base;

  for (let number = 2; number < 100; number += 1) {
    const candidate = `${base.slice(0, 60 - String(number).length - 1)} ${String(number)}`;

    if (!taken.has(candidate.toLowerCase())) return candidate;
  }

  return base;
}

function previewFromItem(item: StrategyLibraryItem): StrategyPreviewResponse {
  const shortRule = item.rules.find((rule) => rule.trim().toUpperCase().startsWith('SHORT'));
  const exitRules = item.rules.filter((rule) => /^exit\b/i.test(rule.trim()));
  const riskRules = item.rules.filter((rule) => /stop loss|take profit/i.test(rule));
  const longRules = item.rules.filter(
    (rule) =>
      !rule.trim().toUpperCase().startsWith('SHORT') &&
      !/^exit\b/i.test(rule.trim()) &&
      !/stop loss|take profit/i.test(rule),
  );

  return {
    inputMode: item.inputMode ?? 'prompt',
    source: item.source,
    rules: item.rules,
    longRules: longRules.length > 0 ? longRules : item.rules.slice(0, 1),
    hasShortExample: shortRule !== undefined,
    shortRuleText: shortRule ?? '',
    exitSummary: exitRules.length > 0 ? exitRules.join('; ') : null,
    riskSummary:
      riskRules.length === 0 ? 'Risk settings come from the saved strategy.' : riskRules.join('; '),
    assumedTimeframe: '1h',
    timeframeAssumed: true,
    assumedPairs: 'All USDT pairs, spot',
    pairsAssumed: true,
    assumptions: [
      'These rules come from your saved strategy. Confirm them before testing.',
      'No timeframe or pairs are stored with this saved strategy. Confirm the intended markets.',
    ],
    notConverted: [],
    canSave: true,
    definitionJson: JSON.stringify(
      item.executableDefinition ?? { name: item.name, version: item.version, rules: item.rules },
      null,
      2,
    ),
    checks: [
      { title: 'Entry rule', detail: 'Entry rule found.', passed: true },
      { title: 'Exit rule', detail: 'Exit rule, stop loss, or take profit found.', passed: true },
      { title: 'Indicators', detail: 'Rules use only supported indicators.', passed: true },
    ],
    suggestedName: item.name,
    suggestedTags: [...item.tags],
  };
}

export function StrategyEnginePage(): JSX.Element {
  const workspace = useRouteLoaderData<typeof workspaceLayoutLoader>('routes/workspace-layout');
  const ownerId = workspace?.user.id ?? '';
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('edit');

  return (
    <StrategyEngineContent
      key={`${ownerId}:${editId ?? 'new'}`}
      editId={editId}
      ownerId={ownerId}
    />
  );
}

function StrategyEngineContent({ editId, ownerId }: { editId: string | null; ownerId: string }) {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const listQuery = useStrategyList();
  const items = listQuery.data?.items ?? [];
  const totalCount = listQuery.data?.totalCount ?? 0;
  const currentItem = editId === null ? null : (items.find((item) => item.id === editId) ?? null);
  const [editSnapshot, setEditSnapshot] = useState<StrategyLibraryItem | null>(currentItem);

  if (editSnapshot === null && currentItem !== null) setEditSnapshot(currentItem);
  const editItem = editSnapshot ?? currentItem;

  const [initialNewsHandoff] = useState<NewsConditionHandoff | null>(() =>
    editId === null ? readNewsConditionHandoff(window.localStorage) : null,
  );
  const [newsHandoffActive, setNewsHandoffActive] = useState(initialNewsHandoff !== null);
  const [newsHandoffNoteVisible, setNewsHandoffNoteVisible] = useState(initialNewsHandoff !== null);

  useClearNewsConditionHandoff(initialNewsHandoff !== null);

  const [initialLandingIdea] = useState<string | null>(() =>
    editId === null && initialNewsHandoff === null ? readLandingIdea(window.localStorage) : null,
  );
  const [fromLanding, setFromLanding] = useState(initialLandingIdea !== null);

  const [initialDraft] = useState<StrategyDraftSnapshot | null>(() => {
    if (initialLandingIdea !== null || initialNewsHandoff?.mode === 'new') return null;
    const draft = readStrategyDraft(window.localStorage, ownerId);

    return draft !== null && draft.editId === editId ? draft : null;
  });
  const [draftActive, setDraftActive] = useState(initialDraft !== null);
  const [draftBannerVisible, setDraftBannerVisible] = useState(
    initialDraft !== null && initialNewsHandoff === null,
  );
  const [formOverride, setFormOverride] = useState<EngineForm | null>(null);
  const [savedBaseline, setSavedBaseline] = useState<EngineForm | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [stopEditOpen, setStopEditOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const [previewState, setPreviewState] = useState<StrategyPreviewResponse | null | undefined>(
    undefined,
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewRequestId = useRef(0);
  const previewMutation = usePreviewStrategy();
  const createMutation = useCreateStrategy();
  const updateMutation = useUpdateStrategy();

  const baseline = savedBaseline ?? (editItem === null ? emptyForm() : formFromItem(editItem));
  const draftForm = initialDraft === null ? null : formFromDraft(initialDraft);
  const landingForm =
    initialLandingIdea === null ? null : { ...emptyForm(), prompt: initialLandingIdea };
  const baseInitialForm = draftActive && draftForm !== null ? draftForm : (landingForm ?? baseline);
  const initialForm =
    newsHandoffActive && initialNewsHandoff !== null
      ? applyNewsHandoff(baseInitialForm, initialNewsHandoff)
      : baseInitialForm;
  const form = formOverride ?? initialForm;
  const derivedPreview = editItem === null ? null : previewFromItem(editItem);
  const preview = previewState === undefined ? derivedPreview : previewState;
  const saveValidation = preview === null ? null : parseDefinitionForSave(preview, form.hasShort);
  const effectiveCanSave =
    preview !== null && preview.canSave !== false && saveValidation?.definition !== null;
  const effectiveChecks = mergeValidationChecks(preview, saveValidation?.issues ?? []);
  const isSaving = createMutation.isPending || updateMutation.isPending;

  useStrategyDraftSync({
    ownerId,
    current: toDraftContent(form, editId),
    baseline: toDraftContent(baseline, editId),
    enabled: editId === null || editItem !== null || draftActive,
  });

  const trimmedName = form.saveName.trim();
  const duplicateName =
    trimmedName !== '' &&
    items.some(
      (item) => item.id !== editId && item.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    );
  const nameError = duplicateName
    ? 'Your library already has that name. Enter another name.'
    : nameTouched && trimmedName === ''
      ? 'Enter a strategy name.'
      : null;

  function patchForm(patch: Partial<EngineForm>): void {
    setJustSaved(false);
    setFormOverride((current) => ({ ...(current ?? form), ...patch }));
  }

  function resetPreview(): void {
    previewRequestId.current += 1;
    previewMutation.reset();
    setPreviewError(null);
    setPreviewState(null);
  }

  function handleInputModeChange(mode: StrategyInputMode): void {
    if (mode === form.inputMode) return;
    patchForm({ inputMode: mode });
    setUrlError(null);
    resetPreview();
  }

  function handlePromptChange(value: string): void {
    patchForm({ prompt: value });
    resetPreview();
  }

  function handleUrlChange(value: string): void {
    patchForm({ url: value });
    setUrlError(null);
    resetPreview();
  }

  function handleClear(): void {
    const previousPrompt = form.prompt;

    if (fromLanding) {
      clearLandingIdea(window.localStorage);
      setFromLanding(false);
    }
    setNewsHandoffNoteVisible(false);
    patchForm({ prompt: '' });
    resetPreview();
    toast('Description cleared.', {
      duration: DESCRIPTION_CLEARED_DURATION_MS,
      action: {
        label: 'Undo',
        onClick: () => {
          patchForm({ prompt: previousPrompt });
        },
      },
    });
  }

  function handlePreview(): void {
    if (form.inputMode === 'url') {
      const trimmedUrl = form.url.trim();

      if (!isValidStrategyUrl(trimmedUrl)) {
        setUrlError('Enter a full link starting with https://');

        return;
      }
    } else if (form.prompt.trim() === '') {
      toast.error('Describe the entry, exit and stop loss of your strategy.');

      return;
    }

    setUrlError(null);
    setPreviewError(null);
    const requestId = previewRequestId.current + 1;

    previewRequestId.current = requestId;
    const input =
      form.inputMode === 'prompt'
        ? { inputMode: 'prompt' as const, prompt: form.prompt.trim() }
        : { inputMode: 'url' as const, url: form.url.trim() };

    previewMutation.mutate(input, {
      onSuccess: (data) => {
        if (previewRequestId.current !== requestId) return;

        if (fromLanding) {
          clearLandingIdea(window.localStorage);
          setFromLanding(false);
        }
        setNewsHandoffNoteVisible(false);
        setPreviewState(data);
        setJustSaved(false);
        setFormOverride((current) => {
          const base = current ?? form;

          return {
            ...base,
            hasShort: data.hasShortExample,
            saveName:
              base.saveName.trim() === ''
                ? freeName(data.suggestedName, items, editId)
                : base.saveName,
            tags: base.tags.length === 0 ? [...data.suggestedTags] : base.tags,
          };
        });
      },
      onError: (error) => {
        if (previewRequestId.current !== requestId) return;
        setPreviewError(error.message);
      },
    });
  }

  function handleDiscardDraft(): void {
    clearStrategyDraft(window.localStorage, ownerId);
    setDraftActive(false);
    setDraftBannerVisible(false);
    setNewsHandoffActive(false);
    setNewsHandoffNoteVisible(false);
    setFormOverride(null);
    setNameTouched(false);
    previewRequestId.current += 1;
    previewMutation.reset();
    setPreviewError(null);
    setPreviewState(undefined);
  }

  function handleStopEditing(): void {
    if (isStrategyDraftDirty(toDraftContent(form, editId), toDraftContent(baseline, editId))) {
      setStopEditOpen(true);

      return;
    }
    clearStrategyDraft(window.localStorage, ownerId);
    void navigate('/library');
  }

  function handleDiscardChanges(): void {
    clearStrategyDraft(window.localStorage, ownerId);
    setStopEditOpen(false);
    void navigate('/library');
  }

  async function handleSave(): Promise<void> {
    setNameTouched(true);

    if (trimmedName === '') {
      toast.error('Enter a strategy name.');

      return;
    }

    if (duplicateName) {
      toast.error('Your library already has that name. Enter another name.');

      return;
    }

    if (preview === null) {
      toast.error('Open a strategy preview before saving.');

      return;
    }

    if (!effectiveCanSave) {
      toast.error('Include entry and exit rules before saving.');

      return;
    }

    const executableDefinition = definitionForSave(preview, form.hasShort);

    if (executableDefinition === null) {
      toast.error('Include entry and exit rules before saving.');

      return;
    }
    const input = {
      name: trimmedName,
      inputMode: form.inputMode,
      prompt: form.inputMode === 'prompt' ? form.prompt.trim() : null,
      url: form.inputMode === 'url' ? form.url.trim() : null,
      tags: form.tags,
      includeShortExample: form.hasShort,
      rules: rulesForSave(preview, form.hasShort),
      executableDefinition,
    };

    try {
      const saved =
        editItem === null
          ? await createMutation.mutateAsync(input)
          : await updateMutation.mutateAsync({
              id: editItem.id,
              input: { ...input, expectedRevision: editItem.revision },
            });

      clearStrategyDraft(window.localStorage, ownerId);
      clearLandingIdea(window.localStorage);
      setFromLanding(false);
      setNewsHandoffActive(false);
      setNewsHandoffNoteVisible(false);
      setDraftActive(false);
      setDraftBannerVisible(false);
      setSavedBaseline(formFromItem(saved));
      setEditSnapshot(saved);
      setFormOverride(formFromItem(saved));
      setPreviewState(undefined);
      setJustSaved(true);

      if (editItem === null) {
        setSearchParams({ edit: saved.id }, { replace: true });
      }

      toast.success(`Saved "${saved.name}".`, {
        duration: DESCRIPTION_CLEARED_DURATION_MS,
        action: {
          label: 'Backtest it',
          onClick: () => {
            void navigate(`/backtest?strategy=${encodeURIComponent(saved.id)}`, {
              state: { from: 'Strategy Engine' },
            });
          },
        },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the strategy.');
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">Strategy Engine</h1>
          <p className="text-sm text-muted-foreground">
            Describe a trading idea or add a public link. Review generated rules, confirm
            assumptions, and refine your strategy.
          </p>
        </div>
        <Link to="/library" className="text-sm font-semibold">
          Strategy library ({totalCount})
        </Link>
      </div>

      <ol aria-label="Strategy workflow" className="flex flex-wrap gap-2 text-sm">
        <li
          aria-current={preview === null && !justSaved ? 'step' : undefined}
          className="rounded-full border px-3 py-1.5 aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:font-semibold"
        >
          1. Describe
        </li>
        <li
          aria-current={preview !== null && !justSaved ? 'step' : undefined}
          className="rounded-full border px-3 py-1.5 aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:font-semibold"
        >
          2. Review rules
        </li>
        <li
          aria-current={justSaved ? 'step' : undefined}
          className="rounded-full border px-3 py-1.5 aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:font-semibold"
        >
          3. Save to library
        </li>
      </ol>

      {fromLanding && editItem === null ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info/10 p-3 text-sm"
        >
          <span className="flex-1">
            We kept the idea you wrote on the home page. Select <strong>Analyze strategy</strong> to
            review the generated rules before backtesting.
          </span>
        </div>
      ) : null}

      {newsHandoffNoteVisible && initialNewsHandoff !== null && editItem === null ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info/10 p-3 text-sm"
        >
          <span className="flex-1">
            {initialNewsHandoff.mode === 'new'
              ? 'Started from the News sentiment sample. Select Analyze strategy to review the rules before saving.'
              : 'Added a News sentiment condition to the end of the description. Select Analyze strategy to include it.'}
          </span>
        </div>
      ) : null}

      {draftBannerVisible && initialDraft !== null ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"
        >
          <span className="flex-1 text-warning">
            Restored your unsaved changes from {initialDraft.savedAt}.
          </span>
          <Button type="button" variant="outline" size="sm" onClick={handleDiscardDraft}>
            Discard draft
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraftBannerVisible(false);
            }}
          >
            Keep
          </Button>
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
              Saving updates this strategy in your library. Past backtest runs keep the
              configuration they ran with.
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleStopEditing}>
            Stop editing
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 min-[1120px]:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
        <StrategyInputCard
          className="min-w-0 min-[1120px]:sticky min-[1120px]:top-5"
          inputMode={form.inputMode}
          prompt={form.prompt}
          url={form.url}
          urlError={urlError}
          isPending={previewMutation.isPending}
          onInputModeChange={handleInputModeChange}
          onPromptChange={handlePromptChange}
          onUrlChange={handleUrlChange}
          onPreview={handlePreview}
          onClear={handleClear}
        />
        <div className="flex min-w-0 flex-col gap-5">
          <StrategyPreviewCard
            className="min-w-0"
            preview={preview}
            isPending={previewMutation.isPending}
            errorMessage={previewError}
            hasShort={form.hasShort}
            onRetry={handlePreview}
            onHasShortChange={(value) => {
              patchForm({ hasShort: value });
            }}
          />
          {preview !== null ? (
            <StrategySaveCard
              className="min-w-0"
              statusLabel={
                justSaved ? 'Saved' : effectiveCanSave ? 'Ready to save' : 'Needs revision'
              }
              preview={preview}
              canSave={effectiveCanSave}
              checks={effectiveChecks}
              versionLabel={
                editItem === null ? '1.0.0 auto' : `${bumpPatchVersion(editItem.version)} on save`
              }
              name={form.saveName}
              nameError={nameError}
              tags={form.tags}
              source={form.inputMode === 'url' ? 'Imported from a link' : 'Written by you'}
              isEditing={editItem !== null}
              isPending={isSaving}
              onNameChange={(value) => {
                patchForm({ saveName: value });
              }}
              onNameBlur={() => {
                setNameTouched(true);
              }}
              onTagsChange={(tags) => {
                patchForm({ tags });
              }}
              onSave={() => {
                void handleSave();
              }}
            />
          ) : null}
        </div>
      </div>

      <RecentLibraryCard />

      <Dialog open={stopEditOpen} onOpenChange={setStopEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-6 wrap-anywhere">
              Discard changes to {editItem?.name ?? form.saveName}?
            </DialogTitle>
            <DialogDescription>
              Your edits since the last save will be lost. The saved version in your library stays
              as it is.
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
