import type { JSX } from 'react';
import type { NewsArticle, NewsFeedResponse, NewsSentimentLabel } from '@crypto-force/shared';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/utils/cn';
import {
  formatEventTypeLabel,
  formatNewsError,
  formatNewsTime,
  formatSentimentLabel,
} from '../news-display';

export type NewsSentimentFilter = 'all' | NewsSentimentLabel;

interface NewsFeedCardProps {
  feed: NewsFeedResponse | undefined;
  activeSentiment: NewsSentimentFilter;
  enabledSourcesCount: number | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isUpdating: boolean;
  isShowingPreviousResults: boolean;
  hasNextPage: boolean;
  isLoadingMore: boolean;
  isLoadMoreError: boolean;
  onLoadMore: () => void;
  onSelectSentiment: (sentiment: NewsSentimentFilter) => void;
  onSelectArticle: (article: NewsArticle, trigger: HTMLElement) => void;
  onManageSources: (trigger: HTMLElement) => void;
  onRetry: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4];

function sentimentTextClass(label: NewsSentimentLabel | null): string {
  if (label === 'positive') return 'text-success';

  if (label === 'negative') return 'text-destructive';

  return 'text-muted-foreground';
}

function sentimentDotClass(label: NewsSentimentLabel | null): string {
  if (label === 'positive') return 'bg-success';

  if (label === 'negative') return 'bg-destructive';

  if (label === 'neutral') return 'bg-muted-foreground';

  return 'bg-muted-foreground/50';
}

function emptyFeedMessage(
  enabledSourcesCount: number | undefined,
  activeSentiment: NewsSentimentFilter,
): string {
  if (enabledSourcesCount === 0) {
    return 'All news sources are off. Turn a source back on in Configure sources to see articles.';
  }

  if (activeSentiment === 'all') {
    return 'No articles from the sources you have on in the last 24 hours. Start a crawl or check your sources.';
  }

  return `No ${activeSentiment} articles from the sources you have on. Try another sentiment filter.`;
}

