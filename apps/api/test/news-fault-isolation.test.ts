// Tests that News Redis failures stay inside the News routes and never reach Market Data REST,
// Market Data WebSocket, or Backtest endpoints.
// Runs on real Express, Better Auth, PostgreSQL `_test`, the real BullMQ News queue, and the real
// Strategy and Backtest services. The News queue points at a closed local TCP port, so no Redis
// server is needed. The Market Data provider, stream provider, Backtest job queue, and Strategy
// preview boundaries are fakes, because this file measures isolation and not those features.
// Run: pnpm --filter @crypto-force/api exec vitest run test/news-fault-isolation.test.ts
// Expected results: Task 13 in docs/build/feat/news/implementation/plan/.
// Failure-first evidence: when the News service lets the queue error escape, `start` answers HTTP
// 500 INTERNAL_ERROR and the mapping test fails.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import type {
  BacktestJobPayload,
  BacktestJobQueue,
  BacktestProgressBus,
} from '@crypto-force/shared';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { WebSocket, type RawData } from 'ws';
import { createApp } from '../src/app';
import { attachMarketDataWs } from '../src/api/ws/market-data.ws';
import { createBullMqNewsQueue } from '../src/providers/news/bullmq-news-queue';
import type {
  MarketDataProvider,
  MarketDataStreamProvider,
  StreamCandleEvent,
} from '../src/providers/market-data/market-data-provider';
import { createBacktestRepository } from '../src/repositories/backtest.repository';
import { createNewsRepository } from '../src/repositories/news.repository';
import { createRateLimitRepository } from '../src/repositories/rate-limit.repository';
import { createSessionRepository } from '../src/repositories/session.repository';
import { createStrategyRepository } from '../src/repositories/strategy.repository';
import { createBacktestService } from '../src/services/backtest.service';
import { createMarketDataStreamHub } from '../src/services/market-data-stream.service';
import { createNewsService } from '../src/services/news.service';
import { createRateLimitService } from '../src/services/rate-limit.service';
import { createStrategyService } from '../src/services/strategy.service';
import { createWsSessionService } from '../src/services/ws-session.service';
import {
  newsArticles,
  newsCrawlSettings,
  newsSentiments,
  newsSources,
} from '../src/database/schema/news';
import {
  APP_URL,
  createHarness,
  createIpPool,
  createVerifiedAccount,
  db,
  pool,
  type Account,
} from './support/harness';

const fetchLoopback = globalThis.fetch;
const h = createHarness();
const freshIp = createIpPool(96);
const now = new Date('2026-12-06T12:00:00.000Z');
const repository = createNewsRepository(db);

function candles(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    openTime: 1735689600000 + index * 60_000,
    open: 100 + index,
    high: 102 + index,
    low: 99 + index,
    close: 101 + index,
    volume: 10 + index,
    isClosed: index < count - 1,
  }));
}

const provider: MarketDataProvider = {
  getCandles: () => Promise.resolve({ candles: candles(519), dataTime: 1735689659999 }),
  getSummary: (pair) =>
    Promise.resolve({
      pair,
      lastPrice: 271.25,
      change24hPercent: -2,
      dataTime: 1735689659999,
    }),
};

function fakeStreamProvider() {
  let onCandleHandler: ((event: StreamCandleEvent) => void) | undefined;
  const streamProvider: MarketDataStreamProvider = {
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    onCandle(handler) {
      onCandleHandler = handler;
    },
    onSummary: vi.fn(),
    onStatus: vi.fn(),
    close: vi.fn(() => Promise.resolve()),
  };

  return {
    streamProvider,
    emitCandle: (event: StreamCandleEvent) => {
      onCandleHandler?.(event);
    },
  };
}

const enqueuedBacktests: BacktestJobPayload[] = [];
const jobQueue: BacktestJobQueue = {
  start: () => Promise.resolve(),
  enqueue: (payload) => {
    enqueuedBacktests.push(payload);

    return Promise.resolve({ jobId: `job-${String(enqueuedBacktests.length)}` });
  },
  hasActiveJob: () => Promise.resolve(false),
  stop: () => Promise.resolve(),
};
const progressBus: BacktestProgressBus = {
  publish: () => Promise.resolve(),
  subscribe: () => Promise.resolve(() => Promise.resolve()),
  close: () => Promise.resolve(),
};

function backtestBody() {
  return {
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-10',
    capitalUsd: 10_000,
    strategyName: 'Momentum Breakout',
    strategyId: null,
    feePercent: 0.1,
    slippageBps: 5,
    unsavedRules: ['LONG when RSI(14) is below 30'],
  };
}

function rawDataToString(raw: RawData): string {
  if (typeof raw === 'string') return raw;

  if (Buffer.isBuffer(raw)) return raw.toString('utf8');

  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');

  return Buffer.from(raw).toString('utf8');
}

