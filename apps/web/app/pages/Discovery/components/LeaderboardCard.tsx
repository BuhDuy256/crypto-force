import { useState } from 'react';
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortFn,
} from '@tanstack/react-table';
import { Tooltip } from 'radix-ui';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { Badge } from '~/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import type { SearchCandidateSummary } from '@crypto-force/shared';
import { formatSearchRatio } from '~/utils/discovery';

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, SearchCandidateSummary>();
const metrics = [
  ['netReturnPercent', 'Return'],
  ['winRatePercent', 'Win rate'],
  ['maxDrawdownPercent', 'Max DD'],
  ['score', 'Score'],
] as const;
const scoreSort: SortFn<typeof features, SearchCandidateSummary> = (a, b) =>
  a.original.score - b.original.score ||
  a.original.maxDrawdownPercent - b.original.maxDrawdownPercent ||
  a.original.netReturnPercent - b.original.netReturnPercent;
const columns = helper.columns(
  metrics.map(([key, label]) =>
    helper.accessor(key, {
      header: label,
      sortDescFirst: true,
      ...(key === 'score'
        ? {
            sortFn: scoreSort,
          }
        : {}),
    }),
  ),
);

function formatSignedPercent(value: number): string {
  const sign = value >= 0 ? '+' : '';

  return `${sign}${value.toFixed(1)}%`;
}

const BLOCK_CHIP_STYLES: Record<string, string> = {
  MA: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
  RSI: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
  Bollinger: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
  'S/R': 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  MACD: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
};

function parseCandidateName(name: string): {
  vote: string | null;
  parts: { tag: string; detail: string }[];
} | null {
  const voteMatch = /^(Weighted vote|Majority vote):\s+(.+)$/.exec(name);
  const vote = voteMatch ? (voteMatch[1] === 'Weighted vote' ? 'Weighted' : 'Majority') : null;
  const body = voteMatch?.[2] ?? name;
  const segments = body.split(' + ').map((segment) => segment.trim());
  const parts: { tag: string; detail: string }[] = [];

  for (const segment of segments) {
    const tag = Object.keys(BLOCK_CHIP_STYLES).find(
      (key) => segment === key || segment.startsWith(`${key} `),
    );

    if (!tag) return null;
    parts.push({ tag, detail: segment });
  }

  return parts.length > 0 ? { vote, parts } : null;
}

