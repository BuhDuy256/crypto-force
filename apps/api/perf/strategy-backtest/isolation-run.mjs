import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, freemem, hostname, platform, release, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashPassword } from 'better-auth/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import WebSocket from 'ws';
import { percentiles } from '../market-data/aggregate.mjs';
import { buildWorkerFetchPreloadUrl, startKlineStub } from './kline-stub.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, '../../../..');
const privateCache = resolve(root, 'node_modules/.cache/strategy-backtest-perf');
const credentialsPath = resolve(privateCache, 'credentials.json');
const validationSummaryPath = resolve(privateCache, 'validation-summary.json');
const evidenceDirectory = resolve(root, 'docs/testing/evidence/strategy-backtest/api-isolation-v1');
const migrationsFolder = resolve(root, 'apps/api/drizzle');
const apiEntry = resolve(root, 'apps/api/dist/index.js');
const workerEntry = resolve(root, 'apps/worker/dist/index.js');
const eventLoopProbePath = resolve(directory, 'api-event-loop-probe.mjs');
const monitorScript = resolve(directory, '../market-data/monitor.ps1');

const API_PORT = 3097;
const KLINE_STUB_PORT = 3098;
const API_ORIGIN = `http://127.0.0.1:${String(API_PORT)}`;
const API_WS_URL = `ws://127.0.0.1:${String(API_PORT)}/api/backtests/ws`;
const BENCHMARK_PASSWORD = 'bt-isolation-perf-password-2026';
const BETTER_AUTH_SECRET = 'strategy-backtest-perf-local-secret-at-least-32-chars';
const JOB_USER_COUNT = 8;
const API_USER_COUNT = 10;
const BASELINE_DURATION_MS = 10_000;
const FULL_RUN_FROM = '2025-01-01';
const FULL_RUN_TO = '2025-03-11';
const FULL_RUN_EXPECTED_CANDLES = 100_800;
const SMOKE_RUN_FROM = '2025-01-01';
const SMOKE_RUN_TO = '2025-01-02';
const SMOKE_RUN_EXPECTED_CANDLES = 2_880;
const FAULT_RUN_FROM = '2025-01-01';
const FAULT_RUN_TO = '2025-01-10';
const JOB_WAIT_TIMEOUT_MS = 120_000;
const API_CLIENT_THINK_TIME_MS = 200;
const SATURATION_CPU_PERCENT = 80;

const QA19_MAX_HTTP_P95_MS = 500;
const QA19_MAX_EVENT_LOOP_P95_MS = 50;
const QA19_MAX_WALL_TIME_MS = 15_000;

const AGGREGATED_METRIC_KEYS = [
  'baselineHttpP50Ms',
  'baselineHttpP95Ms',
  'baselineHttpP99Ms',
  'baselineEventLoopLagP95Ms',
  'apiHttpP50Ms',
  'apiHttpP95Ms',
  'apiHttpP99Ms',
  'apiEventLoopLagP50Ms',
  'apiEventLoopLagP95Ms',
  'apiEventLoopLagP99Ms',
  'wallTimeMs',
  'wsProgressLagP95Ms',
  'apiCpuPercent',
  'workerCpuPercent',
  'driverCpuPercent',
];

