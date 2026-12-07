// Checks Task 32 job persistence, snapshot isolation, cancellation, and orphan recovery.
// Uses a separate PostgreSQL worker-test database built from the API SQL migrations.
// The full execution uses a real worker thread and an injected synthetic candle source.
// Cancellation tests control the thread result through the injected runner boundary.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/backtest-worker.test.ts.
// Expected results: implementation/plan/task-32-worker-backtest-job-and-sweeper.md and ADR-018.
// Faults in the candle source and controlled thread result made the execution and cancellation tests fail.
// Product mutations broke transactions, monotonic progress, snapshot rules, cancellation, and orphan recovery.
// A UTC+7 DATE parser reproduced the calendar shift when SQL date formatting was removed.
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
import { createOrphanRunSweeper } from '../src/services/orphan-run-sweeper';
import { createWorkerProgressBus } from '../src/services/worker-progress-bus';
import {
  startBacktestThread,
  type BacktestThreadOutcome,
} from '../src/services/backtest-thread-runner';

const envFile = new URL('../../../.env', import.meta.url);

if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) throw new Error('DATABASE_URL is absent.');
const adminUrl = new URL(databaseUrl);
const testUrl = new URL(databaseUrl);

testUrl.pathname = `${adminUrl.pathname}_worker_test`;
const databaseName = testUrl.pathname.slice(1);
const pool = new pg.Pool({ connectionString: testUrl.toString() });
const logger = pino({ level: 'silent' });
const repository = createWorkerBacktestRepository(pool);
const fixtureUsers = new Set<string>();
const now = new Date('2026-02-03T00:00:00.000Z');
let bus: ReturnType<typeof createWorkerProgressBus>;
const definition: ExecutableStrategyDefinition = {
  kind: 'ma_crossover',
  maType: 'ema',
  fastPeriod: 5,
  slowPeriod: 15,
  signalMode: 'crossover',
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 5,
};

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
  vi.useRealTimers();
});
afterAll(async () => {
  await pool.end();
});

async function running(strategyId: string | null = null, userId = randomUUID()) {
  fixtureUsers.add(userId);
  await pool.query<Record<string, unknown>>(
    'INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2) ON CONFLICT DO NOTHING',
    [userId, `${userId}@example.test`],
  );
  const id = randomUUID();

  await pool.query<Record<string, unknown>>(
    `INSERT INTO backtest_runs
    (id, user_id, run_number, origin, status, progress_percent, strategy_id, strategy_origin,
     strategy_name_snapshot, strategy_version_snapshot, strategy_kind_snapshot, rules_snapshot,
     executable_definition_snapshot, engine_version, pair, timeframe, from_date, to_date,
     capital_usd, fee_percent, slippage_bps, started_at, last_heartbeat_at)
    VALUES ($1, $2, (SELECT COALESCE(MAX(run_number), 0) + 1 FROM backtest_runs WHERE user_id = $2),
     'manual', 'running', 0, $3, 'unsaved', 'Snapshot', '1.0.0', 'strategy', '["Immutable rules"]',
     $4::jsonb, '1.0.0', 'BTCUSDT', '1h', '2026-01-01', '2026-01-02', 10000, 0.1, 5, $5, $5)`,
    [id, userId, strategyId, JSON.stringify(definition), now],
  );

  return { runId: id, userId, origin: 'manual' as const, enqueuedAt: now.toISOString() };
}

async function events() {
  bus = createWorkerProgressBus({ connectionString: testUrl.toString(), logger });
  const received: BacktestBusEvent[] = [];

  await bus.subscribe((event) => {
    received.push(event);
  });

  return received;
}

function candles(startTimeMs: number): EngineCandle[] {
  return Array.from({ length: 80 }, (_, index) => {
    const price = 100 + Math.sin(index / 4) * 8;

    return {
      openTime: startTimeMs + index * 3_600_000,
      open: price,
      close: price,
      high: price + 1,
      low: price - 1,
      volume: 10,
      isClosed: true,
    };
  });
}