function StrategyNameCell({ name }: { name: string }) {
  const parsed = parseCandidateName(name);

  if (!parsed) return <>{name}</>;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {parsed.parts.map((part, index) => (
          <span
            key={`${part.tag}-${index}`}
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
              BLOCK_CHIP_STYLES[part.tag] ?? 'border-border bg-muted text-foreground'
            }`}
          >
            {part.tag}
          </span>
        ))}
        {parsed.vote && (
          <span className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground">
            {parsed.vote}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-normal text-muted-foreground">
        {parsed.parts.map((part, index) => (
          <span key={`${part.tag}-detail-${index}`}>{part.detail}</span>
        ))}
      </div>
    </div>
  );
}

function MetricHelp({ label, text }: { label: string; text: string }) {
  return (
    <Tooltip.Provider>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full border border-border/80 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            ?
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="max-w-64 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-md"
            sideOffset={4}
          >
            {text}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

function Comparison({
  candidate,
  maxExtent,
}: {
  candidate: SearchCandidateSummary;
  maxExtent: number;
}) {
  const scale = Math.max(maxExtent, 1);
  const drawdownMagnitude = Math.abs(candidate.maxDrawdownPercent);
  const ddWidthPct = Math.min(50, (drawdownMagnitude / scale) * 50);
  const returnMagnitude = Math.abs(candidate.netReturnPercent);
  const retWidthPct = Math.min(50, (returnMagnitude / scale) * 50);
  const isPositiveReturn = candidate.netReturnPercent >= 0;

  return (
    <div
      role="img"
      aria-label={`Return ${formatSignedPercent(candidate.netReturnPercent)}, max drawdown ${candidate.maxDrawdownPercent.toFixed(1)}%`}
      className="relative h-4 w-full min-w-28"
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-border"
      />
      <span
        aria-hidden="true"
        className="absolute top-0 bottom-0 left-1/2 border-l border-border"
      />
      {ddWidthPct > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-[5px] h-1.5 rounded-l-xs bg-destructive/75"
          style={{
            right: '50%',
            width: `${ddWidthPct}%`,
          }}
        />
      )}
      {retWidthPct > 0 &&
        (isPositiveReturn ? (
          <span
            aria-hidden="true"
            className="absolute top-[5px] h-1.5 rounded-r-xs bg-success"
            style={{
              left: '50%',
              width: `${retWidthPct}%`,
            }}
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute top-[5px] h-1.5 rounded-l-xs bg-destructive"
            style={{
              right: '50%',
              width: `${retWidthPct}%`,
            }}
          />
        ))}
    </div>
  );
}

function LeaderboardCard({
  candidates,
  onRetest,
  onSetup,
  retestDisabled,
}: {
  candidates: SearchCandidateSummary[];
  onRetest: (candidate: SearchCandidateSummary) => void;
  onSetup: () => void;
  retestDisabled: boolean;
}) {
  const [keep, setKeep] = useState(5);
  const table = useTable({
    features,
    columns,
    data: candidates,
    initialState: { sorting: [{ id: 'score', desc: true }] },
  });
  const rows = table.getRowModel().rows.slice(0, keep);
  const sorted = table.state.sorting[0];
  const maxExtent = rows.reduce(
    (max, row) =>
      Math.max(
        max,
        Math.abs(row.original.netReturnPercent),
        Math.abs(row.original.maxDrawdownPercent),
      ),
    1,
  );

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>
            <h2>Leaderboard</h2>
          </CardTitle>
          <CardDescription>
            Top candidates from this search. Results are not evidence of future returns.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <label htmlFor="leaderboard-show-top">Show top</label>
          <Select
            value={String(keep)}
            onValueChange={(value) => {
              setKeep(Number(value));
            }}
          >
            <SelectTrigger
              id="leaderboard-show-top"
              size="sm"
              aria-label="Show top"
              className="text-xs font-medium text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[3, 5, 10, 25, 50, 100].map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">
          Display limit applies to the retained Top-K candidates.
        </p>
        {candidates.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed bg-muted/20 p-6">
            <h3 className="text-sm font-semibold">Nothing ranked yet</h3>
            <p className="text-sm text-muted-foreground">
              Start a search to compare candidate strategies here.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={onSetup}>
              Set up a search
            </Button>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto min-[600px]:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th scope="col" className="w-10 px-3 py-2.5 text-left font-medium">
                      #
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-left font-medium">
                      Strategy
                    </th>
                    {table.getHeaderGroups()[0]?.headers.map((header) => {
                      const sortDir = header.column.getIsSorted();

                      return (
                        <th
                          key={header.id}
                          scope="col"
                          className="px-3 py-2.5 text-right font-medium whitespace-nowrap"
                          aria-sort={
                            sortDir === 'desc'
                              ? 'descending'
                              : sortDir === 'asc'
                                ? 'ascending'
                                : 'none'
                          }
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {header.id === 'maxDrawdownPercent' && (
                              <MetricHelp
                                label="Max DD"
                                text="Maximum peak-to-trough decline. A value nearer zero ranks higher."
                              />
                            )}
                            {header.id === 'score' && (
                              <MetricHelp
                                label="Score"
                                text="Combines net return, maximum drawdown, and win rate."
                              />
                            )}
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className={`inline-flex h-7 cursor-pointer items-center gap-1 p-0 text-xs transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${
                                sortDir
                                  ? 'font-semibold text-foreground'
                                  : 'font-medium text-muted-foreground'
                              }`}
                            >
                              {metrics.find(([key]) => key === header.id)?.[1]}
                              {sortDir === 'desc' ? ' ↓' : sortDir === 'asc' ? ' ↑' : ''}
                            </button>
                          </div>
                        </th>
                      );
                    })}
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Sharpe
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Profit factor
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <span>Trades</span>
                        <span className="w-10" aria-hidden="true" />
                      </span>
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-center font-medium whitespace-nowrap"
                    >
                      Return vs. max drawdown
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ original: candidate }, index) => (
                    <tr key={candidate.id} className="border-t">
                      <td className="px-3 py-2.5 text-left font-medium text-muted-foreground tabular-nums">
                        {index + 1}
                      </td>
                      <th scope="row" className="min-w-48 px-3 py-2.5 text-left font-semibold">
                        <StrategyNameCell name={candidate.name} />
                      </th>
                      <td
                        className={`px-3 py-2.5 text-right font-medium tabular-nums ${
                          candidate.netReturnPercent >= 0 ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {formatSignedPercent(candidate.netReturnPercent)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {candidate.winRatePercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right text-destructive tabular-nums">
                        {candidate.maxDrawdownPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        {candidate.score.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatSearchRatio(candidate.sharpeRatio)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatSearchRatio(candidate.profitFactor)}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <span>{candidate.totalTrades}</span>
                          <span className="inline-flex w-10 justify-start">
                            {candidate.fewTrades && <Badge variant="outline">few</Badge>}
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <Comparison candidate={candidate} maxExtent={maxExtent} />
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="cursor-pointer"
                          disabled={retestDisabled}
                          onClick={() => {
                            onRetest(candidate);
                          }}
                        >
                          Inspect
                          <span className="sr-only"> {candidate.name}</span>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 min-[600px]:hidden">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 text-sm">
                  <label htmlFor="leaderboard-sort-by">Sort by</label>
                  <Select
                    value={sorted?.id ?? 'score'}
                    onValueChange={(value) => {
                      table.setSorting([{ id: value, desc: sorted?.desc ?? true }]);
                    }}
                  >
                    <SelectTrigger id="leaderboard-sort-by" aria-label="Sort by" className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {metrics.map(([key, label]) => (
                        <SelectItem key={key} value={key}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    table.setSorting([
                      { id: sorted?.id ?? 'score', desc: !(sorted?.desc ?? true) },
                    ]);
                  }}
                >
                  {sorted?.desc === false ? 'Ascending ↑' : 'Descending ↓'}
                </Button>
              </div>
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  Metric definitions
                </summary>
                <p className="text-muted-foreground">
                  Score combines net return, maximum drawdown, and win rate.
                </p>
                <p className="text-muted-foreground">
                  Max DD: maximum peak-to-trough decline. A value nearer zero ranks higher.
                </p>
              </details>
              {rows.map(({ original: candidate }, index) => (
                <article key={candidate.id} className="flex flex-col gap-3 rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      #{index + 1}
                    </span>
                    <h3 className="min-w-0 flex-1 font-semibold break-words">
                      <StrategyNameCell name={candidate.name} />
                    </h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={retestDisabled}
                      onClick={() => {
                        onRetest(candidate);
                      }}
                    >
                      Inspect
                      <span className="sr-only"> {candidate.name}</span>
                    </Button>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 tabular-nums">
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Score
                      </dt>
                      <dd className="text-base font-bold">{candidate.score.toFixed(2)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Return
                      </dt>
                      <dd
                        className={`text-base font-bold ${
                          candidate.netReturnPercent >= 0 ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {formatSignedPercent(candidate.netReturnPercent)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Max DD
                      </dt>
                      <dd className="text-base font-bold text-destructive">
                        {candidate.maxDrawdownPercent.toFixed(1)}%
                      </dd>
                    </div>
                  </dl>
                  <details className="text-sm">
                    <summary className="min-h-10 cursor-pointer py-2 font-medium text-muted-foreground">
                      More metrics
                    </summary>
                    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                      <span>Win rate {candidate.winRatePercent.toFixed(1)}%</span>
                      <span>Sharpe {formatSearchRatio(candidate.sharpeRatio)}</span>
                      <span>PF {formatSearchRatio(candidate.profitFactor)}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span>{candidate.totalTrades} trades</span>
                        {candidate.fewTrades && <Badge variant="outline">few</Badge>}
                      </span>
                    </div>
                    <Comparison candidate={candidate} maxExtent={maxExtent} />
                  </details>
                </article>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function SearchLeaderboardCard({
  candidates,
  onSelect,
  disabled,
}: {
  candidates: SearchCandidateSummary[];
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <LeaderboardCard
      candidates={candidates}
      onRetest={(candidate) => {
        onSelect(candidate.id);
      }}
      retestDisabled={disabled}
      onSetup={() => {
        document
          .querySelector<HTMLInputElement>('input[name="configuration.method"]:checked')
          ?.focus();
      }}
    />
  );
}
