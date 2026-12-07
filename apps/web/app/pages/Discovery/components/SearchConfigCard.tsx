import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import {
  backtestTimeframeSchema,
  marketPairSchema,
  type SearchPreflightResponse,
} from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import {
  SEARCH_BLOCK_LABELS,
  SEARCH_METHOD_META,
  STOP_CONDITION_META,
  VOTE_METHOD_LABELS,
  formatSearchValidationMessage,
  getSearchBlockParamMeta,
  replaceSearchBlock,
  type SearchBlockKind,
  type SearchFormValues,
} from '~/utils/discovery';

const SEARCH_METHODS = ['random', 'domain_guided'] as const;
const STOP_CONDITION_KEYS = ['candidates', 'timeMinutes', 'stagnantRounds'] as const;
const BLOCK_KINDS: readonly SearchBlockKind[] = [
  'ma_crossover',
  'rsi',
  'bollinger_bands',
  'support_resistance',
  'news_sentiment',
];
const VOTE_METHODS = ['majority', 'weighted'] as const;
const RISK_FIELDS = [
  { key: 'stopLossPercent', id: 'search-stop-loss', label: 'Stop loss (%)' },
  { key: 'takeProfitPercent', id: 'search-take-profit', label: 'Take profit (%)' },
] as const;

function formatCount(value: string | number): string {
  if (typeof value === 'number') return value.toLocaleString('en-US');

  if (/^\d+$/.test(value)) return BigInt(value).toLocaleString('en-US');

  return value;
}

function readErrorMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;

  if ('message' in error && typeof error.message === 'string' && error.message.length > 0) {
    return error.message;
  }

  if ('root' in error) {
    return readErrorMessage(error.root);
  }

  return undefined;
}

function findFirstErrorMessage(error: unknown): string | undefined {
  const direct = readErrorMessage(error);

  if (direct) return direct;

  if (Array.isArray(error)) {
    for (const item of error) {
      const found = findFirstErrorMessage(item);

      if (found) return found;
    }
  }

  return undefined;
}

function FieldError({
  id,
  message,
  kind,
}: {
  id: string;
  message: string | undefined;
  kind?: 'number' | 'enum';
}) {
  const formatted = formatSearchValidationMessage(message, kind);

  if (!formatted) return null;

  return (
    <p id={id} role="alert" className="text-xs text-destructive">
      {formatted}
    </p>
  );
}

