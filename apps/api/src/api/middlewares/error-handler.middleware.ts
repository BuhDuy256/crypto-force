import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../../errors/app-error';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Resource not found'));
};

/**
 * Details that a business error carries beside the error envelope: `activeRun` for the 409 of a
 * run that is already active (BT-18) and `retryAfterSec` for the 429 `X-Retry-After` header
 * (SEC-04). The service classes set them as own properties.
 */
interface AppErrorDetails {
  readonly activeRun?: unknown;
  readonly retryAfterSec?: unknown;
}

function detailsOf(error: AppError): AppErrorDetails {
  return error as unknown as AppErrorDetails;
}

/** `express.json()` reports a malformed body as a `SyntaxError` with this `type`. */
function isBodyParseFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error as { type?: unknown }).type === 'entity.parse.failed'
  );
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (isBodyParseFailure(error)) {
    res
      .status(400)
      .json({ error: { code: 'INVALID_BODY', message: 'The request body is not valid.' } });

    return;
  }

  if (error instanceof AppError) {
    const { activeRun, retryAfterSec } = detailsOf(error);

    if (error.statusCode === 429 && typeof retryAfterSec === 'number') {
      res.setHeader('X-Retry-After', String(Math.ceil(retryAfterSec)));
    }
    const envelope = { error: { code: error.code, message: error.message } };

    res
      .status(error.statusCode)
      .json(activeRun === undefined ? envelope : { ...envelope, activeRun });

    return;
  }

  req.log.error({ errorType: 'unexpected' }, 'The HTTP request failed.');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
