import type { SearchService } from './services/search.service';
import type { NewsService } from './services/news.service';
import type { createSearchRateLimitService } from './services/search-rate-limit.service';
import type { createSearchActionService } from './services/search-action.service';
import type { SearchCandleStreamService } from './services/search-candle-stream.service';
import type { AuthConfig } from '@crypto-force/shared';
import { toNodeHandler } from 'better-auth/node';
import express, { type Request, type Response } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFoundHandler } from './api/middlewares/error-handler.middleware';
import { securityHeaders } from './api/middlewares/security-headers.middleware';
import { createApiRouter } from './api/routes/index';
import type { Auth } from './configs/auth';
import type { MarketDataProvider } from './providers/market-data/market-data-provider';
import type { BacktestService } from './services/backtest.service';
import { createMarketDataService } from './services/market-data.service';
import {
  createRealtimeSignalService,
  type RealtimeSignalService,
} from './services/realtime-signal.service';
import type { StrategyService } from './services/strategy.service';

interface AppDependencies {
  logger: Logger;
  auth: Auth;
  authConfig: AuthConfig;
  marketDataProvider: MarketDataProvider;
  realtimeSignalService?: RealtimeSignalService | undefined;
  /**
   * Optional together: the Auth and Market Data test apps mount this app without the Strategy and
   * Backtest wiring. Production passes both (see `apps/api/src/index.ts`), and the library routes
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

/** Path templates of the library routes, so the log never holds a raw id. */
const RESOURCE_PATH_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/api\/news\/feed$/, '/api/news/feed'],
  [/^\/api\/news\/sentiment-summary$/, '/api/news/sentiment-summary'],
  [/^\/api\/news\/articles\/[^/]+$/, '/api/news/articles/:id'],
  [/^\/api\/news\/sources$/, '/api/news/sources'],
  [/^\/api\/news\/sources\/[^/]+$/, '/api/news/sources/:id'],
  [/^\/api\/news\/crawl-config$/, '/api/news/crawl-config'],
  [/^\/api\/news\/crawl\/start$/, '/api/news/crawl/start'],
  [/^\/api\/news\/crawl\/stop$/, '/api/news/crawl/stop'],
  [/^\/api\/search\/preflight$/, '/api/search/preflight'],
  [/^\/api\/search\/sessions$/, '/api/search/sessions'],
  [/^\/api\/search\/sessions\/active$/, '/api/search/sessions/active'],
  [
    /^\/api\/search\/sessions\/[^/]+\/candidates\/[^/]+\/(retest|save|attempts)$/,
    '/api/search/sessions/:sessionId/candidates/:candidateId/$1',
  ],
  [
    /^\/api\/search\/sessions\/[^/]+\/candidates\/[^/]+$/,
    '/api/search/sessions/:sessionId/candidates/:candidateId',
  ],
  [
    /^\/api\/search\/sessions\/[^/]+\/(pause|resume|stop|retry|leaderboard|audit|candles)$/,
    '/api/search/sessions/:sessionId/$1',
  ],
  [/^\/api\/search\/sessions\/[^/]+$/, '/api/search/sessions/:sessionId'],
  [/^\/api\/search\/notifications$/, '/api/search/notifications'],
  [/^\/api\/search\/notifications\/[^/]+\/read$/, '/api/search/notifications/:eventId/read'],
  [/^\/api\/strategies$/, '/api/strategies'],
  [/^\/api\/strategies\/preview$/, '/api/strategies/preview'],
  [/^\/api\/strategies\/signal-source$/, '/api/strategies/signal-source'],
  [
    /^\/api\/strategies\/[^/]+\/(rename|duplicate|restore|signal-source)$/,
    '/api/strategies/:id/$1',
  ],
  [/^\/api\/strategies\/[^/]+$/, '/api/strategies/:id'],
  [/^\/api\/composites$/, '/api/composites'],
  [/^\/api\/composites\/[^/]+$/, '/api/composites/:id'],
  [/^\/api\/backtests$/, '/api/backtests'],
  [/^\/api\/backtests\/active$/, '/api/backtests/active'],
  [/^\/api\/backtests\/[^/]+\/trades$/, '/api/backtests/:id/trades'],
  [/^\/api\/backtests\/[^/]+\/cancel$/, '/api/backtests/:id/cancel'],
  [/^\/api\/backtests\/[^/]+$/, '/api/backtests/:id'],
];

function resourcePath(path: string): string | undefined {
  for (const [pattern, template] of RESOURCE_PATH_PATTERNS) {
    if (pattern.test(path)) return path.replace(pattern, template);
  }

  return undefined;
}

const cachedLogPaths = new WeakMap<Request, string>();

function httpLogPath(req: Request): string {
  const cached = cachedLogPaths.get(req);

  if (cached !== undefined) return cached;
  const path = req.originalUrl.split('?')[0] ?? '';
  let resolved: string;

  switch (path) {
    case '/api/health':
    case '/api/auth-config':
    case '/api/market-data/candles':
    case '/api/market-data/summary':
    case '/api/market-data/signals':
      resolved = path;
      break;
    default: {
      resolved = path.startsWith('/api/auth/')
        ? '/api/auth/{*splat}'
        : (resourcePath(path) ?? '/unmatched');
      break;
    }
  }
  cachedLogPaths.set(req, resolved);

  return resolved;
}

export function createApp({
  logger,
  auth,
  authConfig,
  marketDataProvider,
  realtimeSignalService,
  strategyService,
  backtestService,
  searchService,
  searchRateLimit,
  searchActions,
  searchCandles,
  searchOrigin,
  newsService,
}: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  app.use(
    pinoHttp<Request, Response>({
      logger,
      wrapSerializers: false,
      serializers: {
        req: (req: Request) => ({ method: req.method, path: httpLogPath(req) }),
        res: (res: Response) => ({ status: res.statusCode }),
        err: () => ({ type: 'Error' }),
      },
      customSuccessObject: (req, res, value: { responseTime?: number }) => ({
        method: req.method,
        path: httpLogPath(req),
        status: res.statusCode,
        durationMs: value.responseTime,
      }),
      customErrorObject: (req, res, _error, value: { responseTime?: number }) => ({
        method: req.method,
        path: httpLogPath(req),
        status: res.statusCode,
        durationMs: value.responseTime,
      }),
      customSuccessMessage: () => 'The HTTP request completed.',
      customErrorMessage: () => 'The HTTP request completed.',
    }),
  );
  app.use(securityHeaders);

  // Better Auth parses its own request bodies, so it is mounted before the JSON parser.
  app.all('/api/auth/{*splat}', toNodeHandler(auth));

  // The JSON parser is mounted per router, after `requireSession`, so an unauthenticated request
  // with a malformed body still gets 401 before the body is read.
  const marketDataService = createMarketDataService({ provider: marketDataProvider, logger });
  const resolvedRealtimeSignalService =
    realtimeSignalService ??
    createRealtimeSignalService({ provider: marketDataProvider, strategyService, logger });

  app.use(
    '/api',
    createApiRouter({
      authConfig,
      auth,
      ...(newsService === undefined ? {} : { newsService }),
      ...(searchService && searchRateLimit && searchOrigin
        ? {
            searchService,
            searchRateLimit,
            searchOrigin,
            ...(searchActions ? { searchActions } : {}),
            ...(searchCandles ? { searchCandles } : {}),
          }
        : {}),
      marketDataService,
      realtimeSignalService: resolvedRealtimeSignalService,
      ...(strategyService === undefined ? {} : { strategyService }),
      ...(backtestService === undefined ? {} : { backtestService }),
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
