import {
  newsArticleSchema,
  newsCrawlConfigSchema,
  newsFeedResponseSchema,
  newsSentimentSummary24hSchema,
  newsSourceItemSchema,
  newsSourcesResponseSchema,
  startCrawlResponseSchema,
  toggleNewsSourceInputSchema,
  updateNewsCrawlConfigInputSchema,
  type NewsArticle,
  type NewsAsset,
  type NewsCrawlConfig,
  type NewsFeedQuery,
  type NewsFeedResponse,
  type NewsSentimentSummary24h,
  type NewsSourceItem,
  type NewsSourcesResponse,
  type StartCrawlResponse,
  type ToggleNewsSourceInput,
  type UpdateNewsCrawlConfigInput,
} from '@crypto-force/shared';
import { z } from 'zod';

const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({ code: z.string().min(1), message: z.string().min(1) }),
});

/**
 * Failed News request. `code` is the API error code, `INVALID_RESPONSE` when the response
 * does not match the shared contract, or `INTERNAL_ERROR` when the error body is unreadable.
 */
class NewsApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'NewsApiError';
  }
}

interface RequestResult {
  body: unknown;
  status: number;
}

function jsonRequest(method: 'GET' | 'POST' | 'PUT' | 'PATCH', payload?: unknown): RequestInit {
  if (payload === undefined) return { method };

  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

async function request(
  path: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<RequestResult> {
  const response = await fetch(path, signal === undefined ? init : { ...init, signal });
  const body: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const envelope = errorEnvelopeSchema.safeParse(body);

    throw new NewsApiError(
      envelope.success ? envelope.data.error.code : 'INTERNAL_ERROR',
      envelope.success ? envelope.data.error.message : 'The request failed.',
      response.status,
    );
  }

  return { body, status: response.status };
}

function parseResponse<T>(schema: z.ZodType<T>, result: RequestResult): T {
  const parsed = schema.safeParse(result.body);

  if (!parsed.success) {
    throw new NewsApiError('INVALID_RESPONSE', 'The server response is invalid.', result.status);
  }

  return parsed.data;
}

export async function getNewsFeed(
  query?: Partial<NewsFeedQuery>,
  signal?: AbortSignal,
): Promise<NewsFeedResponse> {
  const params = new URLSearchParams();

  if (query?.asset !== undefined) params.set('asset', query.asset);

  if (query?.sentiment !== undefined) params.set('sentiment', query.sentiment);

  if (query?.limit !== undefined) params.set('limit', String(query.limit));

  if (query?.cursor !== undefined) params.set('cursor', query.cursor);
  const search = params.toString();
  const path = search ? `/api/news/feed?${search}` : '/api/news/feed';

  return parseResponse(newsFeedResponseSchema, await request(path, jsonRequest('GET'), signal));
}

export async function getNewsSentimentSummary(
  asset?: NewsAsset,
  signal?: AbortSignal,
): Promise<NewsSentimentSummary24h> {
  const path =
    asset === undefined
      ? '/api/news/sentiment-summary'
      : `/api/news/sentiment-summary?asset=${encodeURIComponent(asset)}`;

  return parseResponse(
    newsSentimentSummary24hSchema,
    await request(path, jsonRequest('GET'), signal),
  );
}

export async function getNewsArticle(id: string, signal?: AbortSignal): Promise<NewsArticle> {
  const path = `/api/news/articles/${encodeURIComponent(id)}`;

  return parseResponse(newsArticleSchema, await request(path, jsonRequest('GET'), signal));
}

export async function getNewsSources(signal?: AbortSignal): Promise<NewsSourcesResponse> {
  return parseResponse(
    newsSourcesResponseSchema,
    await request('/api/news/sources', jsonRequest('GET'), signal),
  );
}

export async function toggleNewsSource(
  id: string,
  input: ToggleNewsSourceInput,
): Promise<NewsSourceItem> {
  const validated = toggleNewsSourceInputSchema.parse(input);
  const path = `/api/news/sources/${encodeURIComponent(id)}`;

  return parseResponse(newsSourceItemSchema, await request(path, jsonRequest('PATCH', validated)));
}

export async function getNewsCrawlConfig(signal?: AbortSignal): Promise<NewsCrawlConfig> {
  return parseResponse(
    newsCrawlConfigSchema,
    await request('/api/news/crawl-config', jsonRequest('GET'), signal),
  );
}

export async function updateNewsCrawlConfig(
  input: UpdateNewsCrawlConfigInput,
): Promise<NewsCrawlConfig> {
  const validated = updateNewsCrawlConfigInputSchema.parse(input);

  return parseResponse(
    newsCrawlConfigSchema,
    await request('/api/news/crawl-config', jsonRequest('PUT', validated)),
  );
}

export async function startNewsCrawl(): Promise<StartCrawlResponse> {
  return parseResponse(
    startCrawlResponseSchema,
    await request('/api/news/crawl/start', jsonRequest('POST')),
  );
}

export async function stopNewsCrawl(): Promise<NewsCrawlConfig> {
  return parseResponse(
    newsCrawlConfigSchema,
    await request('/api/news/crawl/stop', jsonRequest('POST')),
  );
}
