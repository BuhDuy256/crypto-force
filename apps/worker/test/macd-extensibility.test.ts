// Verifies single macd and composite-with-macd execution through the real worker handler and thread runner.
// Uses a dedicated PostgreSQL test database built from API SQL migrations and an injected synthetic candle source.
// Run: `pnpm --filter @crypto-force/worker test -- test/macd-extensibility.test.ts`
// Expected results: derived from implementation/plan/task-41-macd-plugin-and-extensibility-proof.md and QA-01.
// Before macdStrategySchema and macdStrategy existed, both tests failed on invalid strategy definition parsing.
// Stub fault check: returning an empty array from candleSource.fetchKlineBatch made both tests fail with status 'failed'.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import type {
  BacktestBusEvent,
  EngineCandle,
  ExecutableStrategyDefinition,
} from '@crypto-force/shared';
import pg from 'pg';
import { pino } from 'pino';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBacktestJobHandler } from '../src/jobs/backtest.handler';
import { createWorkerBacktestRepository } from '../src/repositories/worker-backtest.repository';
import { startBacktestThread } from '../src/services/backtest-thread-runner';
import { createWorkerProgressBus } from '../src/services/worker-progress-bus';

const envFile = new URL('../../../.env', import.meta.url);

if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is absent.');

const adminUrl = new URL(databaseUrl);
const testUrl = new URL(databaseUrl);

