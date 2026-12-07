import { z } from 'zod';
import {
  searchActiveResponseSchema,
  searchDetailResponseSchema,
  searchPreflightResponseSchema,
  searchStartResponseSchema,
  searchSessionSchema,
  searchErrorResponseSchema,
  searchSessionHistoryPageSchema,
  searchNotificationPageSchema,
  searchNotificationSchema,
  searchAuditResponseSchema,
  searchAttemptPageSchema,
  searchRetestResponseSchema,
  strategyLibraryItemSchema,
  type SearchErrorResponse,
  type SearchStartRequest,
  type SearchRetryRequest,
  type SearchControlRequest,
  type SearchPageQuery,
  type SearchLeaderboardSort,
} from '@crypto-force/shared';

export class SearchRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: SearchErrorResponse,
  ) {
    super(body.error.message);
    this.name = 'SearchRequestError';
  }
}

async function searchRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
  input?: unknown,
  operationKey?: string,
): Promise<T> {
  const response = await fetch(`/api/search${path}`, {
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
    ...(input !== undefined
      ? {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(operationKey ? { 'idempotency-key': operationKey } : {}),
          },
          body: JSON.stringify(input),
        }
      : {}),
  });
  const body: unknown = await response.json();

  if (!response.ok)
    throw new SearchRequestError(response.status, searchErrorResponseSchema.parse(body));

  return schema.parse(body);
}

function queryString(query: object): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query))
    if (value !== null && value !== undefined) params.set(key, String(value));

  return `?${params.toString()}`;
}

export function preflightSearch(input: unknown, signal?: AbortSignal) {
  return searchRequest('/preflight', searchPreflightResponseSchema, signal, input);
}
export function startSearch(input: SearchStartRequest, operationKey: string, signal?: AbortSignal) {
  return searchRequest('/sessions', searchStartResponseSchema, signal, input, operationKey);
}
export function retrySearch(
  sessionId: string,
  input: SearchRetryRequest,
  operationKey: string,
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/retry`,
    searchStartResponseSchema,
    signal,
    input,
    operationKey,
  );
}
export function controlSearch(
  sessionId: string,
  action: 'pause' | 'resume' | 'stop',
  input: SearchControlRequest,
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/${action}`,
    z.strictObject({ session: searchSessionSchema }),
    signal,
    input,
  );
}
export function getActiveSearch(signal?: AbortSignal) {
  return searchRequest('/sessions/active', searchActiveResponseSchema, signal);
}
export function getSearchDetail(
  sessionId: string,
  query: { sort: SearchLeaderboardSort; limit: number; candidateId: string | null },
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}${queryString(query)}`,
    searchDetailResponseSchema,
    signal,
  );
}
export function getSearchHistory(query: SearchPageQuery, signal?: AbortSignal) {
  return searchRequest(`/sessions${queryString(query)}`, searchSessionHistoryPageSchema, signal);
}
export function getSearchNotifications(
  query: SearchPageQuery & { unreadOnly: boolean },
  signal?: AbortSignal,
) {
  return searchRequest(`/notifications${queryString(query)}`, searchNotificationPageSchema, signal);
}
export function getSearchAudit(
  sessionId: string,
  query: SearchPageQuery & { atEventRevision: string },
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/audit${queryString(query)}`,
    searchAuditResponseSchema,
    signal,
  );
}
export function getSearchAttempts(
  sessionId: string,
  candidateId: string,
  query: SearchPageQuery & { atEventRevision: string },
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/candidates/${encodeURIComponent(candidateId)}/attempts${queryString(query)}`,
    searchAttemptPageSchema,
    signal,
  );
}
export function markSearchNotificationRead(eventId: string, signal?: AbortSignal) {
  return searchRequest(
    `/notifications/${encodeURIComponent(eventId)}/read`,
    z.strictObject({ notification: searchNotificationSchema }),
    signal,
    {},
  );
}
export function retestSearchCandidate(
  sessionId: string,
  candidateId: string,
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/candidates/${encodeURIComponent(candidateId)}/retest`,
    searchRetestResponseSchema,
    signal,
    {},
  );
}
export function saveSearchCandidate(
  sessionId: string,
  candidateId: string,
  name: string,
  signal?: AbortSignal,
) {
  return searchRequest(
    `/sessions/${encodeURIComponent(sessionId)}/candidates/${encodeURIComponent(candidateId)}/save`,
    z.strictObject({ strategy: strategyLibraryItemSchema }),
    signal,
    { name },
  );
}
