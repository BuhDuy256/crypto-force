// Routes of the Strategy Library and the Composite Builder (ADR-016). Every route runs behind
// `requireSession`, and the JSON body parser runs after that gate so an unauthenticated request
// never gets a body-validation reply. The path and method set follows
// `docs/architecture/22-api-endpoints.md`.
import express, { Router, type RequestHandler } from 'express';
import type { Auth } from '../../configs/auth';
import type { StrategyService } from '../../services/strategy.service';
import { createStrategyController } from '../controllers/strategy.controller';
import { requireSession } from '../middlewares/session.middleware';

interface StrategyRouterDependencies {
  auth: Auth;
  strategyService: StrategyService;
  /** Stores `session.user.id` in `res.locals` after `requireSession` accepts the session. */
  sessionUser: RequestHandler;
}

export function createStrategyRouters({
  auth,
  strategyService,
  sessionUser,
}: StrategyRouterDependencies) {
  const controller = createStrategyController(strategyService);

  const strategies = Router();

  strategies.use(requireSession(auth));
  strategies.use(sessionUser);
  strategies.use(express.json());
  strategies.post('/preview', controller.preview);
  strategies.delete('/signal-source', controller.clearSignalSource);
  strategies.get('/', controller.list);
  strategies.get('/:id', controller.detail);
  strategies.post('/', controller.create);
  strategies.patch('/:id', controller.update);
  strategies.patch('/:id/rename', controller.rename);
  strategies.post('/:id/duplicate', controller.duplicate);
  strategies.delete('/:id', controller.remove);
  strategies.post('/:id/restore', controller.restore);
  strategies.post('/:id/signal-source', controller.setSignalSource);

  const composites = Router();

  composites.use(requireSession(auth));
  composites.use(sessionUser);
  composites.use(express.json());
  composites.post('/', controller.createComposite);
  composites.patch('/:id', controller.updateComposite);

  return { strategies, composites };
}