function connectWs(url: string, headers: Record<string, string>) {
  return new Promise<
    | {
        connected: true;
        ws: WebSocket;
        messages: unknown[];
        closed: Promise<{ code: number; reason: string }>;
      }
    | { connected: false; statusCode: number }
  >((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const messages: unknown[] = [];
    const closed = new Promise<{ code: number; reason: string }>((resolveClose) => {
      ws.once('close', (code, reason) => {
        resolveClose({ code, reason: reason.toString() });
      });
    });

    ws.on('message', (data) => {
      messages.push(JSON.parse(rawDataToString(data)));
    });
    ws.once('open', () => {
      resolve({ connected: true, ws, messages, closed });
    });
    ws.once('unexpected-response', (_req, res) => {
      ws.terminate();
      resolve({ connected: false, statusCode: res.statusCode ?? 0 });
    });
    ws.once('error', (error) => {
      if (ws.readyState === WebSocket.CONNECTING) reject(error);
    });
  });
}

/** Reserves a local port, closes it, and returns the now-unreachable port number. */
async function closedLocalPort() {
  const reservation = createTcpServer();

  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();

  if (!address || typeof address === 'string')
    throw new Error('The port reservation has no TCP address.');
  await new Promise<void>((resolve, reject) => {
    reservation.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  return address.port;
}

interface Stack {
  origin: string;
  wsUrl: string;
  redisPort: number;
  emitCandle: (event: StreamCandleEvent) => void;
  stop: () => Promise<void>;
}

let stack: Stack;
const accounts: Account[] = [];
let reader: Account;

async function request(
  path: string,
  method = 'GET',
  body?: unknown,
  cookie = reader.cookie,
): Promise<Response> {
  return fetchLoopback(`${stack.origin}/api${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeAll(async () => {
  const redisPort = await closedLocalPort();
  const fakeStream = fakeStreamProvider();
  const strategyRepository = createStrategyRepository(db);
  const backtestRepository = createBacktestRepository(db);
  const rateLimitService = createRateLimitService({
    repository: createRateLimitRepository(db),
    now: () => now.getTime(),
  });
  const strategyService = createStrategyService({
    strategyRepository,
    backtestRepository,
    safeUrlFetcher: {
      fetchText: () => Promise.reject(new Error('The Strategy preview is outside this test.')),
    },
    strategyAiExtractor: {
      extract: () => Promise.reject(new Error('The Strategy preview is outside this test.')),
    },
    rateLimitService,
    logger: h.logger,
    now: () => now.getTime(),
  });
  const backtestService = createBacktestService({
    backtestRepository,
    strategyRepository,
    jobQueue,
    progressBus,
    rateLimitService,
    logger: h.logger,
    now: () => new Date(),
  });
  const streamHub = createMarketDataStreamHub({
    streamProvider: fakeStream.streamProvider,
    onCandleClosed: vi.fn(),
    now: Date.now,
    logger: h.logger,
  });
  const wsSessionService = createWsSessionService({
    sessionRepository: createSessionRepository(db),
    now: Date.now,
  });
  const newsQueue = createBullMqNewsQueue({
    redisUrl: `redis://127.0.0.1:${String(redisPort)}/14`,
    logger: h.logger,
  });
  const newsService = createNewsService({
    repository,
    newsQueue,
    logger: h.logger,
    now: () => now,
  });

  const server: Server = createHttpServer(
    createApp({
      logger: h.logger,
      auth: h.auth,
      authConfig: { google: false },
      marketDataProvider: provider,
      strategyService,
      backtestService,
      newsService,
    }),
  );
  const gateway = attachMarketDataWs({
    server,
    auth: h.auth,
    wsSessionService,
    streamHub,
    allowedOrigin: APP_URL,
    requireTls: false,
    maxConnectionsPerUser: 4,
    logger: h.logger,
    now: Date.now,
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('The loopback server has no TCP address.');
  reader = await createVerifiedAccount(h, freshIp);

  for (let index = 0; index < 5; index += 1) accounts.push(await createVerifiedAccount(h, freshIp));

  stack = {
    origin: `http://127.0.0.1:${String(address.port)}`,
    wsUrl: `ws://127.0.0.1:${String(address.port)}/api/market-data/ws`,
    redisPort,
    emitCandle: fakeStream.emitCandle,
    stop: async () => {
      await gateway.close();
      await streamHub.close();
      await newsQueue.stop();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}, 60_000);

beforeEach(async () => {
  h.logs.length = 0;
  enqueuedBacktests.length = 0;
  await db.delete(newsCrawlSettings);
  await db.delete(newsSources);
  await repository.ensureDefaultSources();
});

afterAll(async () => {
  await stack.stop();
  await pool.end();
});

it('maps News crawl endpoints to a safe 503 while Redis is unreachable', async () => {
  for (const action of ['start', 'stop']) {
    const response = await request(`/news/crawl/${action}`, 'POST');
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({
      error: {
        code: 'NEWS_QUEUE_UNAVAILABLE',
        message: 'News crawl service is temporarily unavailable.',
      },
    });
    const raw = JSON.stringify(body);

    expect(raw).not.toContain('127.0.0.1');
    expect(raw).not.toContain(String(stack.redisPort));
    expect(raw).not.toMatch(/\n\s+at /);
  }
});

it('keeps stored News read endpoints available during the Redis outage', async () => {
  const [source] = await db.select().from(newsSources).limit(1);

  if (!source) throw new Error('The default News sources were not created.');
  const articleId = randomUUID();

  await db.insert(newsArticles).values({
    id: articleId,
    sourceId: source.id,
    canonicalUrl: `https://example.test/${articleId}`,
    contentHash: articleId,
    asset: 'BTC',
    title: 'Bitcoin demand increased',
    summary: 'Demand increased.',
    content: 'Bitcoin demand increased today.',
    publishedAt: new Date(now.getTime() - 3_600_000),
    fetchedAt: now,
  });
  await db.insert(newsSentiments).values({
    newsId: articleId,
    sentiment: 'positive',
    score: '0.6',
    confidence: '0.8',
    eventType: 'market_trend',
    summary: 'Demand increased.',
    model: 'river-test-model',
    promptVersion: 'news-sentiment-v1',
    analyzedAt: new Date(now.getTime() - 1_800_000),
  });

  const feed = await request('/news/feed');
  const summary = await request('/news/sentiment-summary');
  const sources = await request('/news/sources');
  const statuses = [feed.status, summary.status, sources.status];

  expect(statuses).toEqual([200, 200, 200]);
  const feedBody = (await feed.json()) as { items: { id: string }[] };

  expect(feedBody.items.map((item) => item.id)).toEqual([articleId]);
  expect(await summary.json()).toMatchObject({ articlesAnalysed: 1 });
});

it('returns zero 5xx on Market Data REST, WebSocket, and Backtest during the Redis outage', async () => {
  const crawl = Array.from({ length: 4 }, () => request('/news/crawl/start', 'POST'));
  const marketCandles = Array.from({ length: 10 }, () =>
    request('/market-data/candles?pair=BTCUSDT&timeframe=1m'),
  );
  const marketSummary = Array.from({ length: 10 }, () =>
    request('/market-data/summary?pair=BTCUSDT'),
  );
  const backtestCreates = accounts.map((account) =>
    request('/backtests', 'POST', backtestBody(), account.cookie),
  );
  const backtestLists = accounts.map((account) =>
    request('/backtests', 'GET', undefined, account.cookie),
  );
  const socket = (async () => {
    const connection = await connectWs(stack.wsUrl, {
      origin: APP_URL,
      cookie: reader.cookie,
    });

    expect(connection.connected).toBe(true);

    if (!connection.connected) return 0;

    connection.ws.send(
      JSON.stringify({
        type: 'subscribe',
        channels: [{ kind: 'kline', pair: 'BTCUSDT', timeframe: '1m' }],
      }),
    );
    await vi.waitFor(() => {
      expect(connection.messages).toContainEqual(expect.objectContaining({ type: 'subscribed' }));
    });
    stack.emitCandle({
      pair: 'BTCUSDT',
      timeframe: '1m',
      candle: {
        openTime: 1735689600000,
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 12,
        isClosed: true,
      },
      dataTime: 1735689659999,
    });
    await vi.waitFor(() => {
      expect(connection.messages).toContainEqual(expect.objectContaining({ type: 'candle' }));
    });
    const frames = connection.messages.filter(
      (item) =>
        typeof item === 'object' && item !== null && 'type' in item && item.type === 'candle',
    ).length;

    connection.ws.close(1000);

    return frames;
  })();

  const [crawlResponses, candleResponses, summaryResponses, created, listed, frames] =
    await Promise.all([
      Promise.all(crawl),
      Promise.all(marketCandles),
      Promise.all(marketSummary),
      Promise.all(backtestCreates),
      Promise.all(backtestLists),
      socket,
    ]);
  const newsCrawlStatuses = crawlResponses.map((response) => response.status);
  const marketStatuses = [...candleResponses, ...summaryResponses].map(
    (response) => response.status,
  );

  expect(newsCrawlStatuses).toEqual([503, 503, 503, 503]);
  expect(marketStatuses).toEqual(Array.from({ length: 20 }, () => 200));
  expect(created.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
  expect(listed.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
  expect(enqueuedBacktests).toHaveLength(5);
  expect(frames).toBe(1);
}, 30_000);
