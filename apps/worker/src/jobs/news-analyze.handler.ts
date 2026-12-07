import {
  newsAnalyzeJobPayloadSchema,
  newsSentimentResultSchema,
  type SentimentAnalyzer,
} from '@crypto-force/shared';
import type { WorkerNewsRepository } from '../repositories/worker-news.repository';

interface NewsAnalyzeHandlerDeps {
  repository: WorkerNewsRepository;
  sentimentAnalyzer: SentimentAnalyzer;
}

export function createNewsAnalyzeHandler(deps: NewsAnalyzeHandlerDeps) {
  return async (
    rawPayload: unknown,
    signal?: AbortSignal,
  ): Promise<{ status: 'analyzed' | 'cache_hit' | 'missing_article' }> => {
    const payload = newsAnalyzeJobPayloadSchema.parse(rawPayload);

    signal?.throwIfAborted();

    if (
      await deps.repository.findCachedSentiment(
        payload.newsId,
        payload.model,
        payload.promptVersion,
      )
    )
      return { status: 'cache_hit' };
    const article = await deps.repository.findArticleById(payload.newsId);

    if (!article) return { status: 'missing_article' };

    if (
      payload.model !== deps.sentimentAnalyzer.model ||
      payload.promptVersion !== deps.sentimentAnalyzer.promptVersion
    )
      throw new Error('The sentiment job configuration does not match the analyzer.');

    try {
      const result = newsSentimentResultSchema.parse(
        await deps.sentimentAnalyzer.analyze({
          newsId: article.id,
          title: article.title,
          summary: article.summary,
          content: article.content,
          asset: article.asset,
          signal,
        }),
      );

      if (result.model !== payload.model || result.promptVersion !== payload.promptVersion)
        throw new Error('The sentiment result configuration does not match the job.');
      signal?.throwIfAborted();
      await deps.repository.saveSentiment(article.id, result);

      return { status: 'analyzed' };
    } catch (error) {
      await deps.repository.markAnalysisPending(article.id);
      throw error;
    }
  };
}
