import type {
  NewsAnalyzeJobPayload,
  NewsAsset,
  NewsCollectJobPayload,
  NewsRefreshIntervalMinutes,
  NewsSentimentResult,
  NewsSourceType,
  RawNewsItem,
} from '../schemas/news.schema';

/** Minimal structural abort signal compatible with Node and DOM AbortSignal. */
interface NewsAbortSignal {
  readonly aborted: boolean;
  readonly reason?: unknown;
  throwIfAborted(): void;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export const NEWS_COLLECT_QUEUE_NAME = 'news.collect';
export const NEWS_ANALYZE_QUEUE_NAME = 'news.analyze';

export interface NewsProvider {
  readonly sourceKey: string;
  readonly sourceType: NewsSourceType;
  fetchLatest(input: { signal?: NewsAbortSignal | undefined }): Promise<RawNewsItem[]>;
}

export interface SentimentAnalyzer {
  readonly model: string;
  readonly promptVersion: string;
  analyze(input: {
    newsId: string;
    title: string;
    summary: string;
    content: string;
    asset: NewsAsset;
    signal?: NewsAbortSignal | undefined;
  }): Promise<NewsSentimentResult>;
}

export interface NewsQueue {
  start(): Promise<void>;
  enqueueCollect(payload: NewsCollectJobPayload): Promise<{ jobId: string }>;
  enqueueAnalyze(payload: NewsAnalyzeJobPayload): Promise<{ jobId: string }>;
  scheduleRecurringCollect(input: {
    sourceKey: string;
    intervalMinutes: NewsRefreshIntervalMinutes;
  }): Promise<void>;
  removeRecurringCollect(sourceKey: string): Promise<void>;
  stop(): Promise<void>;
}