function NumericChipGrid({
  id,
  label,
  values,
  locked,
  errorId,
  hasError,
  onCommit,
}: {
  id: string;
  label: string;
  values: readonly number[];
  locked: boolean;
  errorId: string;
  hasError: boolean;
  onCommit: (next: number[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const finiteValues = values.filter((item) => Number.isFinite(item));

  function handleAdd() {
    const trimmed = draft.trim();

    if (trimmed.length === 0) return;

    const parsed = Number(trimmed);

    if (!Number.isFinite(parsed)) return;

    if (!finiteValues.includes(parsed)) {
      const next = [...finiteValues, parsed].sort((left, right) => left - right);

      onCommit(next);
    }
    setDraft('');
  }

  return (
    <div
      className={`flex h-10 min-w-0 items-center overflow-hidden rounded-md border bg-background/60 transition-colors ${
        hasError ? 'border-destructive' : 'border-input'
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto px-2 py-1">
        {finiteValues.length === 0 ? (
          <span className="text-xs whitespace-nowrap text-muted-foreground/70">No values</span>
        ) : (
          finiteValues.map((value) => (
            <span
              key={value}
              className="inline-flex h-7 min-w-16 shrink-0 items-center justify-between gap-1.5 rounded-md border border-border/80 bg-muted/60 px-2 text-xs font-medium whitespace-nowrap text-foreground tabular-nums"
            >
              <span>{value}</span>
              <button
                type="button"
                disabled={locked}
                aria-label={`Remove ${value} from ${label}`}
                onClick={() => {
                  onCommit(finiteValues.filter((item) => item !== value));
                }}
                className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          ))
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 border-l border-border/70 px-1.5">
        <input
          id={id}
          type="number"
          step="any"
          inputMode="decimal"
          value={draft}
          disabled={locked}
          placeholder="Add…"
          aria-label={`Add value to ${label}`}
          aria-invalid={hasError}
          aria-describedby={hasError ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleAdd();
            }
          }}
          className="h-7 w-16 min-w-0 rounded-sm border border-transparent bg-transparent px-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none disabled:opacity-50"
        />
        <button
          type="button"
          disabled={locked || draft.trim().length === 0}
          aria-label={`Add to ${label}`}
          onClick={handleAdd}
          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-input bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

interface SearchSettingsFormProps {
  form: UseFormReturn<SearchFormValues>;
  locked: boolean;
  open: boolean;
  onToggleOpen: () => void;
  advancedOpen: boolean;
  onToggleAdvanced: (isOpen: boolean) => void;
  onEdit: () => void;
  onNewSeed: () => void;
  preview: SearchPreflightResponse | null;
  isPreviewPending: boolean;
}

export function SearchSettingsForm({
  form,
  locked,
  open,
  onToggleOpen,
  advancedOpen,
  onToggleAdvanced,
  onEdit,
  onNewSeed,
  preview,
  isPreviewPending,
}: SearchSettingsFormProps) {
  const values = form.watch();
  const { errors } = form.formState;
  const blockCount = values.configuration.space.blocks.length;
  const topKLabel = Number.isFinite(values.configuration.topK)
    ? `Top ${values.configuration.topK}`
    : 'Top —';

  const seedError = readErrorMessage(errors.configuration?.seed);
  const topKError = readErrorMessage(errors.configuration?.topK);

  const stopErrors = errors.configuration?.stopConditions;
  const stopRootError = readErrorMessage(stopErrors);
  const stopFieldErrors = {
    candidates: readErrorMessage(stopErrors?.candidates),
    timeMinutes: readErrorMessage(stopErrors?.timeMinutes),
    stagnantRounds: readErrorMessage(stopErrors?.stagnantRounds),
  };

  const blocksErrors = errors.configuration?.space?.blocks;
  const blocksRootError = readErrorMessage(blocksErrors);
  const hasBlocksError = Boolean(blocksRootError || blocksErrors);

  const voteMethodsError = readErrorMessage(errors.configuration?.space?.voteMethods);
  const riskErrors = {
    stopLossPercent: readErrorMessage(errors.configuration?.space?.risk?.stopLossPercent),
    takeProfitPercent: readErrorMessage(errors.configuration?.space?.risk?.takeProfitPercent),
  };
  const hasRiskError = Boolean(
    voteMethodsError || riskErrors.stopLossPercent || riskErrors.takeProfitPercent,
  );

  const evalErrors = errors.evaluation;
  const pairError = readErrorMessage(evalErrors?.pair);
  const timeframeError = readErrorMessage(evalErrors?.timeframe);
  const fromError = readErrorMessage(evalErrors?.from);
  const toError = readErrorMessage(evalErrors?.to);
  const capitalError = readErrorMessage(evalErrors?.capitalUsd);
  const feeError = readErrorMessage(evalErrors?.feePercent);
  const slippageError = readErrorMessage(evalErrors?.slippageBps);

  const hasAdvancedError = Boolean(
    seedError ||
    topKError ||
    capitalError ||
    feeError ||
    slippageError ||
    hasBlocksError ||
    hasRiskError,
  );
  const showAdvanced = advancedOpen || hasAdvancedError;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Search configuration</CardTitle>
          <CardDescription>
            Choose a search method, evaluation window, and stop limits. You can update these between
            runs.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls="discovery-search-settings"
          onClick={onToggleOpen}
          className="min-h-9 shrink-0 cursor-pointer gap-2 whitespace-nowrap"
        >
          Search settings
          <ChevronDown
            className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isPreviewPending ? (
          <p role="status" className="text-xs text-muted-foreground">
            Calculating search space...
          </p>
        ) : preview !== null ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
          >
            <span>
              Valid domain:{' '}
              <strong className="font-semibold text-foreground">
                {formatCount(preview.domainSize)}
              </strong>
            </span>
            <span>
              Excluded:{' '}
              <strong className="font-semibold text-foreground">
                {formatCount(preview.excludedCount)}
              </strong>
            </span>
            <span>
              Warm-up:{' '}
              <strong className="font-semibold text-foreground">
                {formatCount(preview.requiredWarmupBars)} bars
              </strong>
            </span>
            <span>
              Seed:{' '}
              <strong className="font-semibold text-foreground">
                {preview.configuration.seed}
              </strong>
            </span>
          </div>
        ) : null}

        {open ? (
          <div id="discovery-search-settings" className="flex flex-col gap-5 border-t pt-4">
            {locked ? (
              <p
                role="note"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-200"
              >
                Settings are locked while this search is in progress. Stop it to change them.
              </p>
            ) : null}

            <fieldset
              disabled={locked}
              onChange={onEdit}
              className="flex min-w-0 flex-col gap-5 border-0 p-0"
            >
              <div className="flex flex-col gap-2">
                <span id="search-method-label" className="text-sm font-semibold">
                  Search method
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby="search-method-label"
                  className="grid grid-cols-1 gap-3 md:grid-cols-3"
                >
                  {SEARCH_METHODS.map((method) => {
                    const meta = SEARCH_METHOD_META[method];
                    const selected = values.configuration.method === method;

                    return (
                      <label
                        key={method}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                          selected
                            ? 'border-primary bg-primary/10'
                            : 'border-border bg-card/50 hover:border-foreground/30'
                        } ${locked ? 'cursor-not-allowed opacity-60' : ''}`}
                      >
                        <input
                          type="radio"
                          value={method}
                          className="mt-0.5 size-4 accent-primary"
                          {...form.register('configuration.method')}
                        />
                        <span className="flex flex-col gap-0.5">
                          <span className="text-sm font-semibold text-foreground">
                            {meta.label}
                          </span>
                          <span className="text-xs leading-relaxed text-muted-foreground">
                            {meta.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                  <div
                    aria-disabled="true"
                    className="flex items-start gap-3 rounded-lg border border-dashed border-border/70 bg-muted/20 p-3 opacity-60"
                  >
                    <input type="radio" disabled className="mt-0.5 size-4" />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-foreground">
                        Genetic{' '}
                        <span className="text-xs font-normal text-muted-foreground">
                          (not supported)
                        </span>
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        Evolutionary crossover and mutation across generations.
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">Evaluation window</span>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor="search-eval-pair">Pair</Label>
                    <Select
                      value={values.evaluation.pair}
                      disabled={locked}
                      onValueChange={(value) => {
                        const parsed = marketPairSchema.safeParse(value);

                        if (parsed.success) {
                          form.setValue('evaluation.pair', parsed.data, { shouldValidate: true });
                          onEdit();
                        }
                      }}
                    >
                      <SelectTrigger
                        id="search-eval-pair"
                        className="h-9 w-full"
                        aria-invalid={Boolean(pairError)}
                        aria-describedby={pairError ? 'search-eval-pair-error' : undefined}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {marketPairSchema.options.map((pair) => (
                          <SelectItem key={pair} value={pair}>
                            {pair}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldError id="search-eval-pair-error" message={pairError} />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor="search-eval-timeframe">Timeframe</Label>
                    <Select
                      value={values.evaluation.timeframe}
                      disabled={locked}
                      onValueChange={(value) => {
                        const parsed = backtestTimeframeSchema.safeParse(value);

                        if (parsed.success) {
                          form.setValue('evaluation.timeframe', parsed.data, {
                            shouldValidate: true,
                          });
                          onEdit();
                        }
                      }}
                    >
                      <SelectTrigger
                        id="search-eval-timeframe"
                        className="h-9 w-full"
                        aria-invalid={Boolean(timeframeError)}
                        aria-describedby={
                          timeframeError ? 'search-eval-timeframe-error' : undefined
                        }
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {backtestTimeframeSchema.options.map((timeframe) => (
                          <SelectItem key={timeframe} value={timeframe}>
                            {timeframe}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldError id="search-eval-timeframe-error" message={timeframeError} />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor="search-eval-from">From</Label>
                    <Input
                      id="search-eval-from"
                      type="date"
                      aria-invalid={Boolean(fromError)}
                      aria-describedby={fromError ? 'search-eval-from-error' : undefined}
                      {...form.register('evaluation.from')}
                    />
                    <FieldError id="search-eval-from-error" message={fromError} />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor="search-eval-to">To</Label>
                    <Input
                      id="search-eval-to"
                      type="date"
                      aria-invalid={Boolean(toError)}
                      aria-describedby={toError ? 'search-eval-to-error' : undefined}
                      {...form.register('evaluation.to')}
                    />
                    <FieldError id="search-eval-to-error" message={toError} />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border bg-card/50 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">Stop conditions</h3>
                  <p className="text-xs text-muted-foreground">
                    Stop when any of these is reached.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                  {STOP_CONDITION_KEYS.map((key) => {
                    const meta = STOP_CONDITION_META[key];
                    const enabled = values.configuration.stopConditions[key] !== null;
                    const checkboxId = `stop-${key}-enabled`;
                    const inputId = `stop-${key}-value`;
                    const fieldError = stopFieldErrors[key];
                    const fieldErrorId = `stop-${key}-error`;

                    return (
                      <div key={key} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                          <div className="flex min-h-9 items-center gap-2">
                            <input
                              id={checkboxId}
                              type="checkbox"
                              className="size-4 cursor-pointer accent-primary"
                              checked={enabled}
                              aria-invalid={Boolean(stopRootError)}
                              aria-describedby={stopRootError ? 'stop-conditions-error' : undefined}
                              onChange={(event) => {
                                form.setValue(
                                  `configuration.stopConditions.${key}`,
                                  event.target.checked ? meta.defaultValue : null,
                                  { shouldValidate: true },
                                );
                                onEdit();
                              }}
                            />
                            <Label htmlFor={checkboxId} className="cursor-pointer font-normal">
                              {meta.label}
                            </Label>
                          </div>
                          <div className="flex items-center gap-2">
                            <Input
                              id={inputId}
                              aria-label={meta.label}
                              type="number"
                              className="w-24"
                              disabled={!enabled}
                              aria-invalid={Boolean(fieldError)}
                              aria-describedby={fieldError ? fieldErrorId : undefined}
                              {...form.register(`configuration.stopConditions.${key}`, {
                                setValueAs: (value: unknown) =>
                                  value === null || value === '' ? null : Number(value),
                              })}
                            />
                            <span className="text-xs text-muted-foreground">{meta.unit}</span>
                          </div>
                        </div>
                        <FieldError id={fieldErrorId} message={fieldError} />
                      </div>
                    );
                  })}
                </div>
                <FieldError id="stop-conditions-error" message={stopRootError} />
              </div>

              <details
                open={showAdvanced}
                onToggle={(event) => {
                  onToggleAdvanced(event.currentTarget.open);
                }}
                className="rounded-lg border bg-card/50"
              >
                <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
                  <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <ChevronDown
                      className={`size-4 text-muted-foreground transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                    Advanced settings
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className="h-6 shrink-0 whitespace-nowrap tabular-nums"
                    >
                      {blockCount === 1 ? '1 block' : `${blockCount} blocks`}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="h-6 shrink-0 whitespace-nowrap tabular-nums"
                    >
                      {topKLabel}
                    </Badge>
                  </span>
                </summary>

                <div className="flex flex-col gap-5 border-t px-4 py-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="search-seed">Seed</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="search-seed"
                          type="number"
                          className="min-w-0 flex-1"
                          aria-invalid={Boolean(seedError)}
                          aria-describedby={seedError ? 'search-seed-error' : undefined}
                          {...form.register('configuration.seed', { valueAsNumber: true })}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={locked || isPreviewPending}
                          onClick={onNewSeed}
                          className="shrink-0 cursor-pointer whitespace-nowrap"
                        >
                          New seed
                        </Button>
                      </div>
                      <FieldError id="search-seed-error" message={seedError} />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="search-top-k">Top-K limit</Label>
                      <Input
                        id="search-top-k"
                        type="number"
                        aria-invalid={Boolean(topKError)}
                        aria-describedby={topKError ? 'search-top-k-error' : undefined}
                        {...form.register('configuration.topK', { valueAsNumber: true })}
                      />
                      <FieldError id="search-top-k-error" message={topKError} />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="search-eval-capital">Capital (USD)</Label>
                      <Input
                        id="search-eval-capital"
                        type="number"
                        inputMode="decimal"
                        min={1}
                        step={1}
                        aria-invalid={Boolean(capitalError)}
                        aria-describedby={capitalError ? 'search-eval-capital-error' : undefined}
                        {...form.register('evaluation.capitalUsd', { valueAsNumber: true })}
                      />
                      <FieldError id="search-eval-capital-error" message={capitalError} />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="search-eval-fee">Fee (%)</Label>
                      <Input
                        id="search-eval-fee"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={1}
                        step={0.01}
                        aria-invalid={Boolean(feeError)}
                        aria-describedby={feeError ? 'search-eval-fee-error' : undefined}
                        {...form.register('evaluation.feePercent', { valueAsNumber: true })}
                      />
                      <FieldError id="search-eval-fee-error" message={feeError} />
                    </div>

                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="search-eval-slippage">Slippage (bps)</Label>
                      <Input
                        id="search-eval-slippage"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        step={1}
                        aria-invalid={Boolean(slippageError)}
                        aria-describedby={slippageError ? 'search-eval-slippage-error' : undefined}
                        {...form.register('evaluation.slippageBps', { valueAsNumber: true })}
                      />
                      <FieldError id="search-eval-slippage-error" message={slippageError} />
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 border-t pt-4">
                    <div className="flex flex-col gap-1">
                      <h3 className="text-sm font-semibold">Building blocks & test values</h3>
                      <p className="text-xs text-muted-foreground">
                        Each parameter can hold multiple test values. Add or remove chips to control
                        which combinations the search tries.
                      </p>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {BLOCK_KINDS.map((kind) => {
                          const checkboxId = `search-block-${kind}`;
                          const checked = values.configuration.space.blocks.some(
                            (block) => block.kind === kind,
                          );

                          return (
                            <div key={kind} className="flex min-h-9 items-center gap-2">
                              <input
                                id={checkboxId}
                                type="checkbox"
                                className="size-4 cursor-pointer accent-primary"
                                checked={checked}
                                aria-invalid={Boolean(blocksRootError)}
                                aria-describedby={
                                  blocksRootError ? 'search-blocks-error' : undefined
                                }
                                onChange={(event) => {
                                  form.setValue(
                                    'configuration',
                                    replaceSearchBlock(
                                      values.configuration,
                                      kind,
                                      event.target.checked,
                                    ),
                                    { shouldValidate: true },
                                  );
                                  onEdit();
                                }}
                              />
                              <Label htmlFor={checkboxId} className="cursor-pointer font-normal">
                                {SEARCH_BLOCK_LABELS[kind]}
                              </Label>
                            </div>
                          );
                        })}
                      </div>
                      <FieldError id="search-blocks-error" message={blocksRootError} />
                    </div>

                    <div className="flex flex-col gap-3">
                      {values.configuration.space.blocks.map((block, index) => {
                        const blockErrorEntry = Array.isArray(blocksErrors)
                          ? (blocksErrors[index] as unknown)
                          : undefined;
                        const blockParamErrors =
                          blockErrorEntry &&
                          typeof blockErrorEntry === 'object' &&
                          'parameters' in blockErrorEntry &&
                          blockErrorEntry.parameters &&
                          typeof blockErrorEntry.parameters === 'object'
                            ? (blockErrorEntry.parameters as Record<string, unknown>)
                            : undefined;

                        const paramEntries = Object.entries<readonly (number | string)[]>(
                          block.parameters,
                        ).map(([key, grid]) => ({
                          key,
                          grid,
                          meta: getSearchBlockParamMeta(block.kind, key),
                        }));
                        const numericParams = paramEntries.filter(
                          (entry) => entry.meta.kind === 'number',
                        );
                        const enumParams = paramEntries.filter(
                          (entry) => entry.meta.kind === 'enum',
                        );

                        return (
                          <div
                            key={block.kind}
                            className="flex flex-col gap-3 rounded-lg border bg-background/40 p-3.5"
                          >
                            <h4 className="text-sm font-semibold">
                              {SEARCH_BLOCK_LABELS[block.kind]}
                            </h4>
                            <div className="flex flex-col gap-2.5">
                              {numericParams.map(({ key, grid, meta }) => {
                                const inputId = `search-block-${block.kind}-${key}`;
                                const errorId = `${inputId}-error`;
                                const paramError = findFirstErrorMessage(blockParamErrors?.[key]);
                                const numericGrid = grid.map(Number);

                                return (
                                  <div
                                    key={key}
                                    className="grid grid-cols-1 items-start gap-1.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3"
                                  >
                                    <Label htmlFor={inputId} className="sm:pt-2.5">
                                      {meta.label}
                                    </Label>
                                    <div className="flex min-w-0 flex-col gap-1">
                                      <NumericChipGrid
                                        id={inputId}
                                        label={meta.label}
                                        values={numericGrid}
                                        locked={locked}
                                        errorId={errorId}
                                        hasError={Boolean(paramError)}
                                        onCommit={(next) => {
                                          const blocks = structuredClone(
                                            form.getValues('configuration.space.blocks'),
                                          );
                                          const current = blocks[index];

                                          if (current) {
                                            Object.assign(current.parameters, { [key]: next });
                                            form.setValue('configuration.space.blocks', blocks, {
                                              shouldValidate: true,
                                            });
                                          }
                                          onEdit();
                                        }}
                                      />
                                      <FieldError id={errorId} message={paramError} kind="number" />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            {enumParams.length > 0 && (
                              <div className="flex flex-wrap items-start gap-x-6 gap-y-3 border-t border-border/60 pt-3">
                                {enumParams.map(({ key, grid, meta }) => {
                                  if (meta.kind !== 'enum') return null;
                                  const inputId = `search-block-${block.kind}-${key}`;
                                  const errorId = `${inputId}-error`;
                                  const paramError = findFirstErrorMessage(blockParamErrors?.[key]);
                                  const selectedValues = grid.map(String);

                                  return (
                                    <div
                                      key={key}
                                      className="flex w-auto shrink-0 flex-col gap-1.5"
                                    >
                                      <span className="text-sm font-medium">{meta.label}</span>
                                      <div
                                        role="group"
                                        aria-label={`${SEARCH_BLOCK_LABELS[block.kind]} ${meta.label}`}
                                        aria-describedby={paramError ? errorId : undefined}
                                        className="flex flex-wrap gap-2"
                                      >
                                        {meta.options.map((option) => {
                                          const active = selectedValues.includes(option.value);

                                          return (
                                            <button
                                              key={option.value}
                                              type="button"
                                              disabled={locked}
                                              aria-pressed={active}
                                              onClick={() => {
                                                const next = active
                                                  ? selectedValues.filter(
                                                      (item) => item !== option.value,
                                                    )
                                                  : [...selectedValues, option.value];
                                                const blocks = structuredClone(
                                                  form.getValues('configuration.space.blocks'),
                                                );
                                                const current = blocks[index];

                                                if (current) {
                                                  Object.assign(current.parameters, {
                                                    [key]: next,
                                                  });
                                                  form.setValue(
                                                    'configuration.space.blocks',
                                                    blocks,
                                                    { shouldValidate: true },
                                                  );
                                                }
                                                onEdit();
                                              }}
                                              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 ${
                                                active
                                                  ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                                                  : 'border-border bg-transparent text-muted-foreground hover:border-foreground/40 hover:text-foreground'
                                              }`}
                                            >
                                              {active && (
                                                <Check className="size-3.5" aria-hidden="true" />
                                              )}
                                              {option.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <FieldError id={errorId} message={paramError} kind="enum" />
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 border-t pt-4">
                    <h3 className="text-sm font-semibold">Votes & fixed risk</h3>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {VOTE_METHODS.map((method) => {
                          const checkboxId = `search-vote-${method}`;

                          return (
                            <div key={method} className="flex min-h-9 items-center gap-2">
                              <input
                                id={checkboxId}
                                type="checkbox"
                                className="size-4 cursor-pointer accent-primary"
                                checked={values.configuration.space.voteMethods.includes(method)}
                                aria-invalid={Boolean(voteMethodsError)}
                                aria-describedby={
                                  voteMethodsError ? 'search-vote-methods-error' : undefined
                                }
                                onChange={(event) => {
                                  const votes = form
                                    .getValues('configuration.space.voteMethods')
                                    .filter((item) => item !== method);

                                  form.setValue(
                                    'configuration.space.voteMethods',
                                    event.target.checked ? [...votes, method] : votes,
                                    { shouldValidate: true },
                                  );
                                  onEdit();
                                }}
                              />
                              <Label htmlFor={checkboxId} className="cursor-pointer font-normal">
                                {VOTE_METHOD_LABELS[method]}
                              </Label>
                            </div>
                          );
                        })}

                        <div className="flex min-h-9 items-center gap-2">
                          <input
                            id="search-allow-short"
                            type="checkbox"
                            className="size-4 cursor-pointer accent-primary"
                            {...form.register('configuration.space.risk.allowShort')}
                          />
                          <Label
                            htmlFor="search-allow-short"
                            className="cursor-pointer font-normal"
                          >
                            Allow short positions
                          </Label>
                        </div>
                      </div>
                      <FieldError id="search-vote-methods-error" message={voteMethodsError} />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {RISK_FIELDS.map(({ key, id, label }) => {
                        const fieldError = riskErrors[key];
                        const errorId = `${id}-error`;

                        return (
                          <div key={key} className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={id}>{label}</Label>
                            <Input
                              id={id}
                              type="number"
                              step="any"
                              aria-invalid={Boolean(fieldError)}
                              aria-describedby={fieldError ? errorId : undefined}
                              {...form.register(`configuration.space.risk.${key}`, {
                                setValueAs: (value: unknown) =>
                                  value === '' || value === null ? null : Number(value),
                              })}
                            />
                            <FieldError id={errorId} message={fieldError} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </details>
            </fieldset>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
