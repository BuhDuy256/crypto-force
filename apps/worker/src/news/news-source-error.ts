export class NewsSourceHttpError extends Error {
  readonly code = 'NEWS_SOURCE_HTTP_ERROR';
  constructor(readonly httpStatus: number) {
    super('The news source returned an HTTP error.');
    this.name = 'NewsSourceHttpError';
  }
}