testUrl.pathname = `${adminUrl.pathname}_worker_macd_test`;
const databaseName = testUrl.pathname.slice(1);
const pool = new pg.Pool({ connectionString: testUrl.toString() });
const logger = pino({ level: 'silent' });
const repository = createWorkerBacktestRepository(pool);
const fixtureUsers = new Set<string>();
const now = new Date('2026-02-03T00:00:00.000Z');
let bus: ReturnType<typeof createWorkerProgressBus>;

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });

  await admin.connect();

  try {
    const quoted = `"${databaseName.replaceAll('"', '""')}"`;

    await admin.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${quoted}`);
  } finally {
    await admin.end();
  }
  const directory = new URL('../../api/drizzle/', import.meta.url);

  for (const file of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
    await pool.query<Record<string, unknown>>(await readFile(new URL(file, directory), 'utf8'));
  }
}, 30_000);

afterEach(async () => {
  await bus.close();
  await pool.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [[...fixtureUsers]]);
  fixtureUsers.clear();
});

afterAll(async () => {
  await pool.end();
});

async function seedRunningJob(
  definition: ExecutableStrategyDefinition,
  kind: 'strategy' | 'composite',
) {
  const userId = randomUUID();

  fixtureUsers.add(userId);
  await pool.query<Record<string, unknown>>(
    'INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2) ON CONFLICT DO NOTHING',
    [userId, `${userId}@example.test`],
  );
  const runId = randomUUID();

  await pool.query<Record<string, unknown>>(
    `INSERT INTO backtest_runs
    (id, user_id, run_number, origin, status, progress_percent, strategy_id, strategy_origin,
     strategy_name_snapshot, strategy_version_snapshot, strategy_kind_snapshot, rules_snapshot,
     executable_definition_snapshot, engine_version, pair, timeframe, from_date, to_date,
     capital_usd, fee_percent, slippage_bps, started_at, last_heartbeat_at)
    VALUES ($1, $2, 1, 'manual', 'running', 0, NULL, 'unsaved', 'MACD Snapshot', '1.0.0', $3,
     '["MACD extensibility"]', $4::jsonb, '1.1.0', 'BTCUSDT', '1h', '2026-01-01', '2026-01-05',
     10000, 0.1, 5, $5, $5)`,
    [runId, userId, kind, JSON.stringify(definition), now],
  );

  return { runId, userId, origin: 'manual' as const, enqueuedAt: now.toISOString() };
}

function waveCandles(startTimeMs: number): EngineCandle[] {
  return Array.from({ length: 120 }, (_, index) => {
    const price = 100 + Math.sin(index / 4) * 12 + Math.cos(index / 9) * 5;

    return {
      openTime: startTimeMs + index * 3_600_000,
      open: price,
      close: price,
      high: price + 1,
      low: price - 1,
      volume: 15,
      isClosed: true,
    };
  });
}

describe('MACD worker extensibility', () => {
  it('runs a single macd definition through createBacktestJobHandler with startBacktestThread', async () => {
    bus = createWorkerProgressBus({ connectionString: testUrl.toString(), logger });
    const received: BacktestBusEvent[] = [];

    await bus.subscribe((event) => {
      received.push(event);
    });

    const macdDefinition: ExecutableStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 5,
      slowPeriod: 12,
      signalPeriod: 4,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 3,
      takeProfitPercent: 6,
    };
    const payload = await seedRunningJob(macdDefinition, 'strategy');
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      candleSource: {
        fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(waveCandles(startTimeMs)),
      },
      threadRunner: startBacktestThread,
    });

    await handler(payload);

    const runRow = (
      await pool.query<Record<string, unknown>>(
        'SELECT status, progress_percent, total_trades FROM backtest_runs WHERE id = $1',
        [payload.runId],
      )
    ).rows[0];

    expect(runRow).toMatchObject({ status: 'completed', progress_percent: 100 });
    expect(Number(runRow?.total_trades)).toBeGreaterThan(0);

    const tradeCount = (
      await pool.query<Record<string, unknown>>(
        'SELECT COUNT(*)::int AS count FROM backtest_trades WHERE run_id = $1',
        [payload.runId],
      )
    ).rows[0]?.count;

    expect(tradeCount).toBe(runRow?.total_trades);

    await vi.waitFor(() => {
      expect(received).toContainEqual(
        expect.objectContaining({ type: 'completed', runId: payload.runId }),
      );
    });
  }, 20_000);

  it('runs a composite containing macd through createBacktestJobHandler with startBacktestThread', async () => {
    bus = createWorkerProgressBus({ connectionString: testUrl.toString(), logger });
    const received: BacktestBusEvent[] = [];

    await bus.subscribe((event) => {
      received.push(event);
    });

    const compositeDefinition: ExecutableStrategyDefinition = {
      kind: 'composite',
      voteMethod: 'weighted',
      blocks: [
        {
          kind: 'macd',
          fastPeriod: 5,
          slowPeriod: 12,
          signalPeriod: 4,
          signalMode: 'histogram',
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        {
          kind: 'rsi',
          period: 10,
          oversold: 35,
          overbought: 65,
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
        {
          kind: 'ma_crossover',
          maType: 'ema',
          fastPeriod: 5,
          slowPeriod: 15,
          signalMode: 'trend',
          allowShort: true,
          stopLossPercent: null,
          takeProfitPercent: null,
        },
      ],
      weights: [0.5, 0.25, 0.25],
      stopLossPercent: 3,
      takeProfitPercent: 6,
    };
    const payload = await seedRunningJob(compositeDefinition, 'composite');
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      candleSource: {
        fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(waveCandles(startTimeMs)),
      },
      threadRunner: startBacktestThread,
    });

    await handler(payload);

    const runRow = (
      await pool.query<Record<string, unknown>>(
        'SELECT status, progress_percent, total_trades FROM backtest_runs WHERE id = $1',
        [payload.runId],
      )
    ).rows[0];

    expect(runRow).toMatchObject({ status: 'completed', progress_percent: 100 });
    expect(Number(runRow?.total_trades)).toBeGreaterThan(0);

    const seriesCount = (
      await pool.query<Record<string, unknown>>(
        'SELECT COUNT(*)::int AS count FROM backtest_run_series WHERE run_id = $1',
        [payload.runId],
      )
    ).rows[0]?.count;

    expect(seriesCount).toBe(1);

    await vi.waitFor(() => {
      expect(received).toContainEqual(
        expect.objectContaining({ type: 'completed', runId: payload.runId }),
      );
    });
  }, 20_000);
});
