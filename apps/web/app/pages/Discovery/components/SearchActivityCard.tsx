import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { Badge } from '~/components/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';

import type { SearchSession } from '@crypto-force/shared';

export function SearchLiveActivity({
  session,
  disabled,
  onControl,
}: {
  session: SearchSession | null;
  disabled: boolean;
  onControl: (action: 'pause' | 'resume' | 'stop') => void;
}) {
  const active = session !== null && ['running', 'pausing', 'paused'].includes(session.status);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Search activity</CardTitle>
        <Badge>{session?.status ?? 'idle'}</Badge>
      </CardHeader>
      <CardContent>
        {session ? (
          <>
            <p>
              Session {session.id} · Revision {session.eventRevision}
            </p>
            <p>
              {session.activity === 'loading_input'
                ? 'Loading market input'
                : session.activity === 'waiting_for_capacity'
                  ? 'Waiting for capacity'
                  : session.activity === 'recovering'
                    ? 'Recovering Search'
                    : ''}
            </p>
            <p>Candidates evaluated: {session.progress.evaluated}</p>
            <p>
              Rounds: {session.progress.rounds} · Stagnant rounds: {session.progress.stagnantRounds}
            </p>
            <p>Search time: {(Number(session.progress.activeMs) / 60000).toFixed(2)} minutes</p>
            <p>
              Failed evaluations: {session.progress.failed} · Reserved: {session.progress.reserved}
            </p>
            {session.best && (
              <p>
                Best so far: {session.best.name} · Score {session.best.score}
              </p>
            )}
            {session.failure && (
              <Alert variant="destructive">
                <AlertTitle>Search failed</AlertTitle>
                <AlertDescription>{session.failure.message}</AlertDescription>
              </Alert>
            )}
            {active && (
              <div className="flex gap-2">
                <Button
                  disabled={disabled || session.status === 'pausing'}
                  onClick={() => {
                    onControl(session.status === 'paused' ? 'resume' : 'pause');
                  }}
                >
                  {session.status === 'paused'
                    ? 'Resume'
                    : session.status === 'pausing'
                      ? 'Pausing'
                      : 'Pause'}
                </Button>
                <Button
                  disabled={disabled}
                  onClick={() => {
                    onControl('stop');
                  }}
                >
                  Stop
                </Button>
              </div>
            )}
          </>
        ) : (
          <p>No search started.</p>
        )}
      </CardContent>
    </Card>
  );
}
