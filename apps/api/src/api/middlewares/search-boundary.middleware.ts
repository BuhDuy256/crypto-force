import { fromNodeHeaders } from 'better-auth/node';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError, z } from 'zod';
import type { Auth } from '../../configs/auth';
import { SearchError, searchFailure } from '../../errors/search-error';
import { AppError } from '../../errors/app-error';
import type { SearchService } from '../../services/search.service';

export function searchSession(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

    if (!result || result.session.expiresAt.getTime() <= Date.now())
      throw searchFailure('UNAUTHENTICATED');
    res.locals.userId = result.user.id;
    res.locals.authSessionId = result.session.id;
    next();
  };
}

export function searchOwner(service: SearchService, checkSession = true): RequestHandler {
  return async (req, res, next) => {
    for (const name of ['sessionId', 'candidateId', 'eventId']) {
      if (req.params[name] !== undefined && !z.uuid().safeParse(req.params[name]).success)
        throw searchFailure('SEARCH_UNAVAILABLE');
    }

    if (
      checkSession &&
      typeof req.params.sessionId === 'string' &&
      !(await service.authorizeHint(String(res.locals.userId), req.params.sessionId))
    )
      throw searchFailure('SEARCH_UNAVAILABLE');
    next();
  };
}

export function searchOrigin(allowedOrigin: string): RequestHandler {
  const origin = new URL(allowedOrigin).origin;

  return (req, _res, next) => {
    if (req.method !== 'GET' && (req.headers.origin !== origin || !req.is('application/json')))
      throw searchFailure('INVALID_REQUEST');
    next();
  };
}

export const searchErrorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);

    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { code: error.code, message: error.message } });

    return;
  }
  let failure: SearchError;

  if (error instanceof SearchError) failure = error;
  else if (error instanceof ZodError) failure = searchFailure('INVALID_REQUEST');
  else if (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'entity.too.large'
  )
    failure = searchFailure('REQUEST_TOO_LARGE');
  else if (error instanceof SyntaxError) failure = searchFailure('INVALID_REQUEST');
  else {
    req.log.error({ code: 'SEARCH_REQUEST_FAILED' }, 'The Search request failed.');
    failure = searchFailure('INTERNAL_ERROR');
  }

  if (failure.body.error.retryAfterSeconds !== undefined)
    res.setHeader('Retry-After', String(failure.body.error.retryAfterSeconds));
  res.status(failure.status).json(failure.body);
};
