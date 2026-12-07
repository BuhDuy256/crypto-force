import type { ReactNode } from 'react';
import { ArrowRight, BarChart3, ListOrdered, Scale, Trophy, Wand2 } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';
import { Button } from '~/components/ui/button';
import { Badge } from '~/components/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';
import type { SearchSession, SearchStatus, SearchStopReason } from '@crypto-force/shared';

type ActivityStatusKey = SearchStatus | 'idle';

const STATUS_META: Record<
  ActivityStatusKey,
  { label: string; dotClass: string; badgeClass: string }
> = {
  idle: {
    label: 'Not started',
    dotClass: 'bg-muted-foreground',
    badgeClass: 'border-border bg-muted/40 text-muted-foreground',
  },
  running: {
    label: 'Running',
    dotClass: 'bg-success',
    badgeClass: 'border-success/50 bg-success/10 text-success',
  },
  pausing: {
    label: 'Pausing',
    dotClass: 'bg-warning',
    badgeClass: 'border-warning/50 bg-warning/10 text-warning',
  },
  paused: {
    label: 'Paused',
    dotClass: 'bg-warning',
    badgeClass: 'border-warning/50 bg-warning/10 text-warning',
  },
  completed: {
    label: 'Completed',
    dotClass: 'bg-info',
    badgeClass: 'border-info/50 bg-info/10 text-info',
  },
  stopped: {
    label: 'Stopped by you',
    dotClass: 'bg-muted-foreground',
    badgeClass: 'border-border bg-muted/40 text-muted-foreground',
  },
  failed: {
    label: 'Failed',
    dotClass: 'bg-destructive',
    badgeClass: 'border-destructive/50 bg-destructive/10 text-destructive',
  },
};

const ACTIVITY_LABELS: Record<NonNullable<SearchSession['activity']>, string> = {
  loading_input: 'Loading market input…',
  waiting_for_capacity: 'Waiting for capacity…',
  recovering: 'Recovering search…',
};

function formatCount(value: string | number): string {
  if (typeof value === 'number') return value.toLocaleString('en-US');

  if (/^\d+$/.test(value)) return BigInt(value).toLocaleString('en-US');

  return value;
}

function formatSignedPercent(value: number): string {
  const sign = value >= 0 ? '+' : '';

  return `${sign}${value.toFixed(1)}%`;
}

function formatJobDuration(ms: number | null): string {
  if (ms === null) return '—';

  if (ms < 1000) return `${Math.round(ms)} ms`;

  return `${(ms / 1000).toFixed(2)} s`;
}

function formatStopReason(reason: SearchStopReason, session: SearchSession): string {
  const { candidates, timeMinutes, stagnantRounds } = session.configuration.stopConditions;

  switch (reason) {
    case 'candidates':
      return candidates !== null
        ? `Reached ${formatCount(candidates)} candidates evaluated.`
        : 'Reached the candidate evaluation limit.';
    case 'time':
      return timeMinutes !== null
        ? `Reached the ${formatCount(timeMinutes)}-minute time limit.`
        : 'Reached the search time limit.';
    case 'stagnant_rounds':
      return stagnantRounds !== null
        ? `No better candidate in ${formatCount(stagnantRounds)} consecutive rounds.`
        : 'Reached the stagnant rounds limit.';
    case 'domain_exhausted':
      return 'Evaluated every valid candidate in the search space.';
    case 'safety_cap':
      return 'Reached the platform safety cap.';
  }
}

function computeProgressPercent(current: number, limit: number | null): number | null {
  if (limit === null || limit <= 0) return null;

  return Math.max(0, Math.min(100, Math.round((current / limit) * 100)));
}

interface MeterProps {
  label: string;
  value: string;
  denominator: string | null;
  subtitle: ReactNode;
  percent: number | null;
  barClass: string;
}