export function NewsFeedCard({
  feed,
  activeSentiment,
  enabledSourcesCount,
  isPending,
  isError,
  error,
  isUpdating,
  isShowingPreviousResults,
  hasNextPage,
  isLoadingMore,
  isLoadMoreError,
  onLoadMore,
  onSelectSentiment,
  onSelectArticle,
  onManageSources,
  onRetry,
}: NewsFeedCardProps): JSX.Element {
  const counts = feed?.counts ?? { all: 0, positive: 0, neutral: 0, negative: 0 };
  const filterOptions: Array<{ key: NewsSentimentFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'positive', label: 'Positive', count: counts.positive },
    { key: 'neutral', label: 'Neutral', count: counts.neutral },
    { key: 'negative', label: 'Negative', count: counts.negative },
  ];

  const items = feed?.items ?? [];
  const hiddenCount = feed?.hiddenByDisabledSources ?? 0;

  return (
    <section aria-labelledby="news-feed-heading" className="min-w-0">
      <Card className="gap-3 rounded-xl bg-card py-4 sm:py-5">
        <CardHeader className="items-baseline px-4 sm:px-5">
          <CardTitle>
            <h2 id="news-feed-heading" className="text-[17px] leading-snug font-semibold">
              Incoming news
            </h2>
          </CardTitle>
          <CardAction>
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <span>Last 24h</span>
              {feed !== undefined ? (
                <time dateTime={feed.asOf} className="tabular-nums">
                  {formatNewsTime(feed.asOf)}
                </time>
              ) : null}
            </div>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
          <div role="group" aria-label="Filter by sentiment" className="flex flex-wrap gap-2">
            {filterOptions.map((option) => {
              const isSelected = activeSentiment === option.key;

              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectSentiment(option.key);
                  }}
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors',
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
                      : 'border-input bg-transparent text-foreground hover:bg-accent',
                  )}
                >
                  <span>{option.label}</span>{' '}
                  <span className="font-normal tabular-nums">{option.count}</span>
                </button>
              );
            })}
          </div>

          <p
            role="status"
            aria-atomic="true"
            className="min-h-10 text-[13px] text-muted-foreground sm:min-h-5"
          >
            {feed !== undefined && isUpdating
              ? isShowingPreviousResults
                ? 'Updating results. Showing previous results.'
                : 'Updating news.'
              : null}
          </p>

          {isError && feed === undefined ? (
            <Alert variant="destructive" className="mt-1">
              <AlertTitle>Could not load incoming news</AlertTitle>
              <AlertDescription className="gap-3">
                <p>{formatNewsError(error, 'Could not load news articles. Try again.')}</p>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {isError && feed !== undefined ? (
            <Alert className="mt-1">
              <AlertTitle>Feed refresh failed</AlertTitle>
              <AlertDescription className="flex-row flex-wrap items-center justify-between gap-2">
                <span>
                  {formatNewsError(error, 'Could not refresh news articles. Showing loaded items.')}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {isPending && feed === undefined ? (
            <div className="flex min-h-[360px] flex-col gap-3 pt-2" aria-busy="true">
              {SKELETON_ROWS.map((row) => (
                <div key={row} className="flex flex-col gap-2 border-b pb-3">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-4 w-12" />
                    <Skeleton className="h-5 w-12" />
                    <Skeleton className="h-5 flex-1" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                  <Skeleton className="h-4 w-4/5" />
                </div>
              ))}
            </div>
          ) : null}

          {feed !== undefined ? (
            <>
              <div aria-busy={isUpdating || isLoadingMore} className="overflow-x-auto">
                <table className="w-full border-collapse min-[721px]:min-w-[620px]">
                  <thead className="max-[720px]:hidden">
                    <tr className="border-b text-left text-[13px] text-muted-foreground">
                      <th
                        scope="col"
                        className="w-16 py-2 pr-3 text-left font-semibold tabular-nums"
                      >
                        Time
                      </th>
                      <th scope="col" className="w-16 py-2 pr-3 font-semibold">
                        Asset
                      </th>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Headline
                      </th>
                      <th scope="col" className="w-32 py-2 pr-3 font-semibold">
                        Sentiment
                      </th>
                      <th scope="col" className="w-28 py-2 font-semibold">
                        Source
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((article) => {
                      const sentimentLabel = article.sentiment?.sentiment ?? null;
                      const summaryText = article.sentiment?.summary ?? article.summary;
                      const eventText =
                        article.sentiment !== null
                          ? formatEventTypeLabel(article.sentiment.eventType)
                          : 'Awaiting analysis';

                      return (
                        <tr
                          key={article.id}
                          className="border-b align-top max-[720px]:grid max-[720px]:grid-cols-2 max-[720px]:gap-2 max-[720px]:py-3.5"
                        >
                          <td className="py-3 pr-3 text-left text-sm text-muted-foreground tabular-nums max-[720px]:col-start-1 max-[720px]:row-start-1 max-[720px]:p-0 max-[720px]:text-xs">
                            <time dateTime={article.publishedAt}>
                              {formatNewsTime(article.publishedAt)}
                            </time>
                          </td>
                          <td className="py-3 pr-3 max-[720px]:col-start-2 max-[720px]:row-start-1 max-[720px]:p-0 max-[720px]:text-right">
                            <div className="flex flex-wrap gap-1 max-[720px]:justify-end">
                              {(article.relatedCoins ?? [article.asset]).map((coin) => (
                                <Badge
                                  key={coin}
                                  variant="outline"
                                  className="rounded-sm px-2 py-0.5 text-xs font-semibold"
                                >
                                  {coin}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="py-3 pr-4 max-[720px]:col-span-full max-[720px]:row-start-2 max-[720px]:p-0">
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              onClick={(event) => {
                                onSelectArticle(article, event.currentTarget);
                              }}
                              className="block min-h-6 text-left text-base leading-snug font-bold text-foreground hover:underline"
                            >
                              {article.title}
                            </button>
                            <p className="mt-1 max-w-[75ch] text-sm leading-relaxed text-muted-foreground">
                              {summaryText}
                            </p>
                          </td>
                          <td className="py-3 pr-3 max-[720px]:col-start-1 max-[720px]:row-start-3 max-[720px]:p-0">
                            <span
                              className={cn(
                                'inline-flex items-center gap-2 text-[13px] font-semibold',
                                sentimentTextClass(sentimentLabel),
                              )}
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'size-2 shrink-0 rounded-full',
                                  sentimentDotClass(sentimentLabel),
                                )}
                              />
                              {formatSentimentLabel(sentimentLabel)}
                            </span>
                            <div className="mt-1 text-xs text-muted-foreground">{eventText}</div>
                          </td>
                          <td className="py-3 text-sm max-[720px]:col-start-2 max-[720px]:row-start-3 max-[720px]:p-0 max-[720px]:text-right">
                            {article.sourceName}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {items.length === 0 ? (
                <p
                  role="status"
                  className="rounded-lg border border-dashed border-input bg-muted p-4 text-sm leading-relaxed text-muted-foreground"
                >
                  {emptyFeedMessage(enabledSourcesCount, activeSentiment)}
                </p>
              ) : null}

              {isLoadMoreError ? (
                <p role="alert" className="text-sm text-destructive">
                  {formatNewsError(error, 'Could not load more articles. Try again.')}
                </p>
              ) : null}
              {hasNextPage ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 self-start"
                  disabled={isUpdating || isLoadingMore || isShowingPreviousResults}
                  onClick={onLoadMore}
                >
                  {isLoadingMore
                    ? 'Loading more…'
                    : isLoadMoreError
                      ? 'Retry loading more'
                      : 'Load more'}
                </Button>
              ) : null}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                <span>
                  Showing <span className="tabular-nums">{items.length}</span> of{' '}
                  <span className="tabular-nums">{feed.totalLast24h}</span> articles from the last
                  24 hours.
                </span>
                {hiddenCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      <span className="tabular-nums">{hiddenCount}</span>{' '}
                      {hiddenCount === 1 ? 'article' : 'articles'} hidden from sources you turned
                      off
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        onManageSources(event.currentTarget);
                      }}
                      className="min-h-9 font-semibold text-info underline underline-offset-4 hover:text-info/90"
                    >
                      Manage sources
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
