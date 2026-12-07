// Fault check: excluding rule_set news loading failed the nonzero-trade assertion.
// Tests sentiment backtests through PostgreSQL, the job handler, and real worker threads.
// Uses an isolated `_worker_news_bt_test` database and a synthetic candle source.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/news-sentiment-backtest.test.ts
// Fault evidence: absent news forwarding failed the single, composite, and future-news tests.
// Mutants that selected old analysis or queried news for RSI failed the corresponding tests.
// Moving future news into the past failed the comparison of earlier trades.
// Returning no candles failed the completed-status assertion.
// Expected behavior: docs/build/feat/news/implementation/plan/task-12-news-backtest-worker-wiring-and-e2e.md.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import type { EngineCandle, ExecutableStrategyDefinition } from '@crypto-force/shared';
import pg from 'pg';
import { pino } from 'pino';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createBacktestJobHandler } from '../src/jobs/backtest.handler';
import { createWorkerBacktestRepository } from '../src/repositories/worker-backtest.repository';
import {
  createWorkerNewsRepository,
  type WorkerNewsRepository,
} from '../src/repositories/worker-news.repository';
import {
  createBacktestThreadPool,
  startBacktestThread,
} from '../src/services/backtest-thread-runner';
import { createWorkerProgressBus } from '../src/services/worker-progress-bus';

const envFile = new URL('../../../.env', import.meta.url);

if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is absent.');
const adminUrl = new URL(process.env.DATABASE_URL);
const testUrl = new URL(adminUrl);

testUrl.pathname += '_worker_news_bt_test';
const pool = new pg.Pool({ connectionString: testUrl.toString() });
const logger = pino({ level: 'silent' });
const repository = createWorkerBacktestRepository(pool);
const newsRepository = createWorkerNewsRepository(pool);
const now = new Date('2026-02-03T00:00:00Z');
let bus: ReturnType<typeof createWorkerProgressBus>;
let sourceId: string;
const users: string[] = [];
const news: ExecutableStrategyDefinition = {
  kind: 'news_sentiment',
  lookbackHours: 24,
  buyThreshold: 0.2,
  sellThreshold: -0.2,
  minConfidence: 0.5,
  minArticles: 1,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });

  await admin.connect();

  try {
    const name = `"${testUrl.pathname.slice(1).replaceAll('"', '""')}"`;

    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const directory = new URL('../../api/drizzle/', import.meta.url);

  for (const file of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
    await pool.query(await readFile(new URL(file, directory), 'utf8'));
  }
}, 30_000);
beforeEach(async () => {
  bus = createWorkerProgressBus({ connectionString: testUrl.toString(), logger });
  sourceId = randomUUID();
  await pool.query(
    `INSERT INTO news_sources (id, source_key, name, source_type, feed_url, assets_json)
    VALUES ($1::uuid,$1::text,'Backtest fixture','rss','https://example.test/feed','["BTC"]')`,
    [sourceId],
  );
});
afterEach(async () => {
  await bus.close();
  await pool.query('DELETE FROM news_sources WHERE id = $1', [sourceId]);
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [users.splice(0)]);
});
afterAll(async () => {
  await pool.end();
});

async function article(publishedAt: string, score: number, asset = 'BTC') {
  const id = randomUUID();

  await pool.query(
    `INSERT INTO news_articles (id, source_id, canonical_url, content_hash, asset, title, summary, content, published_at)
    VALUES ($1::uuid,$2,$3,$1::text,$4,'Sentiment fixture','Summary','Content',$5)`,
    [id, sourceId, `https://example.test/${id}`, asset, publishedAt],
  );
  await pool.query(
    `INSERT INTO news_sentiments (news_id, sentiment, score, confidence, event_type, summary, model, prompt_version)
    VALUES ($1,$2,$3,0.9,'market_trend','Fixture','test','v1')`,
    [id, score > 0 ? 'positive' : 'negative', score],
  );

  return id;
}

async function seedNews() {
  await article('2025-12-31T23:00:00Z', 0.9);
  await article('2026-01-02T12:00:00Z', -0.9);
  await article('2026-01-04T00:00:00Z', 0.9);
}