const CONCURRENT_JOB_SPECS = [
  {
    slot: 1,
    pair: 'BTCUSDT',
    strategyName: 'Perf Job 01 MA SMA',
    rules: ['LONG when SMA(20) crosses above SMA(50)', 'SHORT when SMA(20) crosses below SMA(50)'],
    definition: {
      kind: 'ma_crossover',
      maType: 'sma',
      fastPeriod: 20,
      slowPeriod: 50,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 2,
    pair: 'ETHUSDT',
    strategyName: 'Perf Job 02 MA EMA',
    rules: ['LONG when EMA(12) crosses above EMA(26)', 'SHORT when EMA(12) crosses below EMA(26)'],
    definition: {
      kind: 'ma_crossover',
      maType: 'ema',
      fastPeriod: 12,
      slowPeriod: 26,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 3,
    pair: 'SOLUSDT',
    strategyName: 'Perf Job 03 RSI',
    rules: ['LONG when RSI(14) < 30', 'SHORT when RSI(14) > 70'],
    definition: {
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 4,
    pair: 'BTCUSDT',
    strategyName: 'Perf Job 04 Bollinger',
    rules: ['LONG at lower Bollinger(20, 2)', 'SHORT at upper Bollinger(20, 2)'],
    definition: {
      kind: 'bollinger_bands',
      period: 20,
      stdDevMultiplier: 2,
      mode: 'reversion',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 5,
    pair: 'ETHUSDT',
    strategyName: 'Perf Job 05 Support Resistance',
    rules: ['LONG near 20-bar support', 'SHORT near 20-bar resistance'],
    definition: {
      kind: 'support_resistance',
      lookback: 20,
      tolerancePercent: 0.5,
      mode: 'reversion',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 6,
    pair: 'SOLUSDT',
    strategyName: 'Perf Job 06 MACD',
    rules: ['LONG when MACD(12, 26, 9) crosses above signal'],
    definition: {
      kind: 'macd',
      fastPeriod: 12,
      slowPeriod: 26,
      signalPeriod: 9,
      signalMode: 'crossover',
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 7,
    pair: 'BTCUSDT',
    strategyName: 'Perf Job 07 Composite 3-Block',
    rules: ['Weighted composite: MA + RSI + Bollinger'],
    definition: {
      kind: 'composite',
      voteMethod: 'weighted',
      blocks: [
        {
          kind: 'ma_crossover',
          maType: 'sma',
          fastPeriod: 20,
          slowPeriod: 50,
          signalMode: 'crossover',
          allowShort: true,
          stopLossPercent: 2,
          takeProfitPercent: 4,
        },
        {
          kind: 'rsi',
          period: 14,
          oversold: 30,
          overbought: 70,
          allowShort: true,
          stopLossPercent: 2,
          takeProfitPercent: 4,
        },
        {
          kind: 'bollinger_bands',
          period: 20,
          stdDevMultiplier: 2,
          mode: 'reversion',
          allowShort: true,
          stopLossPercent: 2,
          takeProfitPercent: 4,
        },
      ],
      weights: [0.4, 0.3, 0.3],
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
  {
    slot: 8,
    pair: 'ETHUSDT',
    strategyName: 'Perf Job 08 Rule Set',
    rules: ['LONG when close > EMA(50) and (RSI(14) < 35 or close <= lower BB(20,2))'],
    definition: {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'price_ma', maType: 'ema', period: 50, operator: 'above' },
          {
            op: 'or',
            conditions: [
              { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 35 },
              {
                kind: 'bollinger_band',
                period: 20,
                stdDevMultiplier: 2,
                band: 'lower',
                operator: 'below_or_equal',
              },
            ],
          },
        ],
      },
      entryShort: null,
      exitLong: {
        op: 'or',
        conditions: [
          { kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 65 },
          {
            kind: 'bollinger_band',
            period: 20,
            stdDevMultiplier: 2,
            band: 'upper',
            operator: 'above_or_equal',
          },
        ],
      },
      exitShort: null,
      allowShort: false,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
  },
];

function round2(value) {
  return Math.round(value * 100) / 100;
}

function medianOf(sortedValues) {
  if (sortedValues.length === 0) return null;
  const middle = Math.floor(sortedValues.length / 2);
  return sortedValues.length % 2 === 0
    ? round2((sortedValues[middle - 1] + sortedValues[middle]) / 2)
    : sortedValues[middle];
}

function metricStats(values) {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return {
    median: medianOf(clean),
    min: clean.at(0) ?? null,
    max: clean.at(-1) ?? null,
  };
}

function parseJsonLines(lines) {
  const parsed = [];
  for (const line of lines) {
    if (typeof line !== 'string') continue;
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const value = JSON.parse(trimmed);
      if (value !== null && typeof value === 'object') parsed.push(value);
    } catch {
      // Skip non-JSON lines.
    }
  }
  return parsed;
}

export function summarizeEventLoopWindow(samples, startMs, endMs) {
  const list = Array.isArray(samples) ? samples : [];
  const filtered = list.filter(
    (sample) =>
      sample !== null &&
      typeof sample === 'object' &&
      Number.isFinite(sample.tsMs) &&
      sample.tsMs >= startMs &&
      sample.tsMs <= endMs,
  );
  if (filtered.length === 0) {
    return {
      sampleCount: 0,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      maxMs: null,
      heapUsedMaxMb: null,
      rssMaxMb: null,
    };
  }

  const p50Values = filtered.map((s) => s.p50Ms).filter(Number.isFinite);
  const p95Values = filtered.map((s) => s.p95Ms).filter(Number.isFinite);
  const p99Values = filtered.map((s) => s.p99Ms).filter(Number.isFinite);
  const maxValues = filtered.map((s) => s.maxMs).filter(Number.isFinite);
  const heapValues = filtered.map((s) => s.heapUsedMb).filter(Number.isFinite);
  const rssValues = filtered.map((s) => s.rssMb).filter(Number.isFinite);

  return {
    sampleCount: filtered.length,
    p50Ms: percentiles(p50Values).p50,
    p95Ms: percentiles(p95Values).p95,
    p99Ms: percentiles(p99Values).p99,
    maxMs: maxValues.length > 0 ? Math.max(...maxValues) : null,
    heapUsedMaxMb: heapValues.length > 0 ? Math.max(...heapValues) : null,
    rssMaxMb: rssValues.length > 0 ? Math.max(...rssValues) : null,
  };
}

export function reconcileConcurrentJobs({ submitted, completed, expectedCandleCount }) {
  const submittedList = Array.isArray(submitted) ? submitted : [];
  const completedList = Array.isArray(completed) ? completed : [];
  const completedById = new Map(completedList.map((item) => [item.runId, item]));
  const submittedIds = new Set(submittedList.map((item) => item.runId));

  let completedJobs = 0;
  let failedJobs = 0;
  let mismatchedJobs = 0;
  const mismatches = [];

  for (const expected of submittedList) {
    const actual = completedById.get(expected.runId);
    if (!actual || actual.status !== 'completed') {
      failedJobs += 1;
      mismatches.push({
        runId: expected.runId,
        reason: actual ? `status=${actual.status}` : 'missing_completed_record',
      });
      continue;
    }

    const wrongCandles = actual.candleCount !== expectedCandleCount;
    const wrongStrategy = actual.strategyName !== expected.strategyName;
    const wrongOwner =
      actual.userId !== undefined &&
      expected.userId !== undefined &&
      actual.userId !== expected.userId;

    if (wrongCandles || wrongStrategy || wrongOwner) {
      mismatchedJobs += 1;
      mismatches.push({
        runId: expected.runId,
        expectedCandleCount,
        actualCandleCount: actual.candleCount,
        expectedStrategyName: expected.strategyName,
        actualStrategyName: actual.strategyName,
        expectedUserId: expected.userId,
        actualUserId: actual.userId,
      });
      continue;
    }

    completedJobs += 1;
  }

  for (const actual of completedList) {
    if (!submittedIds.has(actual.runId)) {
      mismatchedJobs += 1;
      mismatches.push({ runId: actual.runId, reason: 'unexpected_run_id' });
    }
  }

  const passed =
    submittedList.length > 0 &&
    failedJobs === 0 &&
    mismatchedJobs === 0 &&
    completedJobs === submittedList.length;

  return {
    passed,
    expectedJobs: submittedList.length,
    completedJobs,
    failedJobs,
    mismatchedJobs,
    expectedCandleCount,
    mismatches,
  };
}

export function aggregateIsolationRuns(runSummaries) {
  const runs = Array.isArray(runSummaries) ? runSummaries : [];
  const metrics = {};
  for (const key of AGGREGATED_METRIC_KEYS) {
    metrics[key] = metricStats(runs.map((run) => run[key]));
  }

  const qa19Passed =
    runs.length > 0 &&
    runs.every(
      (run) =>
        Number.isFinite(run.apiHttpP95Ms) &&
        run.apiHttpP95Ms < QA19_MAX_HTTP_P95_MS &&
        Number.isFinite(run.apiEventLoopLagP95Ms) &&
        run.apiEventLoopLagP95Ms < QA19_MAX_EVENT_LOOP_P95_MS &&
        Number.isFinite(run.wallTimeMs) &&
        run.wallTimeMs <= QA19_MAX_WALL_TIME_MS &&
        run.failedJobs === 0 &&
        run.mismatchedJobs === 0 &&
        (run.apiHttpError5xxCount ?? 0) === 0,
    );

  const qa07Passed = runs.length > 0 && runs.every((run) => run.qa07Passed === true);

  return {
    runCount: runs.length,
    metrics,
    qa19Passed,
    qa07Passed,
    allPassed: qa19Passed && qa07Passed,
    runs,
  };
}

function summarizeProcessSamples(samples, logicalCores) {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      elapsedSeconds: 0,
      cpuSecondsDelta: 0,
      avgCpuPercentOfOneCore: 0,
      avgCpuPercentOfHost: 0,
      maxWorkingSetMb: 0,
      avgWorkingSetMb: 0,
    };
  }
  const ordered = [...samples].sort((a, b) => a.timestamp - b.timestamp);
  const first = ordered[0];
  const last = ordered.at(-1);
  const elapsedSeconds = (last.timestamp - first.timestamp) / 1000;
  const cpuSecondsDelta = Math.max(0, last.cpuSeconds - first.cpuSeconds);
  const avgCpuPercentOfOneCore =
    elapsedSeconds > 0 ? round2((cpuSecondsDelta / elapsedSeconds) * 100) : 0;
  const workingSetMb = ordered.map((sample) => sample.workingSetBytes / (1024 * 1024));
  const workingSetTotal = workingSetMb.reduce((total, value) => total + value, 0);
  return {
    sampleCount: ordered.length,
    elapsedSeconds: round2(elapsedSeconds),
    cpuSecondsDelta: round2(cpuSecondsDelta),
    avgCpuPercentOfOneCore,
    avgCpuPercentOfHost: round2(avgCpuPercentOfOneCore / logicalCores),
    maxWorkingSetMb: round2(Math.max(...workingSetMb)),
    avgWorkingSetMb: round2(workingSetTotal / workingSetMb.length),
  };
}

function summarizeMonitor(jsonlLines, logicalCores = cpus().length) {
  const byProcess = new Map();
  for (const sample of parseJsonLines(jsonlLines)) {
    if (typeof sample.process !== 'string') continue;
    if (!Number.isFinite(sample.cpuSeconds) || !Number.isFinite(sample.workingSetBytes)) continue;
    const timestamp = Date.parse(sample.utc);
    if (!Number.isFinite(timestamp)) continue;
    const entries = byProcess.get(sample.process) ?? [];
    entries.push({
      timestamp,
      cpuSeconds: sample.cpuSeconds,
      workingSetBytes: sample.workingSetBytes,
    });
    byProcess.set(sample.process, entries);
  }
  const api = summarizeProcessSamples(byProcess.get('api') ?? [], logicalCores);
  const worker = summarizeProcessSamples(byProcess.get('worker') ?? [], logicalCores);
  const driver = summarizeProcessSamples(byProcess.get('driver') ?? [], logicalCores);
  return {
    logicalCores,
    api,
    worker,
    driver,
    driverSaturated: driver.avgCpuPercentOfHost > SATURATION_CPU_PERCENT,
  };
}

function loadEnv() {
  const envPath = resolve(root, '.env');
  if (!existsSync(envPath)) throw new Error('A .env file is required at the repository root.');
  process.loadEnvFile(envPath);
}

function targetDatabase() {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL is missing. Copy .env.example to .env.');
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, '')}_backtest_perf`;
  const name = url.pathname.slice(1);
  if (!name.endsWith('_backtest_perf')) throw new Error('The benchmark database name is invalid.');
  return { url, name, adminUrl: base };
}

async function ensureDatabase({ adminUrl, name }) {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (existing.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
    }
  } finally {
    await admin.end();
  }
}

async function clearRunTables(connectionString) {
  const pool = new pg.Pool({ connectionString });
  try {
    await pool.query('DELETE FROM "backtest_trades"');
    await pool.query('DELETE FROM "backtest_run_series"');
    await pool.query('DELETE FROM "backtest_runs"');
    await pool.query('DELETE FROM "strategies"');
    await pool.query('DELETE FROM "session"');
    await pool.query('DELETE FROM "rate_limit"');
    const pgbossSchema = await pool.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = 'pgboss' AND table_name = 'job'",
    );
    if (pgbossSchema.rowCount > 0) {
      await pool.query('DELETE FROM pgboss.job');
    }
  } finally {
    await pool.end();
  }
}

async function queryPostgresVersion(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query('SHOW server_version');
    return result.rows[0]?.server_version ?? null;
  } finally {
    await client.end();
  }
}

async function upsertUser(pool, { userId, name, email, passwordHash }) {
  await pool.query(
    `INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, $2, $3, true)
     ON CONFLICT (email) DO UPDATE
     SET name = EXCLUDED.name, email_verified = true, updated_at = now()`,
    [userId, name, email],
  );
  const stored = await pool.query('SELECT id FROM "user" WHERE email = $1', [email]);
  const storedUserId = stored.rows[0].id;
  await pool.query(
    `INSERT INTO "account" (id, account_id, provider_id, user_id, password)
     VALUES ($1, $2, 'credential', $3, $4)
     ON CONFLICT (id) DO UPDATE
     SET account_id = EXCLUDED.account_id, provider_id = EXCLUDED.provider_id,
         user_id = EXCLUDED.user_id, password = EXCLUDED.password, updated_at = now()`,
    [`${userId}-account`, storedUserId, storedUserId, passwordHash],
  );
  return { userId: storedUserId, email, password: BENCHMARK_PASSWORD };
}

async function seed() {
  loadEnv();
  const target = targetDatabase();
  await ensureDatabase(target);
  const pool = new pg.Pool({ connectionString: target.url.toString() });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder });
    const passwordHash = await hashPassword(BENCHMARK_PASSWORD);
    const jobUsers = [];
    for (let index = 1; index <= JOB_USER_COUNT; index += 1) {
      const suffix = String(index).padStart(2, '0');
      jobUsers.push(
        await upsertUser(pool, {
          userId: `bt-perf-job-${suffix}`,
          name: `Backtest Perf Job ${suffix}`,
          email: `bt-perf-job-${suffix}@example.test`,
          passwordHash,
        }),
      );
    }
    const apiUsers = [];
    for (let index = 1; index <= API_USER_COUNT; index += 1) {
      const suffix = String(index).padStart(2, '0');
      apiUsers.push(
        await upsertUser(pool, {
          userId: `bt-perf-api-${suffix}`,
          name: `Backtest Perf API ${suffix}`,
          email: `bt-perf-api-${suffix}@example.test`,
          passwordHash,
        }),
      );
    }
    mkdirSync(privateCache, { recursive: true });
    writeFileSync(credentialsPath, JSON.stringify({ jobUsers, apiUsers }, null, 2));
    console.log(
      JSON.stringify(
        {
          database: target.name,
          jobUsers: jobUsers.length,
          apiUsers: apiUsers.length,
          credentialsPath,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

function apiEnvironment(databaseUrl, eventLoopLogPath) {
  const env = { ...process.env };
  delete env.GOOGLE_CLIENT_ID;
  delete env.GOOGLE_CLIENT_SECRET;
  return {
    ...env,
    NODE_ENV: 'production',
    LOG_LEVEL: 'info',
    API_PORT: String(API_PORT),
    BETTER_AUTH_URL: API_ORIGIN,
    BETTER_AUTH_SECRET: BETTER_AUTH_SECRET,
    RESEND_API_KEY: 're_perf_dummy_unused_in_backtest_isolation',
    EMAIL_FROM: 'Crypto Force Perf <perf@example.test>',
    RIVER_API_KEY: 'river_perf_dummy_unused_in_backtest_isolation',
    DATABASE_URL: databaseUrl,
    DATABASE_POOL_MAX: '20',
    WS_MAX_CONNECTIONS_PER_USER: '4',
    WS_BACKTEST_MAX_CONNECTIONS_PER_USER: '4',
    PERF_EVENT_LOOP_LOG_PATH: eventLoopLogPath,
  };
}

function workerEnvironment(databaseUrl) {
  return {
    ...process.env,
    NODE_ENV: 'production',
    LOG_LEVEL: 'info',
    DATABASE_URL: databaseUrl,
    BACKTEST_WORKER_CONCURRENCY: '8',
    DATABASE_POOL_MAX: '20',
  };
}

function captureLines(child, sink) {
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    createInterface({ input: stream }).on('line', (line) => sink.push(line));
  }
}

function startMonitor({ pid, outputPath, processName }) {
  return spawn(
    'powershell',
    [
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      monitorScript,
      '-TargetProcessId',
      String(pid),
      '-OutputPath',
      outputPath,
      '-ProcessName',
      processName,
    ],
    { stdio: 'ignore', windowsHide: true },
  );
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  const exited = await Promise.race([
    once(child, 'exit').then(() => true),
    delay(5000).then(() => false),
  ]);
  if (!exited) child.kill('SIGKILL');
}

function logTail(lines) {
  const tail = lines.slice(-8).join('\n');
  return tail ? `\nLast output:\n${tail}` : '';
}

async function waitForApiHealth(child, timeoutMs, logLines) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `The API exited before becoming healthy (code ${child.exitCode}).${logTail(logLines)}`,
      );
    }
    try {
      const response = await fetch(`${API_ORIGIN}/api/health`);
      if (response.status === 200) {
        await response.arrayBuffer();
        return;
      }
    } catch {
      // Retry until healthy.
    }
    await delay(200);
  }
  throw new Error(
    `The API did not become healthy on 127.0.0.1:${String(API_PORT)}.${logTail(logLines)}`,
  );
}

async function waitForWorkerReady(child, timeoutMs, logLines) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `The Worker exited before starting (code ${child.exitCode}).${logTail(logLines)}`,
      );
    }
    if (logLines.some((line) => line.includes('The worker started.'))) {
      return;
    }
    await delay(200);
  }
  throw new Error(
    `The Worker did not report readiness within ${timeoutMs} ms.${logTail(logLines)}`,
  );
}

function extractCookieHeader(response) {
  const setCookies = response.headers.getSetCookie?.() ?? [];
  const pairs = setCookies
    .map((entry) => entry.split(';')[0]?.trim())
    .filter((entry) => Boolean(entry));
  return pairs.length > 0 ? pairs.join('; ') : null;
}

async function signInUser(user, ipOctet) {
  const response = await fetch(`${API_ORIGIN}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: API_ORIGIN,
      'X-Forwarded-Proto': 'https',
      'x-forwarded-for': `10.83.0.${String(ipOctet)}`,
    },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });
  const cookie = extractCookieHeader(response);
  if (response.status !== 200 || cookie === null) {
    const text = await response.text();
    throw new Error(
      `Sign-in failed for ${user.email} (status ${response.status}): ${text.slice(0, 200)}`,
    );
  }
  await response.arrayBuffer();
  return { ...user, cookie };
}

