import { useState } from 'react';
import {
  searchSaveRequestSchema,
  type ExecutableStrategyDefinition,
  type SearchAttemptPage,
  type SearchAuditResponse,
  type SearchCandidateDetail,
  type SearchCandidateState,
  type SingleStrategyDefinition,
} from '@crypto-force/shared';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '~/components/ui/dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Field, FieldLabel } from '~/components/ui/field';
import { formatSearchRatio, VOTE_METHOD_LABELS } from '~/utils/discovery';

const CANDIDATE_STATE_BADGE: Record<
  SearchCandidateState,
  { label: string; variant: 'success' | 'warning' | 'info' | 'destructive' | 'outline' }
> = {
  pending: { label: 'Pending', variant: 'outline' },
  completed: { label: 'Completed', variant: 'info' },
  accepted_success: { label: 'Accepted', variant: 'success' },
  accepted_failure: { label: 'Evaluation failed', variant: 'destructive' },
  discarded: { label: 'Discarded', variant: 'outline' },
};

function formatDate(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatSignedPercent(value: number): string {
  const sign = value >= 0 ? '+' : '';

  return `${sign}${value.toFixed(1)}%`;
}

function describeSingleBlock(block: SingleStrategyDefinition): {
  title: string;
  params: string[];
} {
  switch (block.kind) {
    case 'ma_crossover':
      return {
        title: 'Moving Average (MA)',
        params: [
          `Type: ${block.maType.toUpperCase()}`,
          `Fast: ${block.fastPeriod}`,
          `Slow: ${block.slowPeriod}`,
          `Mode: ${block.signalMode}`,
        ],
      };
    case 'rsi':
      return {
        title: 'RSI',
        params: [
          `Period: ${block.period}`,
          `Oversold: ${block.oversold}`,
          `Overbought: ${block.overbought}`,
        ],
      };
    case 'bollinger_bands':
      return {
        title: 'Bollinger Bands',
        params: [
          `Period: ${block.period}`,
          `Std dev: ${block.stdDevMultiplier}`,
          `Mode: ${block.mode}`,
        ],
      };
    case 'support_resistance':
      return {
        title: 'Support / Resistance',
        params: [
          `Lookback: ${block.lookback}`,
          `Tolerance: ${block.tolerancePercent}%`,
          `Mode: ${block.mode}`,
        ],
      };
    case 'news_sentiment':
      return {
        title: 'News Sentiment',
        params: [
          `Lookback: ${block.lookbackHours}h`,
          `Buy threshold: ${block.buyThreshold}`,
          `Sell threshold: ${block.sellThreshold}`,
          `Minimum confidence: ${block.minConfidence}`,
          `Minimum articles: ${block.minArticles}`,
        ],
      };
    case 'macd':
      return {
        title: 'MACD',
        params: [
          `Fast: ${block.fastPeriod}`,
          `Slow: ${block.slowPeriod}`,
          `Signal: ${block.signalPeriod}`,
          `Mode: ${block.signalMode}`,
        ],
      };
  }
}

function getRiskSummaryItems(definition: ExecutableStrategyDefinition): string[] {
  const parts: string[] = [];

  if ('allowShort' in definition) {
    parts.push(definition.allowShort ? 'Long & short' : 'Long only');
  }
  parts.push(
    definition.stopLossPercent !== null
      ? `Stop loss ${definition.stopLossPercent}%`
      : 'No stop loss',
  );
  parts.push(
    definition.takeProfitPercent !== null
      ? `Take profit ${definition.takeProfitPercent}%`
      : 'No take profit',
  );

  return parts;
}

function InlineMetaList({ items }: { items: readonly string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
      {items.map((item) => (
        <span key={item}>{item}</span>
      ))}
    </div>
  );
}

function DefinitionSummary({ definition }: { definition: ExecutableStrategyDefinition }) {
  const riskItems = getRiskSummaryItems(definition);

  if (definition.kind === 'composite') {
    const totalWeight = definition.weights.reduce((sum, weight) => sum + weight, 0);

    return (
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">Composite strategy</span>
          <Badge variant="outline">{VOTE_METHOD_LABELS[definition.voteMethod]}</Badge>
        </div>
        <ul className="flex flex-col gap-2">
          {definition.blocks.map((block, index) => {
            const described = describeSingleBlock(block);
            const rawWeight = definition.weights[index];
            const weightLabel =
              definition.voteMethod === 'weighted' && rawWeight !== undefined
                ? totalWeight > 0
                  ? `${((rawWeight / totalWeight) * 100).toFixed(0)}% weight`
                  : `Weight ${rawWeight.toFixed(2)}`
                : null;

            return (
              <li
                key={`${block.kind}-${index}`}
                className="flex flex-col gap-1 rounded-md border bg-background px-3 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{described.title}</span>
                  {weightLabel && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {weightLabel}
                    </span>
                  )}
                </div>
                <InlineMetaList items={described.params} />
              </li>
            );
          })}
        </ul>
        <InlineMetaList items={riskItems} />
      </div>
    );
  }

  if (definition.kind === 'rule_set') {
    return (
      <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 text-sm">
        <span className="font-semibold">Rule-set strategy</span>
        <InlineMetaList items={riskItems} />
      </div>
    );
  }

  const described = describeSingleBlock(definition);

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3 text-sm">
      <span className="font-semibold">{described.title}</span>
      <InlineMetaList items={described.params} />
      <InlineMetaList items={riskItems} />
    </div>
  );
}

