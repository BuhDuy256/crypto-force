import { createSearchRouter } from './search.route';
import { createNewsRouter } from './news.route';
import type { NewsService } from '../../services/news.service';
import type { SearchService } from '../../services/search.service';
import type { createSearchRateLimitService } from '../../services/search-rate-limit.service';
import type { createSearchActionService } from '../../services/search-action.service';
import type { SearchCandleStreamService } from '../../services/search-candle-stream.service';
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
import type { RealtimeSignalService } from '../../services/realtime-signal.service';
import type { StrategyService } from '../../services/strategy.service';
import { createMarketDataRouter } from './market-data.route';
import { createStrategyRouters } from './strategy.route';

interface ApiRouterDependencies {
  authConfig: AuthConfig;
  auth: Auth;
  marketDataService: ReturnType<typeof createMarketDataService>;
  realtimeSignalService?: RealtimeSignalService | undefined;
  /**
   * Optional together: the Auth and Market Data test apps mount this router without the Strategy
   * and Backtest wiring. Production passes both (see `apps/api/src/index.ts`), and these routes
   * are mounted only when both exist.
   */
  strategyService?: StrategyService;
  backtestService?: BacktestService;
  searchService?: SearchService;
  searchRateLimit?: ReturnType<typeof createSearchRateLimitService>;
  searchActions?: ReturnType<typeof createSearchActionService>;
  searchCandles?: SearchCandleStreamService;
  searchOrigin?: string;
  newsService?: NewsService;
}

/**
 * Stores the account of the current session for the controllers. `requireSession` already sets
 * `res.locals.userId` after checking the session, so this handler reuses it and only falls back to
 * `auth.api.getSession` when mounted without `requireSession`.
 */
function attachSessionUser(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    if (typeof res.locals.userId === 'string' && res.locals.userId.length > 0) {
      next();

      return;
    }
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
  realtimeSignalService,
  strategyService,
  backtestService,
  searchService,
  searchRateLimit,
  searchActions,
  searchCandles,
  searchOrigin,
  newsService,
}: ApiRouterDependencies) {
  const apiRouter = Router();

  if (newsService !== undefined)
    apiRouter.use(
      '/news',
      createNewsRouter({ auth, newsService, sessionUser: attachSessionUser(auth) }),
    );

  if (searchService && searchRateLimit && searchOrigin)
    apiRouter.use(
      '/search',
      createSearchRouter({
        auth,
        service: searchService,
        rateLimit: searchRateLimit,
        allowedOrigin: searchOrigin,
        ...(searchActions ? { actions: searchActions } : {}),
        ...(searchCandles ? { candles: searchCandles } : {}),
      }),
    );
  apiRouter.use('/health', healthRouter);
  apiRouter.use('/auth-config', createAuthConfigRouter(authConfig));
  apiRouter.use(
    '/market-data',
    createMarketDataRouter({ auth, marketDataService, realtimeSignalService }),
  );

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
