import type { SearchSessionHistoryPage, SearchStatus } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';
import { SEARCH_METHOD_META } from '~/utils/discovery';

const STATUS_BADGE: Record<
  SearchStatus,
  { label: string; variant: 'success' | 'warning' | 'info' | 'destructive' | 'outline' }
> = {
  running: { label: 'Running', variant: 'success' },
  pausing: { label: 'Pausing', variant: 'warning' },
  paused: { label: 'Paused', variant: 'warning' },
  completed: { label: 'Completed', variant: 'info' },
  stopped: { label: 'Stopped by you', variant: 'outline' },
  failed: { label: 'Failed', variant: 'destructive' },
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatCount(value: string): string {
  if (/^\d+$/.test(value)) return BigInt(value).toLocaleString('en-US');

  return value;
}

export function SearchHistory({
  page,
  onSelect,
  onActive,
  onNext,
}: {
  page: SearchSessionHistoryPage | undefined;
  onSelect: (id: string) => void;
  onActive: () => void;
  onNext: () => void;
}) {
  const items = page?.items ?? [];

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Search history</CardTitle>
        <Button type="button" variant="outline" size="sm" onClick={onActive}>
          Return to active search
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/20 p-5 text-sm text-muted-foreground">
            No past search sessions yet. Completed, stopped, and failed runs will appear here.
          </div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((session) => {
              const badge = STATUS_BADGE[session.status];
              const methodLabel = SEARCH_METHOD_META[session.configuration.method].label;

              return (
                <li
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      <span className="font-medium">
                        {methodLabel} · {session.evaluation.pair} {session.evaluation.timeframe}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {formatTimestamp(session.createdAt)} ·{' '}
                      {formatCount(session.progress.evaluated)} evaluated
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onSelect(session.id);
                    }}
                  >
                    View
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {page?.nextCursor && (
          <div className="flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={onNext}>
              Next history page
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
