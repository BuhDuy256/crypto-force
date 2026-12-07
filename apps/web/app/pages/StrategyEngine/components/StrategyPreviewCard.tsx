import { useState } from 'react';
import type { StrategyPreviewResponse } from '@crypto-force/shared';
import { Triangle } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/utils/cn';
import { WorkspaceStatus } from './WorkspaceStatus';

interface StrategyPreviewCardProps {
  preview: StrategyPreviewResponse | null;
  isPending: boolean;
  errorMessage: string | null;
  hasShort: boolean;
  onRetry: () => void;
  onHasShortChange: (value: boolean) => void;
  className?: string;
}

function Assumed() {
  return <span className="text-warning"> (assumed)</span>;
}

export function StrategyPreviewCard({
  preview,
  isPending,
  errorMessage,
  hasShort,
  onRetry,
  onHasShortChange,
  className,
}: StrategyPreviewCardProps) {
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState<string | null>(null);
  const copied = preview !== null && copiedJson === preview.definitionJson;

  async function copyJson(): Promise<void> {
    if (preview === null) return;

    try {
      await navigator.clipboard.writeText(preview.definitionJson);
      setCopiedJson(preview.definitionJson);
      toast.success('Strategy JSON copied to the clipboard.');
    } catch {
      setCopiedJson(null);
      toast.error('Could not copy the JSON. Select the text and copy it manually.');
    }
  }

  function removeShort(): void {
    onHasShortChange(false);
    toast('Short rule removed.', {
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          onHasShortChange(true);
        },
      },
    });
  }

  const statusLabel =
    preview === null ? 'Not analyzed' : preview.canSave === false ? 'Needs revision' : 'Ready';
  const longRules =
    preview === null
      ? []
      : preview.longRules !== undefined
        ? preview.longRules
        : preview.rules[0] !== undefined
          ? [preview.rules[0]]
          : [];
  const showShort = preview !== null && hasShort && preview.shortRuleText.trim() !== '';
  const exitSummary = preview?.exitSummary?.trim() ?? '';
  const notConverted = preview?.notConverted ?? [];
  const showAssumptions = preview !== null && (preview.assumptions.length > 0 || showShort);

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold">Strategy preview</h2>
          <WorkspaceStatus label={statusLabel} />
        </div>
        <CardDescription>
          Inspect generated rules, assumptions, and the strategy definition.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {isPending ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : errorMessage !== null ? (
          <Alert variant="destructive">
            <AlertTitle>Preview failed</AlertTitle>
            <AlertDescription>
              <p>{errorMessage}</p>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : preview === null ? (
          <div
            role="status"
            className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm"
          >
            <strong className="text-base">Your idea becomes a strategy here</strong>
            <p className="max-w-sm text-muted-foreground">
              Use <strong>Analyze strategy</strong> or <strong>Extract from page</strong> to inspect
              entry rules, exit rules, and risk settings. Review the result before saving it to your
              library.
            </p>
          </div>
        ) : (
          <>
            <table className="w-full border-collapse text-sm">
              <tbody>
                <tr className="border-b align-top">
                  <th
                    scope="row"
                    className="w-[32%] py-3 pr-4 text-left font-semibold text-success"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Triangle className="size-2.5 fill-current" aria-hidden="true" />
                      Go long
                    </span>
                  </th>
                  <td className="py-3 wrap-anywhere">
                    {longRules.length === 0 ? (
                      'No long rule recorded.'
                    ) : longRules.length === 1 ? (
                      longRules[0]
                    ) : (
                      <ul className="flex list-disc flex-col gap-1 pl-5">
                        {longRules.map((rule) => (
                          <li key={rule}>{rule}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
                {showShort ? (
                  <tr className="border-b align-top">
                    <th
                      scope="row"
                      className="w-[32%] py-3 pr-4 text-left font-semibold text-destructive"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Triangle className="size-2.5 rotate-180 fill-current" aria-hidden="true" />
                        Short
                      </span>
                    </th>
                    <td className="py-3 wrap-anywhere">{preview.shortRuleText}</td>
                  </tr>
                ) : null}
                {exitSummary !== '' ? (
                  <tr className="border-b align-top">
                    <th scope="row" className="w-[32%] py-3 pr-4 text-left font-semibold">
                      Exit
                    </th>
                    <td className="py-3 wrap-anywhere">{exitSummary}</td>
                  </tr>
                ) : null}
                <tr className="border-b">
                  <th scope="row" className="py-3 pr-4 text-left font-semibold">
                    Risk
                  </th>
                  <td className="py-3 wrap-anywhere">{preview.riskSummary}</td>
                </tr>
                <tr className="border-b">
                  <th scope="row" className="py-3 pr-4 text-left font-semibold">
                    Timeframe
                  </th>
                  <td className="py-3">
                    {preview.assumedTimeframe}
                    {preview.timeframeAssumed !== false ? <Assumed /> : null}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="py-3 pr-4 text-left font-semibold">
                    Pairs
                  </th>
                  <td className="py-3">
                    {preview.assumedPairs}
                    {preview.pairsAssumed !== false ? <Assumed /> : null}
                  </td>
                </tr>
              </tbody>
            </table>

            {showAssumptions ? (
              <div className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 p-4">
                <h3 className="text-sm font-semibold text-warning">Review the assumptions</h3>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed">
                  {preview.assumptions.map((assumption) => (
                    <li key={assumption}>{assumption}</li>
                  ))}
                  {showShort ? (
                    <li>
                      This preview includes a SHORT rule. Decide whether short positions belong in
                      this strategy.{' '}
                      <button
                        type="button"
                        onClick={removeShort}
                        className="text-info underline underline-offset-4 hover:text-info/80"
                      >
                        Remove short rule
                      </button>
                    </li>
                  ) : null}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Confirm these assumptions before saving. Edit your description and analyze again
                  to change them.
                </p>
              </div>
            ) : null}

            {notConverted.length > 0 ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-4">
                <h3 className="text-sm font-semibold">Not converted</h3>
                <p className="text-xs text-muted-foreground">
                  Crypto Force did not convert these parts of your input into executable rules.
                </p>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed">
                  {notConverted.map((item) => (
                    <li key={item} className="wrap-anywhere">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="min-w-0 rounded-lg border">
              <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                <h3 className="text-sm font-semibold">Strategy definition (JSON)</h3>
                <div className="ml-auto flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={showJson}
                    onClick={() => {
                      setShowJson((current) => !current);
                    }}
                  >
                    {showJson ? 'Hide' : 'Show'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void copyJson();
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
              {showJson ? (
                <pre className="max-h-[300px] w-full max-w-full overflow-auto p-3 font-mono text-xs leading-relaxed">
                  {preview.definitionJson}
                </pre>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
