import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { Badge } from '~/components/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';
import type { DiscoverySession } from '~/utils/discovery';

export function SearchActivityCard({
  session,
  busy,
  onStart,
  onControl,
  onRetry,
}: {
  session: DiscoverySession;
  busy: boolean;
  onStart: () => void;
  onControl: (action: 'pause' | 'resume' | 'stop') => void;
  onRetry: () => void;
}) {
  const active = session.status === 'running' || session.status === 'paused';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          <h2>Search activity</h2>
          <Badge variant="outline">
            {session.status === 'stopped' ? 'Stopped by you' : session.status}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">
          Demo search: results are simulated. One second represents one search minute.
        </p>
        <p className="text-sm text-muted-foreground">
          Generate candidates → Backtest → Evaluate → Rank. This process repeats until the first
          enabled stop condition is reached.
        </p>
        <div className="flex flex-wrap gap-2">
          {!active && (
            <Button disabled={busy} onClick={onStart}>
              {session.status === 'idle' ? 'Start search' : 'Start new search'}
            </Button>
          )}
          {active && (
            <>
              <Button
                disabled={busy}
                onClick={() => {
                  onControl(session.status === 'running' ? 'pause' : 'resume');
                }}
              >
                {session.status === 'running' ? 'Pause' : 'Resume'}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  onControl('stop');
                }}
              >
                Stop
              </Button>
            </>
          )}
          {session.status === 'failed' && (
            <Button variant="outline" disabled={busy} onClick={onRetry}>
              Retry with the same settings
            </Button>
          )}
        </div>
        {session.status === 'idle' ? (
          <p>No search started. Configure limits and start exploring candidates.</p>
        ) : (
          <>
            {session.reason && (
              <Alert variant={session.status === 'failed' ? 'destructive' : 'default'}>
                <AlertTitle>
                  {session.status === 'completed'
                    ? 'Search completed'
                    : session.status === 'failed'
                      ? 'Search failed'
                      : 'Stopped by you'}
                </AlertTitle>
                <AlertDescription>{session.reason}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              {(
                [
                  ['Candidates evaluated', session.evaluated, session.config.candidates],
                  ['Rounds without improvement', session.stagnant, session.config.stagnant],
                  ['Search time (minutes)', session.minutes, session.config.minutes],
                ] as const
              ).map(([label, value, max]) => (
                <div key={label} className="flex flex-col gap-2 rounded-lg border p-4">
                  <span className="text-sm text-muted-foreground">{label}</span>
                  <strong>
                    {value}
                    {max !== null ? ` / ${max}` : ''}
                  </strong>
                  {max !== null && (
                    <progress className="w-full" aria-label={label} value={value} max={max} />
                  )}
                </div>
              ))}
            </div>
            <p className="text-sm">{session.rounds} rounds</p>
            {session.best && (
              <div className="flex flex-col gap-2 rounded-lg border p-4">
                <h3 className="font-semibold">Best so far · {session.best.name}</h3>
                <p>
                  Score {session.best.score.toFixed(1)} · Return {session.best.returnPct.toFixed(1)}
                  % · Max DD {session.best.maxDrawdownPct.toFixed(1)}%
                </p>
                <p className="text-sm text-muted-foreground">
                  Re-test on independent data before drawing conclusions.
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