async function run(
  definition: ExecutableStrategyDefinition,
  usePool = false,
  source: Pick<WorkerNewsRepository, 'listSentimentForBacktest'> = newsRepository,
) {
  const userId = randomUUID();
  const runId = randomUUID();

  users.push(userId);
  await pool.query('INSERT INTO "user" (id, name, email) VALUES ($1,$1::text,$2)', [
    userId,
    `${userId}@example.test`,
  ]);
  await pool.query(
    `INSERT INTO backtest_runs
    (id,user_id,run_number,origin,status,progress_percent,strategy_origin,strategy_name_snapshot,
     strategy_version_snapshot,strategy_kind_snapshot,rules_snapshot,executable_definition_snapshot,
     engine_version,pair,timeframe,from_date,to_date,capital_usd,fee_percent,slippage_bps,started_at,last_heartbeat_at)
    VALUES ($1,$2,1,'manual','running',0,'unsaved','News fixture','1.0.0',$3,'["Sentiment"]',$4,
     '1.1.0','BTCUSDT','1h','2026-01-01','2026-01-05',10000,0.1,5,$5,$5)`,
    [
      runId,
      userId,
      definition.kind === 'composite' ? 'composite' : 'strategy',
      JSON.stringify(definition),
      now,
    ],
  );
  const threads = usePool ? createBacktestThreadPool({ size: 1 }) : undefined;

  try {
    await createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      newsSentimentSource: source,
      threadRunner: threads?.run ?? startBacktestThread,
      candleSource: {
        fetchKlineBatch: ({ startTimeMs }) =>
          Promise.resolve(
            Array.from({ length: 150 }, (_, index): EngineCandle => ({
              openTime: startTimeMs + index * 3_600_000,
              open: 100 + Math.sin(index / 4) * 12,
              close: 100 + Math.sin(index / 4) * 12,
              high: 115,
              low: 85,
              volume: 15,
              isClosed: true,
            })),
          ),
      },
    })({ runId, userId, origin: 'manual', enqueuedAt: now.toISOString() });
  } finally {
    await threads?.close();
  }
  const row = (
    await pool.query<{
      status: string;
      progress_percent: number;
      total_trades: number;
      net_pnl_usd: string;
    }>('SELECT status,progress_percent,total_trades,net_pnl_usd FROM backtest_runs WHERE id=$1', [
      runId,
    ])
  ).rows[0];
  const trades = (
    await pool.query<{ opened_time_sec: number }>(
      'SELECT opened_time_sec FROM backtest_trades WHERE run_id=$1 ORDER BY opened_time_sec, trade_index',
      [runId],
    )
  ).rows;

  return {
    row,
    entries: trades.map((trade) => new Date(trade.opened_time_sec * 1000).toISOString()),
  };
}

it('single news_sentiment backtest executes through worker thread', async () => {
  await seedNews();
  const result = await run(news);

  expect(result.row).toMatchObject({ status: 'completed', progress_percent: 100 });
  expect(result.row?.total_trades).toBeGreaterThan(0);
  expect(result.entries).toHaveLength(result.row?.total_trades ?? -1);
}, 30_000);

