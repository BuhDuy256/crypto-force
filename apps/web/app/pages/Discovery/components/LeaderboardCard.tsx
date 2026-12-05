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
import type { SearchCandidateSummary as DiscoveryCandidate } from '@crypto-force/shared';

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, DiscoveryCandidate>();
const metrics = [
  ['netReturnPercent', 'Return'],
  ['winRatePercent', 'Win rate'],
  ['maxDrawdownPercent', 'Max DD'],
  ['score', 'Score'],
] as const;
const scoreSort: SortFn<typeof features, DiscoveryCandidate> = (a, b) =>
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

function MetricHelp({ label, text }: { label: string; text: string }) {
  return (
    <Tooltip.Provider>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            className="size-8 rounded text-xs underline focus-visible:outline-2 focus-visible:outline-ring"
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

function Comparison({ candidate }: { candidate: DiscoveryCandidate }) {
  const total = Math.abs(candidate.netReturnPercent) + Math.abs(candidate.maxDrawdownPercent);

  return (
    <div
      role="img"
      aria-label={`Return ${candidate.netReturnPercent.toFixed(1)}%, drawdown ${candidate.maxDrawdownPercent.toFixed(1)}%`}
      className="flex h-2 w-full overflow-hidden rounded bg-muted"
    >
      <span
        className="bg-success"
        style={{
          width: `${total === 0 ? 0 : (Math.abs(candidate.netReturnPercent) / total) * 100}%`,
        }}
      />
      <span className="flex-1 bg-destructive" />
    </div>
  );
}

function LeaderboardCard({
  candidates,
  onRetest,
  onSetup,
  retestDisabled,
}: {
  candidates: DiscoveryCandidate[];
  onRetest: (candidate: DiscoveryCandidate) => void;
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

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>
          <h2>Leaderboard</h2>
        </CardTitle>
        <CardDescription>
          Top candidates from this search. Results are not evidence of future returns.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <label className="flex items-center gap-2 text-sm">
          Show top
          <select
            className="rounded-md border bg-background p-2"
            value={keep}
            onChange={(event) => {
              setKeep(Number(event.target.value));
            }}
          >
            {[3, 5, 10, 25, 50, 100].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">
          Display limit applies to the retained Top-K candidates.
        </p>
        {candidates.length === 0 ? (
          <div className="flex flex-col items-start gap-3 py-8">
            <h3 className="font-semibold">Nothing ranked yet</h3>
            <p className="text-sm text-muted-foreground">
              Start a search to compare candidate strategies here.
            </p>
            <Button variant="outline" onClick={onSetup}>
              Set up a search
            </Button>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto min-[600px]:block">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="p-2 text-left">
                      Strategy
                    </th>
                    {table.getHeaderGroups()[0]?.headers.map((header) => (
                      <th
                        key={header.id}
                        scope="col"
                        className="p-2"
                        aria-sort={
                          header.column.getIsSorted() === 'desc'
                            ? 'descending'
                            : header.column.getIsSorted() === 'asc'
                              ? 'ascending'
                              : 'none'
                        }
                      >
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {metrics.find(([key]) => key === header.id)?.[1]}
                          {header.column.getIsSorted() === 'desc'
                            ? ' ↓'
                            : header.column.getIsSorted() === 'asc'
                              ? ' ↑'
                              : ''}
                        </Button>
                        {header.id === 'maxDrawdownPercent' && (
                          <MetricHelp
                            label="Max DD"
                            text="Maximum peak-to-trough decline. A value nearer zero ranks higher."
                          />
                        )}
                        {header.id === 'score' && (
                          <MetricHelp
                            label="Score"
                            text="Combines net return, maximum drawdown, and win rate. "
                          />
                        )}
                      </th>
                    ))}
                    <th scope="col">Trades</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ original: candidate }) => (
                    <tr key={candidate.id} className="border-t">
                      <th scope="row" className="min-w-36 p-2 text-left">
                        <span>{candidate.name}</span>
                        <Comparison candidate={candidate} />
                      </th>
                      {metrics.map(([key]) => (
                        <td key={key} className="p-2 text-center tabular-nums">
                          {candidate[key].toFixed(1)}
                          {key === 'score' ? '' : '%'}
                        </td>
                      ))}
                      <td className="p-2">
                        {candidate.totalTrades}{' '}
                        {candidate.fewTrades && <Badge variant="outline">few</Badge>}
                      </td>
                      <td>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={retestDisabled}
                          onClick={() => {
                            onRetest(candidate);
                          }}
                        >
                          Open {candidate.name}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 min-[600px]:hidden">
              <label className="flex flex-wrap items-center gap-2">
                Sort by{' '}
                <select
                  className="rounded-md border bg-background p-2"
                  value={sorted?.id ?? 'score'}
                  onChange={(event) => {
                    table.setSorting([{ id: event.target.value, desc: sorted?.desc ?? true }]);
                  }}
                >
                  {metrics.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="outline"
                onClick={() => {
                  table.setSorting([{ id: sorted?.id ?? 'score', desc: !(sorted?.desc ?? true) }]);
                }}
              >
                {sorted?.desc === false ? 'Ascending ↑' : 'Descending ↓'}
              </Button>
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-3">Metric definitions</summary>
                <p>Score combines net return, maximum drawdown, and win rate.</p>
                <p>Max DD: maximum peak-to-trough decline. A value nearer zero ranks higher.</p>
              </details>
              {rows.map(({ original: candidate }) => (
                <article key={candidate.id} className="flex flex-col gap-3 rounded-lg border p-3">
                  <h3 className="font-semibold">{candidate.name}</h3>
                  <p>
                    Score {candidate.score.toFixed(1)} · Return{' '}
                    {candidate.netReturnPercent.toFixed(1)}% · Max DD{' '}
                    {candidate.maxDrawdownPercent.toFixed(1)}%
                  </p>
                  <details>
                    <summary className="min-h-11 cursor-pointer py-3">More metrics</summary>
                    <p>
                      Win rate {candidate.winRatePercent.toFixed(1)}% · {candidate.totalTrades}{' '}
                      trades {candidate.fewTrades && <Badge variant="outline">few</Badge>}
                    </p>
                    <Comparison candidate={candidate} />
                  </details>
                  <Button
                    variant="outline"
                    disabled={retestDisabled}
                    onClick={() => {
                      onRetest(candidate);
                    }}
                  >
                    Open {candidate.name}
                  </Button>
                </article>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

import type { SearchCandidateSummary } from '@crypto-force/shared';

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
      onSetup={() => document.getElementById('search-method')?.focus()}
    />
  );
}
