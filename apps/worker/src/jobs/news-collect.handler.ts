import {
  newsCollectJobPayloadSchema,
  type NewsProvider,
  type NewsQueue,
} from '@crypto-force/shared';
import type { WorkerNewsRepository } from '../repositories/worker-news.repository';

interface NewsCollectHandlerDeps {
  repository: WorkerNewsRepository;
  providers: ReadonlyMap<string, NewsProvider>;
  newsQueue: NewsQueue;
  model: string;
  promptVersion: string;
}

export function createNewsCollectHandler(deps: NewsCollectHandlerDeps) {
  return async (
    rawPayload: unknown,
    signal?: AbortSignal,
  ): Promise<{ insertedCount: number; duplicateCount: number; skippedDisabled: boolean }> => {
    const payload = newsCollectJobPayloadSchema.parse(rawPayload);

    signal?.throwIfAborted();
    const source = await deps.repository.findSourceByKey(payload.sourceKey);

    if (!source) throw new Error('The News source does not exist.');

    if (!source.enabled) return { insertedCount: 0, duplicateCount: 0, skippedDisabled: true };
    const provider = deps.providers.get(payload.sourceKey);

    if (!provider) throw new Error('The News provider is not registered.');

    async function enqueue(newsId: string) {
      signal?.throwIfAborted();
      await deps.newsQueue.enqueueAnalyze({
        newsId,
        model: deps.model,
        promptVersion: deps.promptVersion,
        requestedAt: new Date().toISOString(),
      });
      await deps.repository.markAnalysisEnqueued(newsId);
    }

    for (const newsId of await deps.repository.findPendingAnalysis(source.id))
      await enqueue(newsId);
    let articles;

    try {
      articles = await provider.fetchLatest({ signal });
    } catch (error) {
      await deps.repository.recordSourceFailure(payload.sourceKey, 'NEWS_SOURCE_UNAVAILABLE');
      throw error;
    }
    let insertedCount = 0;
    let duplicateCount = 0;

    for (const article of articles) {
      signal?.throwIfAborted();

      if (article.sourceKey !== payload.sourceKey)
        throw new Error('The article source does not match the job.');
      const newsId = await deps.repository.insertArticleIfNew(source.id, article);

      if (!newsId) {
        duplicateCount++;
        continue;
      }
      insertedCount++;
      await enqueue(newsId);
    }
    await deps.repository.recordSourceSuccess(payload.sourceKey);

    return { insertedCount, duplicateCount, skippedDisabled: false };
  };
}
