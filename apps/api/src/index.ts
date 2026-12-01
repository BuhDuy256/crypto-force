import { lookup } from 'node:dns/promises';
import { createApp } from './app';
import { attachBacktestWs } from './api/ws/backtest.ws';
import { attachMarketDataWs } from './api/ws/market-data.ws';
import { createAuth, isGoogleEnabled } from './configs/auth';
import { env } from './configs/env';
import { logger } from './configs/logger';
import { createDatabase } from './database/client';
import { createBinanceMarketDataProvider } from './providers/market-data/binance.provider';
import { createBinanceStreamProvider } from './providers/market-data/binance-stream.provider';
import { createCachedMarketDataProvider } from './providers/market-data/cached-market-data.provider';
import { createPgBossBacktestJobQueue } from './providers/backtest/pg-boss-queue';
import { createPgNotifyBacktestProgressBus } from './providers/backtest/pg-notify-bus';
import { createRiverStrategyExtractor } from './providers/strategy/river-strategy-extractor';
import { createSafeUrlFetcher } from './providers/strategy/safe-url-fetcher';
import { createBacktestRepository } from './repositories/backtest.repository';
import { createRateLimitRepository } from './repositories/rate-limit.repository';
import { createSessionRepository } from './repositories/session.repository';
import { createStrategyRepository } from './repositories/strategy.repository';
import { createAuthEmails } from './services/auth-email.service';
import { createBacktestService } from './services/backtest.service';
import { createMailer } from './services/mailer';
import { createMarketDataStreamHub } from './services/market-data-stream.service';
import { createRateLimitService } from './services/rate-limit.service';
import { createStrategyService, type StrategyAiExtractor } from './services/strategy.service';
import { createWsSessionService } from './services/ws-session.service';

/** SE-40: the whole preview, including the page read, must answer within 60 seconds. */
const PREVIEW_TIMEOUT_MS = 60_000;
/** SE-53, ADR-019: a link chain follows at most 5 hops and downloads at most 2 MB. */
const PREVIEW_MAX_REDIRECTS = 5;
const PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

const { db, pool } = createDatabase(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX });
const mailer = createMailer(
  { nodeEnv: env.NODE_ENV, resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM },
  logger,
);
const revokeRef: { current?: (sessionId: string) => void } = {};
const auth = createAuth({
  env,
  db,
  emails: createAuthEmails(mailer, env.BETTER_AUTH_URL),
  logger,
  onSessionRevoked(sessionId) {
    revokeRef.current?.(sessionId);
  },
});
const marketDataProvider = createCachedMarketDataProvider({
  provider: createBinanceMarketDataProvider({
    fetch: globalThis.fetch,
    now: Date.now,
    timeoutMs: 5000,
    logger,
  }),
  now: Date.now,
  ttlMs: 5000,
  logger,
});
const streamProvider = createBinanceStreamProvider({
  wsUrl: env.BINANCE_WS_URL,
  now: Date.now,
  logger,
});
const streamHub = createMarketDataStreamHub({
  streamProvider,
  onCandleClosed(pair, timeframe) {
    marketDataProvider.invalidateCandles(pair, timeframe);
  },
  now: Date.now,
  logger,
});
const wsSessionService = createWsSessionService({
  sessionRepository: createSessionRepository(db),
  now: Date.now,
});

const strategyRepository = createStrategyRepository(db);
const backtestRepository = createBacktestRepository(db);
const rateLimitService = createRateLimitService({
  repository: createRateLimitRepository(db),
});
const safeUrlFetcher = createSafeUrlFetcher({
  async lookup(hostname) {
    const addresses = await lookup(hostname, { all: true });
    const [first] = addresses;
    if (first === undefined) throw new Error(`DNS returned no address for ${hostname}`);
    return first;
  },
  timeoutMs: PREVIEW_TIMEOUT_MS,
  maxRedirects: PREVIEW_MAX_REDIRECTS,
  maxBytes: PREVIEW_MAX_BYTES,
});
const riverStrategyExtractor: StrategyAiExtractor = createRiverStrategyExtractor({
  apiKey: env.RIVER_API_KEY,
  baseUrl: env.RIVER_BASE_URL,
  model: env.RIVER_MODEL,
  fetch: globalThis.fetch,
  now: Date.now,
});
const strategyService = createStrategyService({
  strategyRepository,
  backtestRepository,
  safeUrlFetcher,
  strategyAiExtractor: riverStrategyExtractor,
  rateLimitService,
  logger,
  previewTimeoutMs: PREVIEW_TIMEOUT_MS,
  now: Date.now,
});
const jobQueue = createPgBossBacktestJobQueue({ connectionString: env.DATABASE_URL, logger });
const progressBus = createPgNotifyBacktestProgressBus({
  connectionString: env.DATABASE_URL,
  logger,
});
const backtestService = createBacktestService({
  backtestRepository,
  strategyRepository,
  jobQueue,
  progressBus,
  rateLimitService,
  logger,
  now: () => new Date(),
});

const app = createApp({
  logger,
  auth,
  authConfig: { google: isGoogleEnabled(env) },
  marketDataProvider,
  strategyService,
  backtestService,
});

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT }, 'API listening');
});
const wsGateway = attachMarketDataWs({
  server,
  auth,
  wsSessionService,
  streamHub,
  allowedOrigin: env.BETTER_AUTH_URL,
  requireTls: env.NODE_ENV === 'production',
  maxConnectionsPerUser: env.WS_MAX_CONNECTIONS_PER_USER,
  logger,
  now: Date.now,
});
const backtestWsGateway = attachBacktestWs({
  server,
  auth,
  wsSessionService,
  progressBus,
  allowedOrigin: env.BETTER_AUTH_URL,
  requireTls: env.NODE_ENV === 'production',
  maxConnectionsPerUser: env.WS_BACKTEST_MAX_CONNECTIONS_PER_USER,
  logger,
  now: Date.now,
});
revokeRef.current = (sessionId) => {
  wsGateway.revokeSession(sessionId);
  backtestWsGateway.revokeSession(sessionId);
};

async function closeServer(): Promise<Error | undefined> {
  return await new Promise((resolve) => {
    server.close((error) => {
      resolve(error ?? undefined);
    });
  });
}

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, 'Shutting down API');
  void (async () => {
    await wsGateway.close().catch((wsError: unknown) => {
      logger.error({ err: wsError }, 'Failed to close WebSocket gateway');
    });
    await backtestWsGateway.close().catch((wsError: unknown) => {
      logger.error({ err: wsError }, 'Failed to close Backtest WebSocket gateway');
    });
    await streamHub.close().catch((hubError: unknown) => {
      logger.error({ err: hubError }, 'Failed to close stream hub');
    });
    const serverError = await closeServer();
    await jobQueue.stop().catch((queueError: unknown) => {
      logger.error({ err: queueError }, 'Failed to close backtest job queue');
    });
    await progressBus.close().catch((busError: unknown) => {
      logger.error({ err: busError }, 'Failed to close backtest progress bus');
    });
    await pool.end().catch((poolError: unknown) => {
      logger.error({ err: poolError }, 'Failed to close database pool');
    });
    if (serverError) logger.error({ err: serverError }, 'Failed to close HTTP server');
    process.exit(serverError ? 1 : 0);
  })();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
