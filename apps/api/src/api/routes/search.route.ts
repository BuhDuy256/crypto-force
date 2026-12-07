import { Router, json, type RequestHandler } from 'express';
import type { Auth } from '../../configs/auth';
import type { SearchService } from '../../services/search.service';
import type {
  createSearchRateLimitService,
  SearchRateBucket,
} from '../../services/search-rate-limit.service';
import type { createSearchActionService } from '../../services/search-action.service';
import type { SearchCandleStreamService } from '../../services/search-candle-stream.service';
import { createSearchController } from '../controllers/search.controller';
import {
  searchSession,
  searchOwner,
  searchOrigin,
  searchErrorHandler,
} from '../middlewares/search-boundary.middleware';

export function createSearchRouter(options: {
  auth: Auth;
  service: SearchService;
  rateLimit: ReturnType<typeof createSearchRateLimitService>;
  allowedOrigin: string;
  actions?: ReturnType<typeof createSearchActionService>;
  candles?: SearchCandleStreamService;
}): Router {
  const router = Router();
  const controller = createSearchController(options.service, options.actions, options.candles);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  router.use(searchSession(options.auth));
  const register = (
    method: 'get' | 'post',
    path: string,
    handler: string,
    bucket: SearchRateBucket,
  ) => {
    const limit: RequestHandler = async (_req, res, next) => {
      await options.rateLimit.assertWithinLimit(bucket, String(res.locals.userId));
      next();
    };
    const action = controller[handler];

    if (!action) throw new Error('Missing Search controller.');
    router[method](
      path,
      searchOwner(options.service, handler !== 'retry'),
      searchOrigin(options.allowedOrigin),
      limit,
      json({ limit: '64kb' }),
      action,
    );
  };

  register('post', '/preflight', 'preflight', 'preflight');
  register('post', '/sessions', 'start', 'start');
  register('get', '/sessions/active', 'active', 'read');
  register('get', '/sessions', 'history', 'read');
  register('get', '/sessions/:sessionId', 'detail', 'read');
  register('post', '/sessions/:sessionId/retry', 'retry', 'start');

  for (const action of ['pause', 'resume', 'stop']) {
    const control = controller.control;

    if (!control) throw new Error('Missing Search controller.');
    const assign: RequestHandler = (req, _res, next) => {
      req.params.action = action;
      next();
    };

    router.post(
      `/sessions/:sessionId/${action}`,
      searchOwner(options.service),
      searchOrigin(options.allowedOrigin),
      async (_req, res, next) => {
        await options.rateLimit.assertWithinLimit('mutation', String(res.locals.userId));
        next();
      },
      json({ limit: '64kb' }),
      assign,
      control,
    );
  }
  register('get', '/sessions/:sessionId/leaderboard', 'leaderboard', 'read');
  register('get', '/sessions/:sessionId/candidates/:candidateId', 'candidate', 'read');
  register('post', '/sessions/:sessionId/candidates/:candidateId/retest', 'retest', 'mutation');
  register('post', '/sessions/:sessionId/candidates/:candidateId/save', 'save', 'mutation');
  register('get', '/sessions/:sessionId/audit', 'audit', 'read');
  register('get', '/sessions/:sessionId/candidates/:candidateId/attempts', 'attempts', 'read');
  register('get', '/sessions/:sessionId/candles', 'candles', 'read');
  register('get', '/notifications', 'notifications', 'read');
  register('post', '/notifications/:eventId/read', 'markRead', 'mutation');
  router.use(searchErrorHandler);

  return router;
}
