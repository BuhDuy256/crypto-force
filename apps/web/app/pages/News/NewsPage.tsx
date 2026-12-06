import { useRef, useState, type JSX } from 'react';
import type { NewsArticle, NewsAsset, UpdateNewsCrawlConfigInput } from '@crypto-force/shared';
import { toast } from 'sonner';
import {
  useNewsCrawlConfig,
  useNewsFeed,
  useNewsSentimentSummary,
  useNewsSources,
  useStartNewsCrawl,
  useStopNewsCrawl,
  useToggleNewsSource,
  useUpdateNewsCrawlConfig,
} from '~/hooks/useNews';
import { useReturnFocus } from '~/hooks/useReturnFocus';
import { ArticleDetailDrawer } from './components/ArticleDetailDrawer';
import { CrawlSettingsBar } from './components/CrawlSettingsBar';
import { NewsFeedCard, type NewsSentimentFilter } from './components/NewsFeedCard';
import { NewsSourcesDrawer } from './components/NewsSourcesDrawer';
import { SentimentSummaryCard } from './components/SentimentSummaryCard';
import { SourcesExtractionPanel } from './components/SourcesExtractionPanel';
import { UseInStrategiesCard } from './components/UseInStrategiesCard';
import { formatNewsError } from './news-display';

export function NewsPage(): JSX.Element {
  const [sentimentFilter, setSentimentFilter] = useState<NewsSentimentFilter>('all');
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [sourcesDrawerOpen, setSourcesDrawerOpen] = useState(false);
  const [crawlActionError, setCrawlActionError] = useState<string | null>(null);
  const [sourceToggleError, setSourceToggleError] = useState<string | null>(null);
  const [pendingSourceIds, setPendingSourceIds] = useState<readonly string[]>([]);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const crawlActionInFlightRef = useRef(false);

  const crawlConfigQuery = useNewsCrawlConfig();
  const sourcesQuery = useNewsSources();
  const updateCrawlConfigMutation = useUpdateNewsCrawlConfig();
  const startCrawlMutation = useStartNewsCrawl();
  const stopCrawlMutation = useStopNewsCrawl();
  const toggleSourceMutation = useToggleNewsSource();

  const crawlConfig = crawlConfigQuery.data;
  const selectedAsset: NewsAsset | undefined =
    crawlConfig !== undefined && crawlConfig.assets.length === 1
      ? crawlConfig.assets[0]
      : undefined;

  const feedQuery = useNewsFeed({
    ...(selectedAsset !== undefined ? { asset: selectedAsset } : {}),
    ...(sentimentFilter !== 'all' ? { sentiment: sentimentFilter } : {}),
  });
  const summaryQuery = useNewsSentimentSummary(selectedAsset);

  const activeArticle =
    selectedArticleId === null
      ? null
      : (feedQuery.data?.items.find((item) => item.id === selectedArticleId) ?? null);

  useReturnFocus(activeArticle !== null || sourcesDrawerOpen, returnFocusRef);

  function handleSelectArticle(article: NewsArticle, trigger: HTMLElement): void {
    returnFocusRef.current = trigger;
    setSourcesDrawerOpen(false);
    setSelectedArticleId(article.id);
  }

  function handleCloseArticle(): void {
    setSelectedArticleId(null);
  }

  function handleOpenSources(trigger: HTMLElement): void {
    returnFocusRef.current = trigger;
    setSelectedArticleId(null);
    setSourceToggleError(null);
    setSourcesDrawerOpen(true);
  }

  function handleCloseSources(): void {
    setSourcesDrawerOpen(false);
  }

  function handleUpdateCrawlConfig(input: UpdateNewsCrawlConfigInput): void {
    setCrawlActionError(null);
    updateCrawlConfigMutation.mutate(input, {
      onError: (error) => {
        const message = formatNewsError(error, 'Could not update crawl settings. Try again.');

        setCrawlActionError(message);
        toast.error(message);
      },
    });
  }

  function handleToggleCrawl(): void {
    if (
      crawlActionInFlightRef.current ||
      startCrawlMutation.isPending ||
      stopCrawlMutation.isPending
    ) {
      return;
    }

    setCrawlActionError(null);
    crawlActionInFlightRef.current = true;

    if (crawlConfig?.isCrawling === true) {
      stopCrawlMutation.mutate(undefined, {
        onSuccess: () => {
          toast('Crawl stopped. Already collected news stays in the list.');
        },
        onError: (error) => {
          const message = formatNewsError(error, 'Could not stop news crawl. Try again.');

          setCrawlActionError(message);
          toast.error(message);
        },
        onSettled: () => {
          crawlActionInFlightRef.current = false;
        },
      });

      return;
    }

    startCrawlMutation.mutate(undefined, {
      onSuccess: () => {
        toast.success('Crawl started. Incoming news updates as sources finish.');
      },
      onError: (error) => {
        const message = formatNewsError(error, 'Could not start news crawl. Try again.');

        setCrawlActionError(message);
        toast.error(message);
      },
      onSettled: () => {
        crawlActionInFlightRef.current = false;
      },
    });
  }

  function handleToggleSource(id: string, enabled: boolean): void {
    setSourceToggleError(null);
    setPendingSourceIds((current) => (current.includes(id) ? current : [...current, id]));
    void toggleSourceMutation
      .mutateAsync({ id, input: { enabled } })
      .catch((error: unknown) => {
        const message = formatNewsError(error, 'Could not update news source. Try again.');

        setSourceToggleError(message);
        toast.error(message);
      })
      .finally(() => {
        setPendingSourceIds((current) => current.filter((item) => item !== id));
      });
  }

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-6 pb-10 sm:px-7">
      <div className="flex flex-col gap-1">
        <h1 className="text-[32px] leading-tight font-semibold tracking-tight">News</h1>
        <p className="text-[15px] text-muted-foreground">
          Review news by asset, examine extracted fields and sentiment, and use that context only
          when a strategy rule specifies it.
        </p>
      </div>

      <CrawlSettingsBar
        config={crawlConfig}
        isPending={crawlConfigQuery.isPending}
        isError={crawlConfigQuery.isError}
        error={crawlConfigQuery.error}
        isStartingCrawl={startCrawlMutation.isPending}
        isStoppingCrawl={stopCrawlMutation.isPending}
        actionError={crawlActionError}
        onUpdateConfig={handleUpdateCrawlConfig}
        onToggleCrawl={handleToggleCrawl}
        onOpenSources={handleOpenSources}
        onRetryLoad={() => {
          void crawlConfigQuery.refetch();
        }}
      />

      <div className="flex flex-col gap-[18px] min-[1250px]:grid min-[1250px]:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.95fr)] min-[1250px]:items-start min-[1250px]:gap-6">
        <NewsFeedCard
          feed={feedQuery.data}
          activeSentiment={sentimentFilter}
          enabledSourcesCount={sourcesQuery.data?.enabledCount}
          isPending={feedQuery.isPending}
          isError={feedQuery.isError && !feedQuery.isFetchNextPageError}
          error={feedQuery.error}
          isUpdating={feedQuery.isFetching && !feedQuery.isFetchingNextPage}
          isShowingPreviousResults={feedQuery.isPlaceholderData}
          hasNextPage={feedQuery.hasNextPage}
          isLoadingMore={feedQuery.isFetchingNextPage}
          isLoadMoreError={feedQuery.isFetchNextPageError}
          onLoadMore={() => {
            if (!feedQuery.isFetching) void feedQuery.fetchNextPage({ cancelRefetch: false });
          }}
          onSelectSentiment={setSentimentFilter}
          onSelectArticle={handleSelectArticle}
          onManageSources={handleOpenSources}
          onRetry={() => {
            void feedQuery.refetch();
          }}
        />

        <aside className="contents min-[721px]:grid min-[721px]:grid-cols-2 min-[721px]:items-start min-[721px]:gap-4 min-[1250px]:sticky min-[1250px]:top-4 min-[1250px]:flex min-[1250px]:flex-col min-[1250px]:gap-6 min-[1250px]:self-start">
          <SentimentSummaryCard
            summary={summaryQuery.data}
            isPending={summaryQuery.isPending}
            isError={summaryQuery.isError}
            error={summaryQuery.error}
            onRetry={() => {
              void summaryQuery.refetch();
            }}
            className="w-full"
          />

          <UseInStrategiesCard
            key={selectedAsset ?? 'all'}
            asset={selectedAsset}
            className="w-full"
          />
        </aside>
      </div>

      <SourcesExtractionPanel sourcesResponse={sourcesQuery.data} />

      <NewsSourcesDrawer
        open={sourcesDrawerOpen}
        sourcesResponse={sourcesQuery.data}
        isPending={sourcesQuery.isPending}
        isError={sourcesQuery.isError}
        error={sourcesQuery.error}
        pendingSourceIds={pendingSourceIds}
        toggleError={sourceToggleError}
        onToggleSource={handleToggleSource}
        onRetry={() => {
          void sourcesQuery.refetch();
        }}
        onClose={handleCloseSources}
      />

      {activeArticle !== null ? (
        <ArticleDetailDrawer article={activeArticle} onClose={handleCloseArticle} />
      ) : null}
    </div>
  );
}
