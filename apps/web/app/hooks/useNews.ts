import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  NewsArticle,
  NewsAsset,
  NewsCrawlConfig,
  NewsFeedQuery,
  NewsFeedResponse,
  NewsSentimentSummary24h,
  NewsSourceItem,
  NewsSourcesResponse,
  StartCrawlResponse,
  ToggleNewsSourceInput,
  UpdateNewsCrawlConfigInput,
} from '@crypto-force/shared';
import {
  getNewsArticle,
  getNewsCrawlConfig,
  getNewsFeed,
  getNewsSentimentSummary,
  getNewsSources,
  startNewsCrawl,
  stopNewsCrawl,
  toggleNewsSource,
  updateNewsCrawlConfig,
} from '~/api/news';

const newsKeys = {
  all: ['news'] as const,
  feed: (query?: Partial<NewsFeedQuery>) => [...newsKeys.all, 'feed', query ?? {}] as const,
  sentimentSummary: (asset?: NewsAsset) =>
    [...newsKeys.all, 'sentiment-summary', asset ?? 'all'] as const,
  article: (id: string) => [...newsKeys.all, 'article', id] as const,
  sources: () => [...newsKeys.all, 'sources'] as const,
  crawlConfig: () => [...newsKeys.all, 'crawl-config'] as const,
};

export function useNewsFeed(query?: Partial<NewsFeedQuery>) {
  return useInfiniteQuery({
    queryKey: newsKeys.feed(query),
    initialPageParam: query?.cursor,
    queryFn: ({ signal, pageParam }) =>
      getNewsFeed({ ...query, ...(pageParam !== undefined ? { cursor: pageParam } : {}) }, signal),
    getNextPageParam: (lastPage: NewsFeedResponse) => lastPage.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    select: (data): NewsFeedResponse | undefined => {
      const firstPage = data.pages[0];

      if (firstPage === undefined) return undefined;

      const articles = new Map(
        data.pages.flatMap((page) => page.items).map((article) => [article.id, article]),
      );

      return {
        ...firstPage,
        items: [...articles.values()],
        nextCursor: data.pages.at(-1)?.nextCursor ?? null,
      };
    },
  });
}

export function useNewsSentimentSummary(asset?: NewsAsset) {
  return useQuery<NewsSentimentSummary24h>({
    queryKey: newsKeys.sentimentSummary(asset),
    queryFn: ({ signal }) => getNewsSentimentSummary(asset, signal),
    placeholderData: keepPreviousData,
  });
}

export function useNewsArticle(id: string | null) {
  return useQuery<NewsArticle>({
    queryKey: newsKeys.article(id ?? ''),
    queryFn: ({ signal }) => {
      if (id === null) {
        return Promise.reject(new Error('No article selected.'));
      }

      return getNewsArticle(id, signal);
    },
    enabled: id !== null,
  });
}

export function useNewsSources() {
  return useQuery<NewsSourcesResponse>({
    queryKey: newsKeys.sources(),
    queryFn: ({ signal }) => getNewsSources(signal),
  });
}

export function useNewsCrawlConfig() {
  return useQuery<NewsCrawlConfig>({
    queryKey: newsKeys.crawlConfig(),
    queryFn: ({ signal }) => getNewsCrawlConfig(signal),
  });
}

export function useUpdateNewsCrawlConfig() {
  const queryClient = useQueryClient();

  return useMutation<NewsCrawlConfig, Error, UpdateNewsCrawlConfigInput>({
    mutationFn: (input) => updateNewsCrawlConfig(input),
    onSuccess: async (config) => {
      queryClient.setQueryData(newsKeys.crawlConfig(), config);
      await queryClient.invalidateQueries({ queryKey: newsKeys.all });
    },
  });
}

export function useStartNewsCrawl() {
  const queryClient = useQueryClient();

  return useMutation<StartCrawlResponse>({
    mutationFn: () => startNewsCrawl(),
    onSuccess: async (response) => {
      queryClient.setQueryData(newsKeys.crawlConfig(), response.config);
      await queryClient.invalidateQueries({ queryKey: newsKeys.all });
    },
  });
}

export function useStopNewsCrawl() {
  const queryClient = useQueryClient();

  return useMutation<NewsCrawlConfig>({
    mutationFn: () => stopNewsCrawl(),
    onSuccess: async (config) => {
      queryClient.setQueryData(newsKeys.crawlConfig(), config);
      await queryClient.invalidateQueries({ queryKey: newsKeys.all });
    },
  });
}

export function useToggleNewsSource() {
  const queryClient = useQueryClient();

  return useMutation<NewsSourceItem, Error, { id: string; input: ToggleNewsSourceInput }>({
    mutationFn: ({ id, input }) => toggleNewsSource(id, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: newsKeys.all });
    },
  });
}