function KpiMeter({ label, value, denominator, subtitle, percent, barClass }: MeterProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1 p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="flex items-baseline gap-1.5 text-2xl font-semibold tabular-nums">
        <span>{value}</span>
        {denominator !== null && (
          <span className="text-sm font-normal text-muted-foreground">{denominator}</span>
        )}
      </div>
      <div className="text-xs text-muted-foreground">{subtitle}</div>
      {percent !== null && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className={`h-full transition-all ${barClass}`} style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}

export interface SearchLiveActivityProps {
  session: SearchSession | null;
  disabled: boolean;
  onControl: (action: 'pause' | 'resume' | 'stop') => void;
  onStart: () => void;
  canStart: boolean;
  startLabel: string;
  starting: boolean;
  reloadConfirmed: boolean;
  onReloadConfirmedChange: (checked: boolean) => void;
  onRetry: () => void;
  retryDisabled: boolean;
}

const PIPELINE_STEPS = [
  { label: 'Generate', icon: Wand2 },
  { label: 'Backtest', icon: BarChart3 },
  { label: 'Evaluate', icon: Scale },
  { label: 'Rank', icon: ListOrdered },
  { label: 'Leaderboard', icon: Trophy },
] as const;

export function SearchLiveActivity({
  session,
  disabled,
  onControl,
  onStart,
  canStart,
  startLabel,
  starting,
  reloadConfirmed,
  onReloadConfirmedChange,
  onRetry,
  retryDisabled,
}: SearchLiveActivityProps) {
  const statusKey: ActivityStatusKey = session?.status ?? 'idle';
  const statusMeta = STATUS_META[statusKey];
  const isIdleOrTerminal =
    session === null ||
    session.status === 'completed' ||
    session.status === 'stopped' ||
    session.status === 'failed';
  const isPaused = session?.status === 'paused';
  const isRunningOrPausing = session?.status === 'running' || session?.status === 'pausing';

  const evaluated = session ? Number(session.progress.evaluated) : 0;
  const rounds = session ? Number(session.progress.rounds) : 0;
  const stagnantRounds = session ? Number(session.progress.stagnantRounds) : 0;
  const failedCount = session ? Number(session.progress.failed) : 0;
  const reservedCount = session ? Number(session.progress.reserved) : 0;
  const elapsedMinutes = session ? Number(session.progress.activeMs) / 60_000 : 0;
  const avgJobDurationMs = session?.progress.avgJobDurationMs ?? null;
  const runningCandidates = session?.progress.runningCandidates ?? [];

  const candidatesLimit = session?.configuration.stopConditions.candidates ?? null;
  const stagnantLimit = session?.configuration.stopConditions.stagnantRounds ?? null;
  const timeLimit = session?.configuration.stopConditions.timeMinutes ?? null;

  const candidatesPct = computeProgressPercent(evaluated, candidatesLimit);
  const stagnantPct = computeProgressPercent(stagnantRounds, stagnantLimit);
  const timePct = computeProgressPercent(elapsedMinutes, timeLimit);

  const stopReasonSummary =
    session && session.stopReasons.length > 0
      ? session.stopReasons.map((reason) => formatStopReason(reason, session)).join(' ')
      : '';

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>Search activity</CardTitle>
          <span
            role="status"
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
          >
            <span className={`size-2 rounded-full ${statusMeta.dotClass}`} aria-hidden="true" />
            {statusMeta.label}
          </span>
          {session?.activity && (
            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
              {ACTIVITY_LABELS[session.activity]}
            </Badge>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isIdleOrTerminal && (
            <Button type="button" disabled={!canStart || starting} onClick={onStart}>
              {startLabel}
            </Button>
          )}
          {isPaused && (
            <>
              <Button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onControl('resume');
                }}
              >
                Resume
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  onControl('stop');
                }}
              >
                Stop
              </Button>
            </>
          )}
          {isRunningOrPausing && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={disabled || session.status === 'pausing'}
                onClick={() => {
                  onControl('pause');
                }}
              >
                {session.status === 'pausing' ? 'Pausing…' : 'Pause'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  onControl('stop');
                }}
              >
                Stop
              </Button>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/25 px-3 py-2.5 text-xs">
          <span className="mr-1 font-semibold text-foreground">Loop</span>
          {PIPELINE_STEPS.map(({ label, icon: StepIcon }, index) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                  session?.status === 'running'
                    ? 'border-success/35 bg-success/10 text-foreground'
                    : 'border-border/70 bg-background/60 text-muted-foreground'
                }`}
              >
                <StepIcon
                  className={`size-3.5 ${
                    session?.status === 'running'
                      ? 'text-success motion-safe:animate-pulse'
                      : 'text-muted-foreground'
                  }`}
                  aria-hidden="true"
                />
                {label}
              </span>
              {index < PIPELINE_STEPS.length - 1 && (
                <ArrowRight className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
              )}
            </span>
          ))}
          <span className="ml-auto hidden text-muted-foreground xl:inline">
            Repeats automatically during a run.
          </span>
        </div>

        {session === null ? (
          <div
            role="status"
            className="flex flex-col gap-1.5 rounded-lg border border-dashed bg-muted/20 p-5"
          >
            <strong className="text-sm font-semibold">No search started</strong>
            <span className="text-sm text-muted-foreground">
              Check the stop conditions above, then select Start search. The search ends
              automatically at the first condition it reaches; you can pause, resume, or stop it at
              any time.
            </span>
          </div>
        ) : (
          <>
            {session.status === 'completed' && (
              <div
                role="status"
                className="rounded-lg border border-info/40 bg-info/10 px-4 py-3 text-sm"
              >
                <strong className="font-semibold">Search completed.</strong>{' '}
                {stopReasonSummary ? `${stopReasonSummary} ` : ''}
                The leaderboard keeps the best candidates it found.
              </div>
            )}

            {session.status === 'stopped' && (
              <div role="status" className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
                <strong className="font-semibold">Stopped by you.</strong> The{' '}
                {formatCount(session.progress.evaluated)} candidates evaluated before you stopped
                are kept in the leaderboard.
              </div>
            )}

            {session.status === 'failed' && (
              <Alert variant="destructive">
                <AlertTitle>Search failed</AlertTitle>
                <AlertDescription className="flex flex-col gap-3">
                  <p>{session.failure?.message ?? 'The search stopped because of an error.'}</p>
                  {session.retryInputMode !== null && (
                    <div className="flex flex-col gap-2 border-t border-destructive/20 pt-3">
                      <p className="text-xs">
                        {session.retryInputMode === 'retained_snapshot'
                          ? 'Retry reuses the retained market input and versions.'
                          : 'Retry reloads market input. Candles can differ.'}
                      </p>
                      {session.retryInputMode === 'reload_input' && (
                        <label
                          htmlFor="search-retry-reload-confirm"
                          className="flex items-center gap-2 text-xs font-medium"
                        >
                          <input
                            id="search-retry-reload-confirm"
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={reloadConfirmed}
                            onChange={(event) => {
                              onReloadConfirmedChange(event.target.checked);
                            }}
                          />
                          <span>I accept that candles can differ</span>
                        </label>
                      )}
                      <div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            retryDisabled ||
                            (session.retryInputMode === 'reload_input' && !reloadConfirmed)
                          }
                          onClick={onRetry}
                        >
                          Retry with the same settings
                        </Button>
                      </div>
                    </div>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="grid grid-cols-1 divide-y rounded-lg border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <KpiMeter
                label="Candidates evaluated"
                value={formatCount(session.progress.evaluated)}
                denominator={candidatesLimit !== null ? `/ ${formatCount(candidatesLimit)}` : null}
                subtitle={
                  <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                    <span>{formatCount(rounds)} rounds</span>
                    {failedCount > 0 && <span>{formatCount(failedCount)} failed</span>}
                    {reservedCount > 0 && <span>{formatCount(reservedCount)} reserved</span>}
                  </span>
                }
                percent={candidatesPct}
                barClass="bg-primary"
              />
              <KpiMeter
                label="Rounds without improvement"
                value={formatCount(session.progress.stagnantRounds)}
                denominator={stagnantLimit !== null ? `/ ${formatCount(stagnantLimit)}` : null}
                subtitle={
                  stagnantLimit !== null ? 'Consecutive stagnant rounds' : 'No stagnant-round limit'
                }
                percent={stagnantPct}
                barClass="bg-warning"
              />
              <KpiMeter
                label="Search time"
                value={`${elapsedMinutes.toFixed(1)} min`}
                denominator={timeLimit !== null ? `/ ${formatCount(timeLimit)} min` : null}
                subtitle={
                  <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                    <span>{timeLimit !== null ? 'Active evaluation time' : 'No time limit'}</span>
                    {avgJobDurationMs !== null && (
                      <span>Avg {formatJobDuration(avgJobDurationMs)} / job</span>
                    )}
                  </span>
                }
                percent={timePct}
                barClass="bg-info"
              />
            </div>

            {isRunningOrPausing && (
              <div className="flex min-h-14 flex-col justify-center gap-2 rounded-lg border bg-muted/20 p-3">
                <div className="text-xs font-medium text-muted-foreground">
                  Currently backtesting ({runningCandidates.length})
                </div>
                {runningCandidates.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {runningCandidates.map((item) => (
                      <Badge key={item.id} variant="outline" className="font-normal tabular-nums">
                        #{item.sequence} {item.name}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">Waiting for next worker slot…</div>
                )}
              </div>
            )}

            {session.best !== null && (
              <div className="flex flex-col gap-1.5 rounded-lg border p-4">
                <div className="text-xs font-medium text-muted-foreground">Best so far</div>
                <div className="text-base font-semibold break-words">{session.best.name}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
                  <span>
                    Score <strong className="font-semibold">{session.best.score.toFixed(2)}</strong>
                  </span>
                  <span
                    className={
                      session.best.netReturnPercent >= 0
                        ? 'font-semibold text-success'
                        : 'font-semibold text-destructive'
                    }
                  >
                    {formatSignedPercent(session.best.netReturnPercent)}
                  </span>
                  <span className="text-destructive">
                    Max DD {session.best.maxDrawdownPercent.toFixed(1)}%
                  </span>
                </div>
                <div className="text-xs text-warning">
                  Re-test on independent data before drawing conclusions.
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
