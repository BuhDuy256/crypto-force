import type { AuthConfig } from '@crypto-force/shared';
import { fromNodeHeaders } from 'better-auth/node';
import { Router, type RequestHandler } from 'express';
import { createAuthConfigRouter } from './auth-config.route';
import { createBacktestRouter } from './backtest.route';
import { healthRouter } from './health.route';
import type { Auth } from '../../configs/auth';
import { AppError } from '../../errors/app-error';
import type { BacktestService } from '../../services/backtest.service';
import type { createMarketDataService } from '../../services/market-data.service';
import type { StrategyService } from '../../services/strategy.service';
import { createMarketDataRouter } from './market-data.route';
import { createStrategyRouters } from './strategy.route';

interface ApiRouterDependencies {
  authConfig: AuthConfig;
  auth: Auth;
  marketDataService: ReturnType<typeof createMarketDataService>;
  /**
   * Optional together: the Auth and Market Data test apps mount this router without the Strategy
   * and Backtest wiring. Production passes both (see `apps/api/src/index.ts`), and these routes
   * are mounted only when both exist.
   */
  strategyService?: StrategyService;
  backtestService?: BacktestService;
}

/**
 * Stores the account of the current session for the controllers. `requireSession` is the shared
 * 401 gate and does not expose the session, so this handler reads the same cookie once more after
 * that gate. The read is one indexed session lookup; a session revoked between the two reads also
 * gets 401.
 */
function attachSessionUser(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'The session is not valid.');
    res.locals.userId = session.user.id;
    next();
  };
}

export function createApiRouter({
  authConfig,
  auth,
  marketDataService,
  strategyService,
  backtestService,
}: ApiRouterDependencies) {
  const apiRouter = Router();
  apiRouter.use('/health', healthRouter);
  apiRouter.use('/auth-config', createAuthConfigRouter(authConfig));
  apiRouter.use('/market-data', createMarketDataRouter({ auth, marketDataService }));

  if ((strategyService === undefined) !== (backtestService === undefined)) {
    throw new Error('Provide both strategyService and backtestService, or neither.');
  }
  if (strategyService !== undefined && backtestService !== undefined) {
    const sessionUser = attachSessionUser(auth);
    const { strategies, composites } = createStrategyRouters({
      auth,
      strategyService,
      sessionUser,
    });
    apiRouter.use('/strategies', strategies);
    apiRouter.use('/composites', composites);
    apiRouter.use('/backtests', createBacktestRouter({ auth, backtestService, sessionUser }));
  }

  return apiRouter;
}