export function SearchCandidateDialog({
  candidate,
  sessionExpiresAt,
  onClose,
  onSave,
  onRetest,
  disabled,
  audit,
  attempts,
  onNextAudit,
  onNextAttempts,
  savedName,
}: {
  candidate: SearchCandidateDetail | null;
  sessionExpiresAt: string | null;
  onClose: () => void;
  onSave: (name: string) => void;
  onRetest: () => void;
  disabled: boolean;
  audit: SearchAuditResponse | undefined;
  attempts: SearchAttemptPage | undefined;
  onNextAudit: () => void;
  onNextAttempts: () => void;
  savedName: string | null;
}) {
  const [name, setName] = useState('');
  const effectiveExpiresAt = sessionExpiresAt ?? candidate?.expiresAt ?? null;
  const candidateTitle =
    candidate?.metrics?.name ??
    (candidate ? `Candidate #${candidate.sequence}` : 'Search candidate');
  const stateBadge = candidate ? CANDIDATE_STATE_BADGE[candidate.state] : null;

  return (
    <Dialog
      open={candidate !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="break-words">{candidateTitle}</DialogTitle>
            {stateBadge && <Badge variant={stateBadge.variant}>{stateBadge.label}</Badge>}
          </div>
          <DialogDescription>
            Retained candidate definition, evaluation metrics, and audit records.
          </DialogDescription>
        </DialogHeader>
        {candidate && (
          <div className="flex flex-col gap-4">
            {candidate.metrics && (
              <dl className="grid grid-cols-2 gap-3 rounded-lg border p-3 tabular-nums sm:grid-cols-4">
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">Score</dt>
                  <dd className="text-base font-semibold">{candidate.metrics.score.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Return
                  </dt>
                  <dd
                    className={`text-base font-semibold ${
                      candidate.metrics.netReturnPercent >= 0 ? 'text-success' : 'text-destructive'
                    }`}
                  >
                    {formatSignedPercent(candidate.metrics.netReturnPercent)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Win rate
                  </dt>
                  <dd className="text-base font-semibold">
                    {candidate.metrics.winRatePercent.toFixed(1)}%
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Max DD
                  </dt>
                  <dd className="text-base font-semibold text-destructive">
                    {candidate.metrics.maxDrawdownPercent.toFixed(1)}%
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Sharpe ratio
                  </dt>
                  <dd className="text-base font-semibold">
                    {formatSearchRatio(candidate.metrics.sharpeRatio)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Profit factor
                  </dt>
                  <dd className="text-base font-semibold">
                    {formatSearchRatio(candidate.metrics.profitFactor)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-muted-foreground uppercase">
                    Trades
                  </dt>
                  <dd className="flex items-center gap-1.5 text-base font-semibold">
                    <span>{candidate.metrics.totalTrades}</span>
                    {candidate.metrics.fewTrades && <Badge variant="outline">few</Badge>}
                  </dd>
                </div>
              </dl>
            )}

            {effectiveExpiresAt && (
              <p className="text-xs text-muted-foreground">
                Retained until{' '}
                <strong className="font-medium text-foreground">
                  {formatDate(effectiveExpiresAt)}
                </strong>
                . Save to Library if you want to keep this strategy permanently.
              </p>
            )}

            <DefinitionSummary definition={candidate.definition} />

            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <Field>
                <FieldLabel htmlFor="candidate-save-name">Strategy name</FieldLabel>
                <Input
                  id="candidate-save-name"
                  placeholder="Enter a name to save in Library"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                />
              </Field>
              {savedName && (
                <p className="text-sm text-success">
                  Saved <strong>{savedName}</strong>.{' '}
                  <a href="/library" className="font-semibold underline">
                    Open Library
                  </a>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  disabled={
                    disabled ||
                    candidate.state !== 'accepted_success' ||
                    !searchSaveRequestSchema.safeParse({ name }).success
                  }
                  onClick={() => {
                    onSave(name);
                  }}
                >
                  Save to Library
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled || candidate.state !== 'accepted_success'}
                  onClick={onRetest}
                >
                  Re-test
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/search/sessions/${candidate.sessionId}/audit?atEventRevision=${candidate.eventRevision}`}
                  >
                    Download audit
                  </a>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <a href={`/api/search/sessions/${candidate.sessionId}/candles`}>
                    Download candles
                  </a>
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <details className="rounded-lg border px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">Raw definition JSON</summary>
                <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-muted/40 p-3 font-mono text-xs">
                  {JSON.stringify(candidate.definition, null, 2)}
                </pre>
              </details>
              <details className="rounded-lg border px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">Audit page</summary>
                <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-muted/40 p-3 font-mono text-xs">
                  {JSON.stringify(audit?.candidates.items ?? [], null, 2)}
                </pre>
                <div className="mt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!audit?.candidates.nextCursor}
                    onClick={onNextAudit}
                  >
                    Next audit page
                  </Button>
                </div>
              </details>
              <details className="rounded-lg border px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium">Attempts</summary>
                <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-muted/40 p-3 font-mono text-xs">
                  {JSON.stringify(attempts?.items ?? [], null, 2)}
                </pre>
                <div className="mt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!attempts?.nextCursor}
                    onClick={onNextAttempts}
                  >
                    Next attempts page
                  </Button>
                </div>
              </details>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
