import {
  searchErrorResponseSchema,
  type SearchErrorCode,
  type SearchErrorResponse,
} from '@crypto-force/shared';

export class SearchError extends Error {
  readonly body: SearchErrorResponse;
  constructor(
    readonly status: number,
    body: SearchErrorResponse,
  ) {
    super(body.error.message);
    this.body = searchErrorResponseSchema.parse(body);
  }
}

export function searchFailure(
  code: SearchErrorCode,
  extras: Omit<SearchErrorResponse['error'], 'code' | 'message'> = {},
): SearchError {
  const status =
    code === 'SEARCH_UNAVAILABLE'
      ? 404
      : code === 'UNAUTHENTICATED'
        ? 401
        : code === 'RATE_LIMITED'
          ? 429
          : code === 'REQUEST_TOO_LARGE'
            ? 413
            : code === 'INTERNAL_ERROR'
              ? 500
              : code === 'SEARCH_TEMPORARILY_UNAVAILABLE'
                ? 503
                : ['INVALID_REQUEST', 'INVALID_CURSOR'].includes(code)
                  ? 400
                  : 409;

  return new SearchError(status, {
    error: {
      code,
      message:
        code === 'SEARCH_UNAVAILABLE'
          ? 'This Search is not available.'
          : 'The Search request could not complete.',
      ...extras,
    },
  });
}