async function timedApiFetch(cookie, method, path, body) {
  const start = performance.now();
  const headers = {
    Cookie: cookie,
    Origin: API_ORIGIN,
    'X-Forwarded-Proto': 'https',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${API_ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const durationMs = round2(performance.now() - start);
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { method, path, status: response.status, durationMs, json };
}

function summarizeHttpSamples(samples) {
  const durations = samples.map((s) => s.durationMs);
  const quantiles = percentiles(durations);
  const error5xxCount = samples.filter((s) => s.status >= 500).length;
  const errorNon2xxCount = samples.filter((s) => s.status < 200 || s.status >= 300).length;
  const byEndpoint = {};
  for (const sample of samples) {
    const key = `${sample.method} ${sample.endpoint}`;
    const bucket = byEndpoint[key] ?? [];
    bucket.push(sample.durationMs);
    byEndpoint[key] = bucket;
  }
  const endpointSummary = Object.fromEntries(
    Object.entries(byEndpoint).map(([key, values]) => [
      key,
      { count: values.length, ...percentiles(values) },
    ]),
  );
  return {
    totalRequests: samples.length,
    error5xxCount,
    errorNon2xxCount,
    p50Ms: quantiles.p50 === null ? null : round2(quantiles.p50),
    p95Ms: quantiles.p95 === null ? null : round2(quantiles.p95),
    p99Ms: quantiles.p99 === null ? null : round2(quantiles.p99),
    maxMs: durations.length > 0 ? round2(Math.max(...durations)) : null,
    byEndpoint: endpointSummary,
  };
}

function startApiTrafficClients(apiClients) {
  let stopped = false;
  const samples = [];

  async function safeTimedFetch(cookie, method, endpoint, path, body) {
    const start = performance.now();
    try {
      const result = await timedApiFetch(cookie, method, path, body);
      samples.push({
        method,
        endpoint,
        status: result.status,
        durationMs: result.durationMs,
      });
      if (!stopped) {
        await delay(API_CLIENT_THINK_TIME_MS);
      }
      return result;
    } catch {
      if (!stopped) {
        samples.push({
          method,
          endpoint,
          status: 599,
          durationMs: round2(performance.now() - start),
        });
      }
      return null;
    }
  }

  const workers = apiClients.map(async (client, clientIndex) => {
    let sequence = 0;
    while (!stopped) {
      sequence += 1;
      const readTargets = ['/api/strategies', '/api/backtests', '/api/backtests/active'];
      for (const target of readTargets) {
        if (stopped) break;
        await safeTimedFetch(client.cookie, 'GET', target, target);
      }
      if (stopped) break;

      const created = await safeTimedFetch(
        client.cookie,
        'POST',
        '/api/strategies',
        '/api/strategies',
        {
          name: `Perf Strat ${String(clientIndex + 1)}-${String(sequence)}`,
          inputMode: 'prompt',
          prompt: 'Buy when SMA(20) crosses above SMA(50).',
          url: null,
          tags: ['MA', 'Perf'],
          includeShortExample: false,
          rules: ['LONG when SMA(20) crosses above SMA(50)'],
          executableDefinition: CONCURRENT_JOB_SPECS[0].definition,
        },
      );

      const createdId = created?.json?.id;
      if (created?.status === 201 && typeof createdId === 'string' && !stopped) {
        await safeTimedFetch(
          client.cookie,
          'PATCH',
          '/api/strategies/:id/rename',
          `/api/strategies/${createdId}/rename`,
          { name: `Perf Renamed ${String(clientIndex + 1)}-${String(sequence)}` },
        );

        if (!stopped) {
          await safeTimedFetch(
            client.cookie,
            'DELETE',
            '/api/strategies/:id',
            `/api/strategies/${createdId}`,
          );
        }
      }
    }
  });

  return {
    async stop() {
      stopped = true;
      await Promise.all(workers);
      return samples;
    },
  };
}

async function connectBacktestWs(user) {
  const progressEvents = [];
  const terminalEvents = new Map();

  const socket = new WebSocket(API_WS_URL, {
    headers: {
      Cookie: user.cookie,
      Origin: API_ORIGIN,
      'X-Forwarded-Proto': 'https',
    },
  });

  await new Promise((resolveOpen, rejectOpen) => {
    const onOpen = () => {
      socket.off('error', onError);
      resolveOpen();
    };
    const onError = (error) => {
      socket.off('open', onOpen);
      rejectOpen(error);
    };
    socket.once('open', onOpen);
    socket.once('error', onError);
  });

  socket.on('message', (raw) => {
    const recvMs = Date.now();
    let frame;
    try {
      frame = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (frame?.type === 'backtest_progress') {
      const updatedMs = Date.parse(frame.updatedAt);
      const lagMs = Number.isFinite(updatedMs) ? Math.max(0, recvMs - updatedMs) : null;
      progressEvents.push({
        userId: user.userId,
        runId: frame.runId,
        progressPercent: frame.progressPercent,
        updatedAt: frame.updatedAt,
        recvMs,
        lagMs,
      });
    } else if (
      frame?.type === 'backtest_completed' ||
      frame?.type === 'backtest_failed' ||
      frame?.type === 'backtest_cancelled'
    ) {
      const run = frame.run;
      const endedMs = typeof run?.endedAt === 'string' ? Date.parse(run.endedAt) : Number.NaN;
      const lagMs = Number.isFinite(endedMs) ? Math.max(0, recvMs - endedMs) : null;
      if (typeof run?.id === 'string') {
        terminalEvents.set(run.id, {
          type: frame.type,
          runId: run.id,
          userId: user.userId,
          status: run.status,
          endedAt: run.endedAt,
          recvMs,
          lagMs,
        });
      }
    }
  });

  return {
    socket,
    progressEvents,
    terminalEvents,
    async close() {
      if (socket.readyState === WebSocket.CLOSED) return;
      await new Promise((resolveClose) => {
        socket.once('close', () => resolveClose());
        socket.close(1000);
      });
    },
  };
}

async function submitAndWaitJobs({ jobClients, jobSpecs, from, to, wsHandles }) {
  const wallStart = performance.now();
  const submitted = await Promise.all(
    jobSpecs.map(async (spec, index) => {
      const client = jobClients[index];
      const result = await timedApiFetch(client.cookie, 'POST', '/api/backtests', {
        pair: spec.pair,
        timeframe: '1m',
        from,
        to,
        capitalUsd: 10_000,
        strategyName: spec.strategyName,
        strategyId: null,
        feePercent: 0.1,
        slippageBps: 5,
        unsavedRules: spec.rules,
        unsavedDefinition: spec.definition,
      });
      if (result.status !== 201 || typeof result.json?.id !== 'string') {
        throw new Error(
          `POST /api/backtests failed for ${client.email} (status ${result.status}): ${JSON.stringify(result.json)}`,
        );
      }
      return {
        runId: result.json.id,
        userId: client.userId,
        email: client.email,
        pair: spec.pair,
        strategyName: spec.strategyName,
        strategyKind: spec.definition.kind,
        submitDurationMs: result.durationMs,
      };
    }),
  );

  const deadline = Date.now() + JOB_WAIT_TIMEOUT_MS;
  const terminalByRunId = new Map();

  while (terminalByRunId.size < submitted.length && Date.now() < deadline) {
    if (wsHandles) {
      for (const handle of wsHandles) {
        for (const [runId, event] of handle.terminalEvents.entries()) {
          if (!terminalByRunId.has(runId)) {
            terminalByRunId.set(runId, event.status);
          }
        }
      }
    }
    if (terminalByRunId.size >= submitted.length) break;

    await Promise.all(
      submitted.map(async (job, index) => {
        if (terminalByRunId.has(job.runId)) return;
        const client = jobClients[index];
        const detail = await timedApiFetch(client.cookie, 'GET', `/api/backtests/${job.runId}`);
        const status = detail.json?.status;
        if (status === 'completed' || status === 'failed' || status === 'cancelled') {
          terminalByRunId.set(job.runId, status);
        }
      }),
    );

    if (terminalByRunId.size < submitted.length) {
      await delay(200);
    }
  }

  const wallTimeMs = round2(performance.now() - wallStart);
  if (terminalByRunId.size < submitted.length) {
    throw new Error(
      `Timed out after ${JOB_WAIT_TIMEOUT_MS} ms waiting for ${submitted.length} concurrent jobs (${terminalByRunId.size} finished).`,
    );
  }

  const completed = await Promise.all(
    submitted.map(async (job, index) => {
      const client = jobClients[index];
      const detail = await timedApiFetch(client.cookie, 'GET', `/api/backtests/${job.runId}`);
      if (detail.status !== 200 || !detail.json) {
        throw new Error(`GET /api/backtests/${job.runId} failed with status ${detail.status}.`);
      }
      return {
        runId: job.runId,
        userId: client.userId,
        pair: detail.json.pair,
        status: detail.json.status,
        strategyName: detail.json.strategyName,
        candleCount: detail.json.candleRange?.candleCount ?? 0,
        failureReason: detail.json.failureReason ?? null,
      };
    }),
  );

  return { submitted, completed, wallTimeMs };
}

function parseWorkerTerminalLogs(workerLogLines) {
  const byRunId = new Map();
  for (const entry of parseJsonLines(workerLogLines)) {
    if (
      (entry.event === 'backtest.completed' ||
        entry.event === 'backtest.failed' ||
        entry.event === 'backtest.cancelled') &&
      typeof entry.runId === 'string'
    ) {
      byRunId.set(entry.runId, {
        event: entry.event,
        status: entry.status,
        failureCode: entry.failureCode ?? null,
        candleCount: entry.candleCount ?? null,
        queueWaitMs: entry.queueWaitMs ?? null,
        candleFetchMs: entry.candleFetchMs ?? null,
        workerThreadMs: entry.workerThreadMs ?? null,
        durationMs: entry.durationMs ?? null,
      });
    }
  }
  return byRunId;
}

function timestampOf(line) {
  try {
    const parsed = Date.parse(JSON.parse(line).utc);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function mergeMonitorFiles(sourcePaths, outputPath) {
  const lines = [];
  for (const sourcePath of sourcePaths) {
    if (!existsSync(sourcePath)) continue;
    for (const line of readFileSync(sourcePath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) lines.push(trimmed);
    }
  }
  lines.sort((a, b) => timestampOf(a) - timestampOf(b));
  writeFileSync(outputPath, lines.length > 0 ? `${lines.join('\n')}\n` : '');
  return lines;
}

function hostInfo() {
  return {
    os: `${platform()} ${release()}`,
    host: hostname(),
    cpu: cpus()[0]?.model ?? null,
    logicalCores: cpus().length,
    ramBytes: totalmem(),
    freeRamBytes: freemem(),
  };
}

async function setStubFault(stubOrigin, failPair) {
  const response = await fetch(`${stubOrigin}/__perf/fault`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ failPair }),
  });
  if (!response.ok) {
    throw new Error(`POST /__perf/fault failed with status ${response.status}.`);
  }
  await response.arrayBuffer();
}

async function executeRun({
  runId,
  outputDirectory,
  baselineDurationMs,
  from,
  to,
  expectedCandleCount,
}) {
  loadEnv();
  const target = targetDatabase();
  if (!existsSync(credentialsPath)) {
    throw new Error(
      'The credentials file is missing. Run: node apps/api/perf/strategy-backtest/isolation-run.mjs seed',
    );
  }
  if (!existsSync(apiEntry)) {
    throw new Error('The API build is missing. Run: pnpm --filter @crypto-force/api build');
  }
  if (!existsSync(workerEntry)) {
    throw new Error('The Worker build is missing. Run: pnpm --filter @crypto-force/worker build');
  }

  const credentials = JSON.parse(readFileSync(credentialsPath, 'utf8'));
  mkdirSync(outputDirectory, { recursive: true });
  const samplingDirectory = resolve(outputDirectory, '.sampling');
  rmSync(samplingDirectory, { recursive: true, force: true });
  mkdirSync(samplingDirectory, { recursive: true });

  const eventLoopLogPath = resolve(outputDirectory, 'api-event-loop.jsonl');
  writeFileSync(eventLoopLogPath, '');
  const apiMonitorPath = resolve(samplingDirectory, 'host-monitor.api.jsonl');
  const workerMonitorPath = resolve(samplingDirectory, 'host-monitor.worker.jsonl');
  const driverMonitorPath = resolve(samplingDirectory, 'host-monitor.driver.jsonl');

  await clearRunTables(target.url.toString());
  const postgresVersion = await queryPostgresVersion(target.url.toString());

  const startedUtc = new Date().toISOString();
  const stub = await startKlineStub({ port: KLINE_STUB_PORT });
  const apiLogLines = [];
  const workerLogLines = [];
  let api;
  let worker;
  let monitorApi;
  let monitorWorker;
  let monitorDriver;
  let wsHandles = [];
  let activeTraffic = null;
  let stubClosed = false;

  try {
    const probeUrl = pathToFileURL(eventLoopProbePath).href;
    api = spawn(process.execPath, ['--import', probeUrl, apiEntry], {
      cwd: root,
      env: apiEnvironment(target.url.toString(), eventLoopLogPath),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    captureLines(api, apiLogLines);

    const workerPreloadUrl = buildWorkerFetchPreloadUrl(stub.origin);
    worker = spawn(process.execPath, ['--import', workerPreloadUrl, workerEntry], {
      cwd: root,
      env: workerEnvironment(target.url.toString()),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    captureLines(worker, workerLogLines);

    await waitForApiHealth(api, 60_000, apiLogLines);
    await waitForWorkerReady(worker, 60_000, workerLogLines);

    monitorApi = startMonitor({ pid: api.pid, outputPath: apiMonitorPath, processName: 'api' });
    monitorWorker = startMonitor({
      pid: worker.pid,
      outputPath: workerMonitorPath,
      processName: 'worker',
    });
    monitorDriver = startMonitor({
      pid: process.pid,
      outputPath: driverMonitorPath,
      processName: 'driver',
    });

    const apiClients = [];
    for (let i = 0; i < credentials.apiUsers.length; i += 1) {
      apiClients.push(await signInUser(credentials.apiUsers[i], i + 1));
    }
    const jobClients = [];
    for (let i = 0; i < credentials.jobUsers.length; i += 1) {
      jobClients.push(await signInUser(credentials.jobUsers[i], 50 + i + 1));
    }

    // Window 1: Baseline (no backtest jobs running).
    const baselineStartMs = Date.now();
    const baselineTraffic = startApiTrafficClients(apiClients);
    activeTraffic = baselineTraffic;
    await delay(baselineDurationMs);
    const baselineSamples = await baselineTraffic.stop();
    activeTraffic = null;
    const baselineEndMs = Date.now();
    const baselineHttp = summarizeHttpSamples(baselineSamples);

    // Window 2: Under Load (8 concurrent backtest jobs + 10 API clients + WS progress).
    wsHandles = await Promise.all(jobClients.map((client) => connectBacktestWs(client)));
    const underLoadStartMs = Date.now();
    const underLoadTraffic = startApiTrafficClients(apiClients);
    activeTraffic = underLoadTraffic;
    const loadResult = await submitAndWaitJobs({
      jobClients,
      jobSpecs: CONCURRENT_JOB_SPECS,
      from,
      to,
      wsHandles,
    });
    const underLoadSamples = await underLoadTraffic.stop();
    activeTraffic = null;
    const underLoadEndMs = Date.now();
    const underLoadHttp = summarizeHttpSamples(underLoadSamples);

    const progressLags = [];
    const terminalLags = [];
    let progressEventCount = 0;
    let terminalEventCount = 0;
    for (const handle of wsHandles) {
      progressEventCount += handle.progressEvents.length;
      for (const evt of handle.progressEvents) {
        if (Number.isFinite(evt.lagMs)) progressLags.push(evt.lagMs);
      }
      terminalEventCount += handle.terminalEvents.size;
      for (const evt of handle.terminalEvents.values()) {
        if (Number.isFinite(evt.lagMs)) terminalLags.push(evt.lagMs);
      }
      await handle.close();
    }
    wsHandles = [];

    const reconciliation = reconcileConcurrentJobs({
      submitted: loadResult.submitted,
      completed: loadResult.completed,
      expectedCandleCount,
    });

    // Window 3: Fault Isolation (QA-07).
    await setStubFault(stub.origin, 'SOLUSDT');
    const faultJobSpecs = CONCURRENT_JOB_SPECS.map((spec, index) => ({
      ...spec,
      pair: index === 0 ? 'SOLUSDT' : index % 2 === 1 ? 'BTCUSDT' : 'ETHUSDT',
      strategyName: `Fault Isolation Job 0${String(index + 1)}`,
    }));
    const faultResult = await submitAndWaitJobs({
      jobClients,
      jobSpecs: faultJobSpecs,
      from: FAULT_RUN_FROM,
      to: FAULT_RUN_TO,
      wsHandles: null,
    });
    await setStubFault(stub.origin, null);

    const faultFailedJobs = faultResult.completed.filter((job) => job.status === 'failed');
    const faultCompletedJobs = faultResult.completed.filter((job) => job.status === 'completed');
    const qa07Passed =
      faultFailedJobs.length === 1 &&
      faultFailedJobs[0].pair === 'SOLUSDT' &&
      faultCompletedJobs.length === 7 &&
      faultCompletedJobs.every((job) => job.pair !== 'SOLUSDT');

    await delay(300);
    await stopChild(monitorApi);
    await stopChild(monitorWorker);
    await stopChild(monitorDriver);
    await stopChild(worker);
    await stopChild(api);
    await stub.close();
    stubClosed = true;

    const eventLoopSamples = parseJsonLines(readFileSync(eventLoopLogPath, 'utf8').split(/\r?\n/));
    const baselineEventLoop = summarizeEventLoopWindow(
      eventLoopSamples,
      baselineStartMs,
      baselineEndMs,
    );
    const underLoadEventLoop = summarizeEventLoopWindow(
      eventLoopSamples,
      underLoadStartMs,
      underLoadEndMs,
    );

    const workerMetricsByRunId = parseWorkerTerminalLogs(workerLogLines);
    const jobBreakdown = loadResult.completed.map((completedJob) => {
      const submittedJob = loadResult.submitted.find((s) => s.runId === completedJob.runId);
      const workerLog = workerMetricsByRunId.get(completedJob.runId) ?? null;
      return {
        ...completedJob,
        strategyKind: submittedJob?.strategyKind ?? null,
        submitDurationMs: submittedJob?.submitDurationMs ?? null,
        queueWaitMs: workerLog?.queueWaitMs ?? null,
        candleFetchMs: workerLog?.candleFetchMs ?? null,
        workerThreadMs: workerLog?.workerThreadMs ?? null,
        durationMs: workerLog?.durationMs ?? null,
      };
    });

    const hostLines = mergeMonitorFiles(
      [apiMonitorPath, workerMonitorPath, driverMonitorPath],
      resolve(outputDirectory, 'host-monitor.jsonl'),
    );
    const monitor = summarizeMonitor(hostLines, cpus().length);
    const finishedUtc = new Date().toISOString();

    const wsProgressSummary = {
      progressEventCount,
      terminalEventCount,
      progressLagMs: percentiles(progressLags),
      terminalLagMs: percentiles(terminalLags),
    };

    const baselineReport = {
      windowMs: { startMs: baselineStartMs, endMs: baselineEndMs, durationMs: baselineDurationMs },
      http: baselineHttp,
      eventLoop: baselineEventLoop,
    };
    const underLoadReport = {
      windowMs: {
        startMs: underLoadStartMs,
        endMs: underLoadEndMs,
        durationMs: underLoadEndMs - underLoadStartMs,
      },
      http: underLoadHttp,
      eventLoop: underLoadEventLoop,
    };
    const jobsReport = {
      from,
      to,
      expectedCandleCount,
      wallTimeMs: loadResult.wallTimeMs,
      reconciliation,
      jobs: jobBreakdown,
    };
    const faultIsolationReport = {
      from: FAULT_RUN_FROM,
      to: FAULT_RUN_TO,
      failPair: 'SOLUSDT',
      wallTimeMs: faultResult.wallTimeMs,
      failedCount: faultFailedJobs.length,
      completedCount: faultCompletedJobs.length,
      qa07Passed,
      jobs: faultResult.completed,
    };

    writeFileSync(
      resolve(outputDirectory, 'baseline.json'),
      JSON.stringify(baselineReport, null, 2),
    );
    writeFileSync(
      resolve(outputDirectory, 'under-load.json'),
      JSON.stringify(underLoadReport, null, 2),
    );
    writeFileSync(resolve(outputDirectory, 'jobs.json'), JSON.stringify(jobsReport, null, 2));
    writeFileSync(
      resolve(outputDirectory, 'fault-isolation.json'),
      JSON.stringify(faultIsolationReport, null, 2),
    );
    writeFileSync(
      resolve(outputDirectory, 'ws-progress.json'),
      JSON.stringify(wsProgressSummary, null, 2),
    );
    writeFileSync(
      resolve(outputDirectory, 'manifest.json'),
      JSON.stringify(
        {
          runId,
          startedUtc,
          finishedUtc,
          from,
          to,
          expectedCandleCount,
          baselineDurationMs,
          api: { entry: apiEntry, origin: API_ORIGIN, wsUrl: API_WS_URL, node: process.version },
          worker: { entry: workerEntry, concurrency: 8 },
          klineStub: { origin: stub.origin },
          database: { name: target.name, postgresVersion },
          host: hostInfo(),
          monitor,
        },
        null,
        2,
      ),
    );
    rmSync(samplingDirectory, { recursive: true, force: true });

    const runSummary = {
      runId,
      startedUtc,
      finishedUtc,
      baselineHttpP50Ms: baselineHttp.p50Ms,
      baselineHttpP95Ms: baselineHttp.p95Ms,
      baselineHttpP99Ms: baselineHttp.p99Ms,
      baselineEventLoopLagP95Ms: baselineEventLoop.p95Ms,
      apiHttpP50Ms: underLoadHttp.p50Ms,
      apiHttpP95Ms: underLoadHttp.p95Ms,
      apiHttpP99Ms: underLoadHttp.p99Ms,
      apiHttpError5xxCount: underLoadHttp.error5xxCount,
      apiEventLoopLagP50Ms: underLoadEventLoop.p50Ms,
      apiEventLoopLagP95Ms: underLoadEventLoop.p95Ms,
      apiEventLoopLagP99Ms: underLoadEventLoop.p99Ms,
      apiEventLoopLagMaxMs: underLoadEventLoop.maxMs,
      wallTimeMs: loadResult.wallTimeMs,
      completedJobs: reconciliation.completedJobs,
      failedJobs: reconciliation.failedJobs,
      mismatchedJobs: reconciliation.mismatchedJobs,
      qa07Passed,
      wsProgressLagP95Ms: wsProgressSummary.progressLagMs.p95,
      wsTerminalLagP95Ms: wsProgressSummary.terminalLagMs.p95,
      apiCpuPercent: monitor.api.avgCpuPercentOfOneCore,
      workerCpuPercent: monitor.worker.avgCpuPercentOfOneCore,
      driverCpuPercent: monitor.driver.avgCpuPercentOfHost,
      apiRamMaxMb: monitor.api.maxWorkingSetMb,
      workerRamMaxMb: monitor.worker.maxWorkingSetMb,
      driverRamMaxMb: monitor.driver.maxWorkingSetMb,
      driverSaturated: monitor.driverSaturated,
    };

    return { runSummary, reconciliation, faultIsolationReport, monitor, postgresVersion };
  } finally {
    if (activeTraffic !== null) {
      await activeTraffic.stop().catch(() => undefined);
    }
    for (const handle of wsHandles) {
      await handle.close().catch(() => undefined);
    }
    await stopChild(monitorApi);
    await stopChild(monitorWorker);
    await stopChild(monitorDriver);
    await stopChild(worker);
    await stopChild(api);
    if (!stubClosed) await stub.close();
  }
}

async function validate() {
  const result = await executeRun({
    runId: 'validate-smoke',
    outputDirectory: resolve(privateCache, 'validation/smoke'),
    baselineDurationMs: 3_000,
    from: SMOKE_RUN_FROM,
    to: SMOKE_RUN_TO,
    expectedCandleCount: SMOKE_RUN_EXPECTED_CANDLES,
  });

  const cleanSmokePassed =
    result.reconciliation.passed === true && result.runSummary.apiHttpError5xxCount === 0;
  const faultPassed = result.faultIsolationReport.qa07Passed === true;
  const allChecksPassed = cleanSmokePassed && faultPassed;

  mkdirSync(privateCache, { recursive: true });
  writeFileSync(
    validationSummaryPath,
    JSON.stringify(
      {
        generatedAtUtc: new Date().toISOString(),
        allChecksPassed,
        cleanSmokePassed,
        faultPassed,
        runSummary: result.runSummary,
      },
      null,
      2,
    ),
  );

  console.log(
    JSON.stringify(
      {
        allChecksPassed,
        cleanSmokePassed,
        faultPassed,
        validationSummaryPath,
      },
      null,
      2,
    ),
  );

  if (!allChecksPassed) {
    throw new Error(
      `Harness validation failed (cleanSmokePassed=${cleanSmokePassed}, faultPassed=${faultPassed}).`,
    );
  }
}

function parseRunsArg(argv) {
  const runsArg = argv.find((arg) => arg.startsWith('--runs='));
  if (!runsArg) return 3;
  const parsed = Number(runsArg.slice('--runs='.length));
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
    throw new Error('--runs must be an integer between 1 and 10.');
  }
  return parsed;
}

async function runBenchmark(argv) {
  const runCount = parseRunsArg(argv);
  mkdirSync(evidenceDirectory, { recursive: true });
  const runSummaries = [];
  let postgresVersion = null;

  for (let i = 1; i <= runCount; i += 1) {
    const runId = `r${String(i)}`;
    const result = await executeRun({
      runId,
      outputDirectory: resolve(evidenceDirectory, runId),
      baselineDurationMs: BASELINE_DURATION_MS,
      from: FULL_RUN_FROM,
      to: FULL_RUN_TO,
      expectedCandleCount: FULL_RUN_EXPECTED_CANDLES,
    });
    runSummaries.push(result.runSummary);
    postgresVersion = result.postgresVersion;
  }

  const aggregated = aggregateIsolationRuns(runSummaries);
  const summary = {
    generatedAtUtc: new Date().toISOString(),
    parameters: {
      runs: runCount,
      baselineDurationMs: BASELINE_DURATION_MS,
      from: FULL_RUN_FROM,
      to: FULL_RUN_TO,
      expectedCandleCount: FULL_RUN_EXPECTED_CANDLES,
      concurrentJobs: JOB_USER_COUNT,
      apiClients: API_USER_COUNT,
      workerConcurrency: 8,
    },
    environment: {
      ...hostInfo(),
      node: process.version,
      postgresVersion,
      apiEntry,
      workerEntry,
    },
    ...aggregated,
  };

  writeFileSync(resolve(evidenceDirectory, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify(
      {
        evidenceDirectory,
        runCount: summary.runCount,
        qa19Passed: summary.qa19Passed,
        qa07Passed: summary.qa07Passed,
        allPassed: summary.allPassed,
        apiHttpP95Ms: summary.metrics.apiHttpP95Ms,
        apiEventLoopLagP95Ms: summary.metrics.apiEventLoopLagP95Ms,
        wallTimeMs: summary.metrics.wallTimeMs,
      },
      null,
      2,
    ),
  );
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  const handlers = {
    seed,
    validate,
    run: () => runBenchmark(process.argv.slice(3)),
  };
  const handler = handlers[command];
  if (!handler) {
    console.error(
      'Usage: node apps/api/perf/strategy-backtest/isolation-run.mjs <seed|validate|run [--runs=3]>',
    );
    process.exitCode = 1;
  } else {
    try {
      await handler();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