it('composite rsi plus news_sentiment backtest is deterministic through the thread pool', async () => {
  await seedNews();
  const definition: ExecutableStrategyDefinition = {
    kind: 'composite',
    voteMethod: 'weighted',
    blocks: [
      {
        kind: 'rsi',
        period: 14,
        oversold: 30,
        overbought: 70,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
      news,
    ],
    weights: [0.1, 0.9],
    stopLossPercent: null,
    takeProfitPercent: null,
  };
  const first = await run(definition, true);
  const second = await run(definition, true);

  expect(first.row).toMatchObject({ status: 'completed', progress_percent: 100 });
  expect(first.row?.total_trades).toBeGreaterThan(0);
  expect(second).toEqual(first);
}, 30_000);

it('future news never alters earlier trades', async () => {
  await seedNews();
  const first = await run(news);

  expect(first.row?.status).toBe('completed');
  expect(first.entries.length).toBeGreaterThan(0);
  const future = '2026-01-03T00:00:00.000Z';

  await article(future, -1);
  const second = await run(news);

  expect(second.row?.status).toBe('completed');
  const earlier = first.entries.filter((entry) => entry < future);

  expect(earlier.length).toBeGreaterThan(0);
  expect(second.entries.filter((entry) => entry < future)).toEqual(earlier);
}, 30_000);

it('non-news strategy skips sentiment queries', async () => {
  const listSentimentForBacktest = vi.fn(
    (input: Parameters<WorkerNewsRepository['listSentimentForBacktest']>[0]) =>
      newsRepository.listSentimentForBacktest(input),
  );
  const result = await run(
    {
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: null,
      takeProfitPercent: null,
    },
    false,
    { ...newsRepository, listSentimentForBacktest },
  );

  expect(result.row?.status).toBe('completed');
  expect(listSentimentForBacktest).not.toHaveBeenCalled();
}, 30_000);

it('sentiment history selects the latest analysis and filters asset and time boundaries', async () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  const end = Date.parse('2026-01-02T00:00:00Z');
  const first = await article('2026-01-01T00:00:00Z', 0.9);

  await article('2026-01-02T00:00:00Z', -0.9);
  await article('2025-12-31T23:59:59Z', -1);
  await article('2026-01-02T00:00:01Z', -1);
  await article('2026-01-01T12:00:00Z', -1, 'ETH');
  await pool.query("UPDATE news_sentiments SET analyzed_at='2026-01-02' WHERE news_id=$1", [first]);
  await pool.query(
    `INSERT INTO news_sentiments
    (id,news_id,sentiment,score,confidence,event_type,summary,model,prompt_version,analyzed_at)
    VALUES ('00000000-0000-4000-8000-000000000001',$1,'negative',-0.7,0.8,'market_trend','Old tie','fixture','v2','2026-01-03'),
           ('ffffffff-ffff-4fff-8fff-ffffffffffff',$1,'positive',0.6,0.7,'market_trend','Latest tie','fixture','v3','2026-01-03')`,
    [first],
  );
  expect(
    await newsRepository.listSentimentForBacktest({ asset: 'BTC', fromMs: start, toMs: end }),
  ).toEqual([
    { publishedAtMs: start, score: 0.6, confidence: 0.7 },
    { publishedAtMs: end, score: -0.9, confidence: 0.9 },
  ]);
});

it('rule_set loads sentiment for the News sample entry and exit leaves', async () => {
  await seedNews();
  const result = await run({
    kind: 'rule_set',
    entryLong: {
      op: 'and',
      conditions: [
        {
          kind: 'news_sentiment',
          lookbackHours: 24,
          operator: 'gt',
          threshold: 0,
          minConfidence: 0.5,
          minArticles: 1,
        },
        { kind: 'price_ma', maType: 'sma', period: 50, operator: 'above' },
      ],
    },
    entryShort: null,
    exitLong: {
      op: 'and',
      conditions: [
        {
          kind: 'news_sentiment',
          lookbackHours: 24,
          operator: 'lt',
          threshold: 0,
          minConfidence: 0.5,
          minArticles: 1,
        },
      ],
    },
    exitShort: null,
    allowShort: false,
    stopLossPercent: 2,
    takeProfitPercent: null,
  });

  expect(result.row).toMatchObject({ status: 'completed', progress_percent: 100 });
  expect(result.row?.total_trades).toBeGreaterThan(0);
}, 30_000);

it('listSentimentForBacktest matches relatedCoins and prefers pinned model and promptVersion', async () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  const end = Date.parse('2026-01-02T00:00:00Z');
  const id = randomUUID();

  await pool.query(
    `INSERT INTO news_articles (id, source_id, canonical_url, content_hash, asset, related_coins, title, summary, content, published_at)
    VALUES ($1::uuid,$2,$3,$1::text,'BTC',ARRAY['BTC','ETH'],'Multi coin','Summary','Content','2026-01-01T12:00:00Z')`,
    [id, sourceId, `https://example.test/${id}`],
  );
  await pool.query(
    `INSERT INTO news_sentiments
    (news_id,sentiment,score,confidence,event_type,summary,model,prompt_version,analyzed_at)
    VALUES ($1,'positive',0.4,0.8,'market_trend','Pinned','pinned-model','v1','2026-01-01T12:05:00Z'),
           ($1,'negative',-0.9,0.9,'market_trend','Newer other','other-model','v2','2026-01-02T00:00:00Z')`,
    [id],
  );

  expect(
    await newsRepository.listSentimentForBacktest({
      asset: 'ETH',
      fromMs: start,
      toMs: end,
      model: 'pinned-model',
      promptVersion: 'v1',
    }),
  ).toEqual([{ publishedAtMs: Date.parse('2026-01-01T12:00:00Z'), score: 0.4, confidence: 0.8 }]);
});
