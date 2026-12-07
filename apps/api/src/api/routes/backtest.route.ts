// Routes of manual Backtest runs (ADR-017). Every route requires a session and its response must
// not be cached, so a reload never shows a stale run. The path and method set follows
// `docs/architecture/22-api-endpoints.md`.
import express, { Router, type RequestHandler } from 'express';
import type { Auth } from '../../configs/auth';
import type { BacktestService } from '../../services/backtest.service';
import { createBacktestController } from '../controllers/backtest.controller';
import { requireSession } from '../middlewares/session.middleware';

interface BacktestRouterDependencies {
  auth: Auth;
  backtestService: BacktestService;
  /** Stores `session.user.id` in `res.locals` after `requireSession` accepts the session. */
  sessionUser: RequestHandler;
}

export function createBacktestRouter({
  auth,
  backtestService,
  sessionUser,
}: BacktestRouterDependencies) {
  const router = Router();
  const controller = createBacktestController(backtestService);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(requireSession(auth));
  router.use(sessionUser);
  router.use(express.json());
  router.get('/', controller.list);
  router.get('/active', controller.active);
  router.get('/:id', controller.detail);
  router.get('/:id/trades', controller.trades);
  router.post('/', controller.create);
  router.post('/:id/cancel', controller.cancel);

  return router;
}
