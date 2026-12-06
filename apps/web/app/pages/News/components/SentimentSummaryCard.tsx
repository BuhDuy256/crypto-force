import type { JSX } from 'react';
import type { NewsSentimentSummary24h } from '@crypto-force/shared';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/utils/cn';
import { formatEventTypeLabel, formatNewsError, formatNewsTime } from '../news-display';

interface SentimentSummaryCardProps {
  summary: NewsSentimentSummary24h | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  className?: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;

  return Math.max(0, Math.min(100, Math.round(value)));
}

function formatPointChange(label: string, points: number): string {
  const rounded = Math.round(points);

  if (rounded > 0) return `${label} up ${rounded} pts`;

  if (rounded < 0) return `${label} down ${Math.abs(rounded)} pts`;

  return `${label} unchanged`;
}

export function SentimentSummaryCard({
  summary,
  isPending,
  isError,
  error,
  onRetry,
  className,
}: SentimentSummaryCardProps): JSX.Element {
  const hasAnalysed = summary !== undefined && summary.articlesAnalysed > 0;
  const posPercent = summary !== undefined ? clampPercent(summary.distribution.positivePercent) : 0;
  const neuPercent = summary !== undefined ? clampPercent(summary.distribution.neutralPercent) : 0;
  const negPercent = summary !== undefined ? clampPercent(summary.distribution.negativePercent) : 0;
  const topEvents = summary?.topEventTypes.slice(0, 5) ?? [];
  const maxEventShare = topEvents.reduce((max, item) => Math.max(max, item.sharePercent), 0);
  const leadEvent = topEvents[0];

  return (
    <section aria-labelledby="news-sentiment-heading" className={cn('min-w-0', className)}>
      <Card className="gap-3 rounded-xl bg-card py-4 sm:py-5">
        <CardHeader className="items-baseline px-4 sm:px-5">
          <CardTitle>
            <h2 id="news-sentiment-heading" className="text-[17px] leading-snug font-semibold">
              Sentiment, last 24h
            </h2>
          </CardTitle>
          <CardAction>
            {summary !== undefined ? (
              <time
                dateTime={summary.asOf}
                className="text-[13px] text-muted-foreground tabular-nums"
              >
                {formatNewsTime(summary.asOf)}
              </time>
            ) : null}
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
          {isError && summary === undefined ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load sentiment summary</AlertTitle>
              <AlertDescription className="gap-3">
                <p>{formatNewsError(error, 'Could not load 24h sentiment summary. Try again.')}</p>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {isError && summary !== undefined ? (
            <Alert>
              <AlertTitle>Summary refresh failed</AlertTitle>
              <AlertDescription className="flex-row flex-wrap items-center justify-between gap-2">
                <span>{formatNewsError(error, 'Could not refresh 24h sentiment summary.')}</span>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {isPending && summary === undefined ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : null}

          {summary !== undefined ? (
            <>
              {hasAnalysed ? (
                <div
                  role="img"
                  aria-label={`Positive ${posPercent}%, neutral ${neuPercent}%, negative ${negPercent}%`}
                  className="flex h-9 overflow-hidden rounded-sm text-[13px] font-semibold text-primary-foreground tabular-nums"
                >
                  {posPercent > 0 ? (
                    <span
                      style={{ flexGrow: posPercent, flexBasis: 0 }}
                      className="flex items-center bg-success pl-2"
                    >
                      {posPercent >= 8 ? `${posPercent}%` : null}
                    </span>
                  ) : null}
                  {neuPercent > 0 ? (
                    <span
                      style={{ flexGrow: neuPercent, flexBasis: 0 }}
                      className="flex items-center bg-muted-foreground pl-2"
                    >
                      {neuPercent >= 8 ? `${neuPercent}%` : null}
                    </span>
                  ) : null}
                  {negPercent > 0 ? (
                    <span
                      style={{ flexGrow: negPercent, flexBasis: 0 }}
                      className="flex items-center bg-destructive pl-2"
                    >
                      {negPercent >= 8 ? `${negPercent}%` : null}
                    </span>
                  ) : null}
                </div>
              ) : (
                <div
                  role="img"
                  aria-label="No analysed articles in the last 24 hours"
                  className="flex h-9 items-center rounded-sm bg-muted px-3 text-[13px] font-medium text-muted-foreground"
                >
                  No analysed articles yet
                </div>
              )}

              {hasAnalysed ? (
                <p className="text-sm leading-relaxed">
                  <span className="font-semibold text-success tabular-nums">
                    {formatPointChange('Positive', summary.deltaVsPrevious24h.positivePts)}
                  </span>{' '}
                  and{' '}
                  <span className="font-semibold text-destructive tabular-nums">
                    {formatPointChange('negative', summary.deltaVsPrevious24h.negativePts)}
                  </span>{' '}
                  vs the previous 24h.
                  {leadEvent !== undefined ? (
                    <>
                      {' '}
                      <span className="text-muted-foreground">
                        Mostly driven by {formatEventTypeLabel(leadEvent.eventType)} stories.
                      </span>
                    </>
                  ) : null}
                </p>
              ) : (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Sentiment distribution and 24h changes appear once articles are analysed.
                </p>
              )}

              <div className="flex flex-wrap gap-5 text-[13px]">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 bg-success" />
                  Positive
                </span>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 bg-muted-foreground" />
                  Neutral
                </span>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 bg-destructive" />
                  Negative
                </span>
              </div>

              <table className="mt-1 w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-[13px] text-muted-foreground">
                    <th scope="col" className="py-2 font-semibold">
                      Top event types
                    </th>
                    <th scope="col" className="py-2 text-right font-semibold tabular-nums">
                      Share
                    </th>
                    <th scope="col" className="w-[40%] py-2">
                      <span className="sr-only">Relative share</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {topEvents.length === 0 ? (
                    <tr className="border-b">
                      <td colSpan={3} className="py-2.5 text-muted-foreground">
                        No event types analysed yet.
                      </td>
                    </tr>
                  ) : (
                    topEvents.map((event) => {
                      const share = clampPercent(event.sharePercent);
                      const barWidth =
                        maxEventShare > 0
                          ? Math.min(100, Math.round((event.sharePercent / maxEventShare) * 100))
                          : 0;

                      return (
                        <tr key={event.eventType} className="border-b">
                          <td className="py-2">{formatEventTypeLabel(event.eventType)}</td>
                          <td className="py-2 text-right font-bold tabular-nums">{share}%</td>
                          <td className="py-2 pl-3">
                            <div className="h-1.5 bg-border">
                              <div
                                className="h-full bg-foreground"
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              <dl className="mt-1 grid grid-cols-[1fr_auto] text-sm">
                <dt className="border-b py-2 text-muted-foreground">Average confidence</dt>
                <dd className="border-b py-2 text-right font-bold tabular-nums">
                  {summary.averageConfidence === null
                    ? '\u2014'
                    : summary.averageConfidence.toFixed(2)}
                </dd>

                <dt className="border-b py-2 text-muted-foreground">Articles analysed (24h)</dt>
                <dd className="border-b py-2 text-right font-bold tabular-nums">
                  {summary.articlesAnalysed.toLocaleString('en-US')}
                </dd>

                <dt className="border-b py-2 text-muted-foreground">Source coverage</dt>
                <dd className="border-b py-2 text-right font-bold tabular-nums">
                  <span>{clampPercent(summary.sourceCoverage.coveragePercent)}%</span>{' '}
                  <span className="font-normal text-muted-foreground">
                    ({summary.sourceCoverage.respondingCount} of{' '}
                    {summary.sourceCoverage.activeCount} active)
                  </span>
                </dd>
              </dl>
            </>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
