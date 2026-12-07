import type { NewsAsset, NewsQueue } from '@crypto-force/shared';
import type { Logger } from 'pino';
import { AppError } from '../errors/app-error';
import type { NewsRepository } from '../repositories/news.repository';

export function createNewsService(deps: {
  repository: NewsRepository;
  newsQueue: NewsQueue;
  logger: Logger;
  now: () => Date;
}) {
  const { repository, newsQueue, logger, now } = deps;

  function queueUnavailable(): AppError {
    logger.warn({ event: 'news.queue_unavailable' }, 'The News queue is unavailable.');

    return new AppError(
      503,
      'NEWS_QUEUE_UNAVAILABLE',
      'News crawl service is temporarily unavailable.',
    );
  }

  return {
    getFeed(query: Parameters<NewsRepository['listFeed']>[0]) {
      return repository.listFeed(query, now());
    },
    async getArticleDetail(id: string) {
      const article = await repository.getArticleById(id);

      if (!article)
        throw new AppError(404, 'NEWS_ARTICLE_NOT_FOUND', 'The news article was not found.');

      return article;
    },
    getSentimentSummary24h(asset?: NewsAsset) {
      return repository.getSentimentSummary24h(now(), asset);
    },
    listSources() {
      return repository.listSources();
    },
    async toggleSource(id: string, input: Parameters<NewsRepository['toggleSource']>[1]) {
      const source = await repository.toggleSource(id, input);

      if (!source)
        throw new AppError(404, 'NEWS_SOURCE_NOT_FOUND', 'The news source was not found.');

      return source;
    },
    getCrawlConfig(userId: string) {
      return repository.getOrCreateCrawlConfig(userId);
    },
    updateCrawlConfig(userId: string, input: Parameters<NewsRepository['updateCrawlConfig']>[1]) {
      return repository.updateCrawlConfig(userId, input);
    },
    async startCrawl(userId: string) {
      const config = await repository.getOrCreateCrawlConfig(userId);
      const { sources } = await repository.listSources();
      const requestedAt = now();
      const enqueuedJobIds: string[] = [];

      const enabledSources = sources.filter((item) => item.enabled);
      const assetMatched = enabledSources.filter((item) =>
        item.assets.some((asset) => config.assets.includes(asset)),
      );
      const candidates = assetMatched.length > 0 ? assetMatched : enabledSources;
      const typeMatched = candidates.filter((item) => item.sourceType === config.sourceType);
      const selectedSources = typeMatched.length > 0 ? typeMatched : candidates;

      try {
        for (const source of selectedSources) {
          const { jobId } = await newsQueue.enqueueCollect({
            sourceKey: source.sourceKey,
            triggeredBy: 'manual',
            requestedAt: requestedAt.toISOString(),
            userId,
          });

          enqueuedJobIds.push(jobId);
          await newsQueue.scheduleRecurringCollect({
            sourceKey: source.sourceKey,
            intervalMinutes: config.refreshIntervalMinutes,
          });
        }
      } catch {
        throw queueUnavailable();
      }

      return { config: await repository.setCrawlState(userId, true, requestedAt), enqueuedJobIds };
    },
    async stopCrawl(userId: string) {
      const { sources } = await repository.listSources();

      try {
        for (const source of sources) await newsQueue.removeRecurringCollect(source.sourceKey);
      } catch {
        throw queueUnavailable();
      }

      return repository.setCrawlState(userId, false);
    },
  };
}

export type NewsService = ReturnType<typeof createNewsService>;
