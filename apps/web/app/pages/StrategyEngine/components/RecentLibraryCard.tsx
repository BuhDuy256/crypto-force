import { Link } from 'react-router';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { useStrategyList } from '~/hooks/useStrategies';

export function RecentLibraryCard() {
  const query = useStrategyList();
  const items = query.data?.items.slice(0, 3) ?? [];
  const totalCount = query.data?.totalCount ?? 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
          <h2 className="text-lg font-semibold">Your library</h2>
          <span className="text-xs text-muted-foreground">Most recently saved</span>
          <Link to="/library" className="ml-auto text-sm font-semibold">
            View all ({totalCount})
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Could not load your library</AlertTitle>
            <AlertDescription>
              <p>{query.error.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void query.refetch();
                }}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing saved yet. Preview the rules above, then save to add your first strategy.
          </p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-3">
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <Link
                    to={`/library?open=${encodeURIComponent(item.id)}`}
                    className="font-semibold wrap-anywhere hover:underline"
                  >
                    {item.name}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    v{item.version}
                  </span>
                </div>
                <p className="text-xs wrap-anywhere text-muted-foreground">
                  {item.lastRunSummary ?? 'Not backtested yet'}
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link
                    to={`/backtest?strategy=${encodeURIComponent(item.id)}`}
                    aria-label={`Backtest ${item.name}`}
                    className="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-semibold hover:bg-accent"
                  >
                    Backtest
                  </Link>
                  <Link
                    to={`/library?open=${encodeURIComponent(item.id)}`}
                    aria-label={`Open ${item.name} in the library`}
                    className="inline-flex min-h-9 items-center rounded-md px-3 text-xs font-semibold hover:bg-accent"
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
