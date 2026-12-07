import { useState } from 'react';
import type { StrategyPreviewResponse, StrategyValidationCheck } from '@crypto-force/shared';
import { AlertCircle, AlertTriangle, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { cn } from '~/utils/cn';
import { WorkspaceStatus } from './WorkspaceStatus';

interface StrategySaveCardProps {
  preview: StrategyPreviewResponse | null;
  canSave: boolean;
  checks?: readonly StrategyValidationCheck[];
  versionLabel: string;
  name: string;
  nameError: string | null;
  tags: string[];
  source: string;
  isEditing: boolean;
  isPending: boolean;
  onNameChange: (value: string) => void;
  onNameBlur: () => void;
  onTagsChange: (tags: string[]) => void;
  onSave: () => void;
  statusLabel: string;
  className?: string;
}

export function StrategySaveCard({
  preview,
  canSave,
  checks,
  versionLabel,
  name,
  nameError,
  tags,
  source,
  isEditing,
  isPending,
  onNameChange,
  onNameBlur,
  onTagsChange,
  onSave,
  statusLabel,
  className,
}: StrategySaveCardProps) {
  const [checksToggle, setChecksToggle] = useState<{
    preview: StrategyPreviewResponse | null;
    blocked: boolean;
    expanded: boolean;
  } | null>(null);
  const [tagDraft, setTagDraft] = useState('');

  const effectiveChecks = checks ?? preview?.checks ?? [];
  const isSaveBlocked = preview !== null && (!canSave || preview.canSave === false);
  const hasFailedChecks = isSaveBlocked || effectiveChecks.some((check) => !check.passed);
  const showChecks =
    checksToggle !== null &&
    checksToggle.preview === preview &&
    checksToggle.blocked === isSaveBlocked
      ? checksToggle.expanded
      : hasFailedChecks;
  const hasWarnings =
    preview !== null &&
    (preview.assumptions.length > 0 ||
      preview.timeframeAssumed !== false ||
      preview.pairsAssumed !== false ||
      (preview.notConverted?.length ?? 0) > 0 ||
      /no stop loss/i.test(preview.riskSummary));

  function removeTag(tag: string): void {
    const previousTags = tags;

    onTagsChange(tags.filter((current) => current !== tag));
    toast(`Removed tag "${tag}".`, {
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          onTagsChange(previousTags);
        },
      },
    });
  }

  function addTag(): void {
    const tag = tagDraft.trim();

    if (tag === '') return;

    if (!tags.includes(tag)) onTagsChange([...tags, tag]);
    setTagDraft('');
  }

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold">Save to library</h2>
          <WorkspaceStatus label={statusLabel} />
        </div>
        <CardDescription>
          Review validation checks, then name and save your strategy.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">
        {preview === null ? (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-lg border border-dashed p-6 text-sm"
          >
            <strong className="text-base">Awaiting a strategy preview</strong>
            <p className="text-muted-foreground">
              Run Strategy preview first. Validation and save controls appear here afterward.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div
              role={isSaveBlocked ? 'alert' : 'status'}
              className={cn(
                'rounded-lg border p-3 text-sm',
                isSaveBlocked
                  ? 'border-destructive/40 bg-destructive/10'
                  : hasWarnings
                    ? 'border-warning/40 bg-warning/10'
                    : 'border-success/40 bg-success/10',
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                {isSaveBlocked ? (
                  <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                ) : hasWarnings ? (
                  <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                ) : (
                  <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
                )}
                <span className="flex-1">
                  {isSaveBlocked ? (
                    <>
                      <strong>Cannot save strategy yet.</strong> Include required entry and exit
                      rules before saving.
                    </>
                  ) : hasWarnings ? (
                    <>
                      <strong>Ready to save with warnings.</strong> Review the assumptions above, or
                      save as shown.
                    </>
                  ) : (
                    <>
                      <strong>Validation passed.</strong> Entry, exit, and indicator checks passed.
                    </>
                  )}
                </span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-info underline"
                  aria-expanded={showChecks}
                  onClick={() => {
                    setChecksToggle({
                      preview,
                      blocked: isSaveBlocked,
                      expanded: !showChecks,
                    });
                  }}
                >
                  {showChecks ? 'Hide checks' : 'Show checks'}
                </Button>
              </div>
              {showChecks ? (
                <ul className="mt-2 flex flex-col gap-2">
                  {effectiveChecks.map((check) => (
                    <li key={check.title} className="flex items-start gap-2">
                      {check.passed ? (
                        <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                      ) : (
                        <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                      )}
                      <span className="font-semibold">{check.title}</span>
                      <span
                        className={cn(
                          'wrap-anywhere',
                          check.passed ? 'text-muted-foreground' : 'text-destructive',
                        )}
                      >
                        {check.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_110px]">
              <div className="flex flex-col gap-2">
                <Label htmlFor="strategy-save-name">Name</Label>
                <Input
                  id="strategy-save-name"
                  maxLength={60}
                  value={name}
                  aria-invalid={nameError !== null}
                  aria-describedby={nameError === null ? undefined : 'strategy-save-name-error'}
                  onChange={(event) => {
                    onNameChange(event.target.value);
                  }}
                  onBlur={onNameBlur}
                />
                {nameError === null ? null : (
                  <p id="strategy-save-name-error" className="text-sm text-destructive">
                    {nameError}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium">Version</span>
                <output className="flex h-9 items-center text-sm text-muted-foreground">
                  {versionLabel}
                </output>
              </div>
            </div>

            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">Tags and source</summary>
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium">Tags</span>
                  <div className="flex min-h-9 flex-wrap items-center gap-2 rounded-md border border-input px-2 py-1">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="flex items-center gap-1 rounded bg-secondary py-0.5 pr-1 pl-2 text-xs"
                      >
                        {tag}
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          className="flex size-6 items-center justify-center rounded hover:bg-accent"
                          onClick={() => {
                            removeTag(tag);
                          }}
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      aria-label="Add tag"
                      placeholder="Add tag"
                      value={tagDraft}
                      className="min-w-20 flex-1 bg-transparent text-xs outline-none"
                      onChange={(event) => {
                        setTagDraft(event.target.value);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        addTag();
                      }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span>Source:</span>
                  <span>{source}</span>
                </div>
              </div>
            </details>

            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={isPending || isSaveBlocked}
              aria-busy={isPending}
              onClick={onSave}
            >
              {isEditing ? 'Save changes' : 'Save strategy'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