describe('Backtest worker', () => {
  it('preserves calendar dates in snapshots, run reads, and orphan reads', async () => {
    await events();
    const payload = await running();
    const localPool = new pg.Pool({
      connectionString: testUrl.toString(),
      types: {
        getTypeParser(oid) {
          return oid === pg.types.builtins.DATE
            ? (value: string) => new Date(`${value}T00:00:00+07:00`)
            : (pg.types.getTypeParser(oid, 'text') as (value: string) => unknown);
        },
      },
    });

    try {
      const localRepository = createWorkerBacktestRepository(localPool);
      const snapshot = await localRepository.loadRunningSnapshot(payload.runId, payload.userId);
      const run = await localRepository.loadRun(payload.runId);
      const orphans = await localRepository.findOrphanedRunningRuns(
        new Date('2026-02-04T00:00:00Z'),
        new Date('2026-02-04T00:00:00Z'),
      );

      for (const stored of [snapshot?.run, run, orphans[0]?.run]) {
        expect(stored?.from).toBe('2026-01-01');
        expect(stored?.to).toBe('2026-01-02');
      }
    } finally {
      await localPool.end();
    }
  });

  it('preserves a run whose heartbeat refreshes during an orphan check', async () => {
    await events();
    const payload = await running();

    await pool.query(
      'UPDATE backtest_runs SET started_at = $2, last_heartbeat_at = $2 WHERE id = $1',
      [payload.runId, new Date(now.getTime() - 120_000)],
    );
    const sweeper = createOrphanRunSweeper({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      async hasActiveQueueJob() {
        await repository.updateProgressAndHeartbeat(payload.runId, 50, now);

        return true;
      },
    });

    expect(await sweeper.sweepOnce()).toBe(0);
    expect((await repository.loadRun(payload.runId))?.status).toBe('running');
  });

  it('rolls back trades and completion when writing series fails', async () => {
    const received = await events();
    const payload = await running();

    await pool.query(
      `INSERT INTO backtest_run_series
      (run_id, equity_curve_json, assumptions_json, support_level, resistance_level)
      VALUES ($1, '[]', '[]', 100, 100)`,
      [payload.runId],
    );
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      candleSource: { fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(candles(startTimeMs)) },
      threadRunner: startBacktestThread,
    });

    await handler(payload);
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT status, failure_code FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0],
    ).toEqual({ status: 'failed', failure_code: 'WORKER_ERROR' });
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT COUNT(*)::int AS count FROM backtest_trades WHERE run_id = $1',
          [payload.runId],
        )
      ).rows[0]?.count,
    ).toBe(0);
    await vi.waitFor(() => {
      expect(received).toContainEqual(
        expect.objectContaining({ type: 'failed', runId: payload.runId }),
      );
    });
    expect(received.some((event) => event.type === 'completed')).toBe(false);
  }, 20_000);

  it('throttles monotonic progress and cancels through database polling when no cancel event arrives', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const received = await events();
    const payload = await running();
    let time = now.getTime();
    let report = (_percent: number) => {};
    let started = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish = (_outcome: BacktestThreadOutcome) => {};
    const result = new Promise<BacktestThreadOutcome>((resolve) => {
      finish = resolve;
    });
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => new Date(time),
      candleSource: { fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(candles(startTimeMs)) },
      threadRunner(params) {
        report = params.onProgress;
        started();

        return {
          result,
          requestCancel() {
            finish({ status: 'cancelled', forced: false, workerThreadMs: 3000 });
          },
        };
      },
    });
    const executing = handler(payload);

    await ready;
    report(10);
    report(20);
    report(30);
    time += 999;
    await vi.advanceTimersByTimeAsync(999);
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT progress_percent FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0]?.progress_percent,
    ).toBe(0);
    time += 1;
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => {
      expect(received.filter((event) => event.type === 'progress')).toEqual([
        expect.objectContaining({ progressPercent: 30 }),
      ]);
    });
    report(60);
    report(5);
    time += 1000;
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => {
      expect(received.filter((event) => event.type === 'progress')).toEqual([
        expect.objectContaining({ progressPercent: 30 }),
        expect.objectContaining({ progressPercent: 60 }),
      ]);
    });
    await repository.updateProgressAndHeartbeat(payload.runId, 20, new Date(time));
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT progress_percent FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0]?.progress_percent,
    ).toBe(60);
    await pool.query('UPDATE backtest_runs SET cancel_requested_at = $2 WHERE id = $1', [
      payload.runId,
      new Date(time),
    ]);
    time += 1000;
    await vi.advanceTimersByTimeAsync(1000);
    await executing;
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT status FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0]?.status,
    ).toBe('cancelled');
    expect(
      await repository.commitFailed(
        payload.runId,
        'LATE_FAILURE',
        'The failure arrived after cancellation.',
        new Date(time),
      ),
    ).toBe(false);
    expect(received.some((event) => event.type === 'cancel_requested')).toBe(false);
  });

  it('preserves a healthy active run and fails stale or overlong active runs', async () => {
    await events();
    const healthy = await running();
    const stale = await running();
    const overlong = await running();
    const queued = await running();

    await pool.query(
      'UPDATE backtest_runs SET started_at = $2, last_heartbeat_at = NULL WHERE id = $1',
      [queued.runId, new Date(now.getTime() - 120_000)],
    );
    await pool.query('UPDATE backtest_runs SET started_at = $2 WHERE id = ANY($1::uuid[])', [
      [healthy.runId, stale.runId],
      new Date(now.getTime() - 120_000),
    ]);
    await pool.query('UPDATE backtest_runs SET last_heartbeat_at = $2 WHERE id = $1', [
      stale.runId,
      new Date(now.getTime() - 120_000),
    ]);
    await pool.query('UPDATE backtest_runs SET started_at = $2 WHERE id = $1', [
      overlong.runId,
      new Date(now.getTime() - 660_000),
    ]);
    const sweeper = createOrphanRunSweeper({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      hasActiveQueueJob: () => Promise.resolve(true),
    });

    expect(await sweeper.sweepOnce()).toBe(2);
    expect((await repository.loadRun(healthy.runId))?.status).toBe('running');
    expect((await repository.loadRun(queued.runId))?.status).toBe('running');
    expect((await repository.loadRun(stale.runId))?.status).toBe('failed');
    expect((await repository.loadRun(overlong.runId))?.status).toBe('failed');
  });

  it('commits trades and series before publishing completed', async () => {
    const received = await events();
    const payload = await running();
    const publications: Record<string, unknown>[] = [];
    const handle = createBacktestJobHandler({
      repository,
      progressBus: {
        ...bus,
        async publish(event) {
          if (event.type === 'completed') {
            const observed = await pool.query<Record<string, unknown>>(
              `SELECT status,
              (SELECT COUNT(*)::int FROM backtest_trades WHERE run_id = $1) AS trades,
              (SELECT COUNT(*)::int FROM backtest_run_series WHERE run_id = $1) AS series
              FROM backtest_runs WHERE id = $1`,
              [payload.runId],
            );

            if (observed.rows[0]) publications.push(observed.rows[0]);
          }
          await bus.publish(event);
        },
      },
      logger,
      now: () => now,
      candleSource: { fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(candles(startTimeMs)) },
      threadRunner: startBacktestThread,
    });

    await handle(payload);
    const result = await pool.query<Record<string, unknown>>(
      'SELECT status, total_trades, progress_percent FROM backtest_runs WHERE id = $1',
      [payload.runId],
    );

    expect(result.rows[0]).toMatchObject({ status: 'completed', progress_percent: 100 });
    const trades = await pool.query<Record<string, unknown>>(
      'SELECT COUNT(*)::int AS count FROM backtest_trades WHERE run_id = $1',
      [payload.runId],
    );

    expect(trades.rows[0]?.count).toBeGreaterThan(0);
    expect(trades.rows[0]?.count).toBe(result.rows[0]?.total_trades);
    expect(publications).toEqual([
      { status: 'completed', trades: result.rows[0]?.total_trades, series: 1 },
    ]);
    const series = await pool.query<Record<string, unknown>>(
      'SELECT equity_curve_json, price_series_json FROM backtest_run_series WHERE run_id = $1',
      [payload.runId],
    );

    expect(series.rows).toHaveLength(1);
    const curve = series.rows[0]?.equity_curve_json;

    expect(Array.isArray(curve) && curve.length > 1).toBe(true);
    expect(series.rows[0]?.price_series_json).toEqual(
      expect.arrayContaining([expect.objectContaining({ timeSec: 1767225600, volume: 10 })]),
    );
    await vi.waitFor(() => {
      expect(received).toContainEqual(
        expect.objectContaining({ type: 'completed', runId: payload.runId }),
      );
    });
    expect(await repository.commitCancelled(payload.runId, now)).toBe(false);
    await bus.publish({
      type: 'cancel_requested',
      runId: payload.runId,
      userId: payload.userId,
      requestedAt: now.toISOString(),
    });
    await handle(payload);
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT status FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0]?.status,
    ).toBe('completed');
  }, 20_000);

  it('executes the snapshot after the library definition changes and its row is deleted', async () => {
    await events();
    const userId = randomUUID();

    await pool.query<Record<string, unknown>>(
      'INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2)',
      [userId, `${userId}@example.test`],
    );
    const strategyId = randomUUID();

    await pool.query<Record<string, unknown>>(
      `INSERT INTO strategies (id, user_id, name, kind, source, tags, current_version, revision)
      VALUES ($1, $2, 'Original', 'strategy', 'template', '[]', '1.0.0', 1)`,
      [strategyId, userId],
    );
    await pool.query<Record<string, unknown>>(
      `INSERT INTO strategy_versions (strategy_id, version, rules_json, executable_definition_json)
      VALUES ($1, '1.0.0', '["Original rules"]', $2::jsonb)`,
      [strategyId, JSON.stringify(definition)],
    );
    const payload = await running(strategyId, userId);
    let executed: ExecutableStrategyDefinition | undefined;
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      candleSource: {
        async fetchKlineBatch({ startTimeMs }) {
          await pool.query<Record<string, unknown>>(
            'UPDATE strategy_versions SET executable_definition_json = $2::jsonb WHERE strategy_id = $1',
            [strategyId, JSON.stringify({ ...definition, fastPeriod: 10 })],
          );
          await pool.query<Record<string, unknown>>('DELETE FROM strategies WHERE id = $1', [
            strategyId,
          ]);

          return candles(startTimeMs);
        },
      },
      threadRunner(params) {
        executed = params.definition;

        return startBacktestThread(params);
      },
    });

    await handler(payload);
    expect(executed).toEqual({
      kind: 'ma_crossover',
      maType: 'ema',
      fastPeriod: 5,
      slowPeriod: 15,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 5,
    });
    const result = await pool.query<Record<string, unknown>>(
      'SELECT status, strategy_id, rules_snapshot FROM backtest_runs WHERE id = $1',
      [payload.runId],
    );

    expect(result.rows[0]).toEqual({
      status: 'completed',
      strategy_id: null,
      rules_snapshot: ['Immutable rules'],
    });
  }, 20_000);

  it('commits cancellation once after a cancel event during thread execution', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const received = await events();
    const payload = await running();
    let started = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish = (_outcome: BacktestThreadOutcome) => {};
    const outcome = new Promise<BacktestThreadOutcome>((resolve) => {
      finish = resolve;
    });
    const handler = createBacktestJobHandler({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      candleSource: { fetchKlineBatch: ({ startTimeMs }) => Promise.resolve(candles(startTimeMs)) },
      threadRunner() {
        started();

        return {
          result: outcome,
          requestCancel() {
            finish({ status: 'cancelled', forced: false, workerThreadMs: 10 });
          },
        };
      },
    });
    const executing = handler(payload);

    await ready;
    await pool.query<Record<string, unknown>>(
      'UPDATE backtest_runs SET cancel_requested_at = $2 WHERE id = $1',
      [payload.runId, now],
    );
    await bus.publish({
      type: 'cancel_requested',
      runId: payload.runId,
      userId: payload.userId,
      requestedAt: now.toISOString(),
    });
    await executing;
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT status FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0]?.status,
    ).toBe('cancelled');
    expect(await repository.commitCancelled(payload.runId, now)).toBe(false);
    await vi.waitFor(() => {
      expect(received.filter((event) => event.type === 'cancelled')).toHaveLength(1);
    });
  });

  it('fails orphaned runs and releases the manual-run lock', async () => {
    const received = await events();
    const payload = await running();

    await pool.query<Record<string, unknown>>(
      'UPDATE backtest_runs SET last_heartbeat_at = $2, started_at = $2 WHERE id = $1',
      [payload.runId, new Date(now.getTime() - 120_000)],
    );
    const sweeper = createOrphanRunSweeper({
      repository,
      progressBus: bus,
      logger,
      now: () => now,
      hasActiveQueueJob: () => Promise.resolve(false),
    });

    expect(await sweeper.sweepOnce()).toBe(1);
    expect(
      (
        await pool.query<Record<string, unknown>>(
          'SELECT status, failure_code FROM backtest_runs WHERE id = $1',
          [payload.runId],
        )
      ).rows[0],
    ).toEqual({ status: 'failed', failure_code: 'WORKER_CRASHED' });
    await vi.waitFor(() => {
      expect(received).toContainEqual(
        expect.objectContaining({ type: 'failed', runId: payload.runId }),
      );
    });
    const next = await running(null, payload.userId);

    expect(await repository.loadRunningSnapshot(next.runId, next.userId)).not.toBeNull();
    expect(await repository.loadRunningSnapshot(next.runId, 'different-user')).toBeNull();
  });
});
