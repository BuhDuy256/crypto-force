import { spawn, execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  readdirSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus, platform, release, totalmem } from 'node:os';
import { resolve, dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashPassword } from 'better-auth/crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { generateSeededCandles } from '../strategy-backtest/candles-fixture.mjs';
import { buildWorkerFetchPreloadUrl } from '../strategy-backtest/kline-stub.mjs';
import {
  nearestRankPercentile,
  computeScalingSummary,
  computeStageBreakdown,
  evaluateQueueDecision,
  checkQa08Fields,
  assertProcessRunning,
  signInRetryDelayMs,
  buildLeaderboardPath,
  computeQueueAttribution,
} from './scaling-metrics.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const apiOrigin = 'http://127.0.0.1:3014';
const seed = 20261206;
const warmupCount = 640;
const fromMs = Date.UTC(2026, 0, 2);
const evaluation = {
  pair: 'BTCUSDT',
  timeframe: '1m',
  from: '2026-01-02',
  to: '2026-03-11',
  capitalUsd: 10000,
  feePercent: 0.1,
  slippageBps: 5,
};
const configuration = {
  method: 'random',
  seed,
  space: {
    blocks: [
      {
        kind: 'ma_crossover',
        parameters: {
          fastPeriod: [10, 20, 50],
          slowPeriod: [20, 50, 640],
          maType: ['sma', 'ema'],
          signalMode: ['trend', 'crossover'],
        },
      },
      {
        kind: 'rsi',
        parameters: { period: [14, 21], oversold: [20, 25, 30], overbought: [70, 75, 80] },
      },
      {
        kind: 'bollinger_bands',
        parameters: {
          period: [20, 30],
          stdDevMultiplier: [1.5, 2, 2.5],
          mode: ['reversion', 'breakout'],
        },
      },
      {
        kind: 'support_resistance',
        parameters: {
          lookback: [20, 50, 100],
          tolerancePercent: [0.25, 0.5, 1],
          mode: ['reversion', 'breakout'],
        },
      },
    ],
    voteMethods: ['majority', 'weighted'],
    risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
  },
  stopConditions: { candidates: 10000, timeMinutes: null, stagnantRounds: null },
  topK: 10,
};

function json(path, data) {
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

function lines(path) {
  return existsSync(path)
    ? readFileSync(path, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function compiledBundleDigests() {
  const files = [];
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const name = resolve(path, entry.name);
      if (entry.isDirectory()) visit(name);
      else
        files.push({
          path: name.slice(root.length + 1).replaceAll('\\', '/'),
          digest: createHash('sha256').update(readFileSync(name)).digest('hex'),
        });
    }
  }
  visit(resolve(root, 'apps/api/dist'));
  visit(resolve(root, 'apps/worker/dist'));
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

async function until(check, label, timeoutMs = 180000, intervalMs = 200) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(intervalMs);
  }
  throw new Error(`${label} reached its time limit.`);
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await Promise.race([exited, delay(10000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await exited;
  }
}

function assertStopped(children) {
  for (const child of children.filter(Boolean)) {
    try {
      process.kill(child.pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') continue;
      throw error;
    }
    throw new Error(`Benchmark process ${child.pid} remains alive.`);
  }
}

async function assertPortFree(port) {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', resolveListen);
  });
  await new Promise((resolveClose) => server.close(resolveClose));
}

async function startStub() {
  const candles = generateSeededCandles({
    count: 100000,
    startTimeMs: fromMs - warmupCount * 60000,
    timeframeMs: 60000,
    basePrice: 50000,
    seed,
  });
  const tuples = candles.map((candle) => [
    candle.openTime,
    String(candle.open),
    String(candle.high),
    String(candle.low),
    String(candle.close),
    String(candle.volume),
    candle.openTime + 59999,
    '0',
    0,
    '0',
    '0',
    '0',
  ]);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1:3114');
    if (url.pathname !== '/api/v3/klines') {
      res.writeHead(404).end();
      return;
    }
    const start = Number(url.searchParams.get('startTime') ?? 0);
    const end = Number(url.searchParams.get('endTime') ?? Number.MAX_SAFE_INTEGER);
    const index = Math.max(0, Math.ceil((start - tuples[0][0]) / 60000));
    const limit = Math.min(1000, Number(url.searchParams.get('limit') ?? 1000));
    const result = tuples.slice(index, index + limit).filter((row) => row[0] <= end);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(3114, '127.0.0.1', resolveListen);
  });
  return {
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolveClose) => server.close(resolveClose));
    },
  };
}

function writeTimingPreload(path) {
  const require = createRequire(new URL('../../package.json', import.meta.url));
  const bossUrl = pathToFileURL(require.resolve('pg-boss')).href;
  const pgUrl = pathToFileURL(require.resolve('pg')).href;
  const source = `import { createRequire, syncBuiltinESMExports } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { PgBoss } from ${JSON.stringify(bossUrl)};
import pg from ${JSON.stringify(pgUrl)};
const require = createRequire(import.meta.url);
const wt = require('node:worker_threads');
const context = new AsyncLocalStorage();
let logBuffer = '';
const log = (row) => { logBuffer += JSON.stringify(row) + '\\n'; };
const flush = () => { if (logBuffer) { appendFileSync(process.env.PERF_SEARCH_TIMING, logBuffer); logBuffer = ''; } };
setInterval(flush, 250).unref();
process.on('exit', flush);
const originalQuery = pg.Pool.prototype.query;
const originalClientQuery = pg.Client.prototype.query;
pg.Client.prototype.query = function (...args) {
  const token = context.getStore()?.attemptToken;
  const started = performance.now();
  const at = Date.now();
  const complete = () => log({ kind: 'sql', token: token ?? null, startAt: at, endAt: Date.now(), durationMs: performance.now() - started });
  const callback = args[args.length - 1];
  if (typeof callback === 'function') {
    args[args.length - 1] = function (...values) {
      complete();
      return callback.apply(this, values);
    };
  }
  const result = originalClientQuery.apply(this, args);
  if (typeof callback !== 'function' && result?.then) return result.finally(complete);
  return result;
};
const observedPools = new Set();
pg.Pool.prototype.query = function (...args) {
  observedPools.add(this);
  const result = originalQuery.apply(this, args);
  if (result?.then) return result.catch((error) => { log({ kind: 'database_error', code: error.code, message: error.message }); throw error; });
  return result;
};
setInterval(() => {
  for (const pool of observedPools) log({ kind: 'pool', at: Date.now(), total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount });
}, 1000).unref();
const originalFetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
  try {
    const result = await originalFetch(...args);
    if (!result.ok) log({ kind: 'fetch_error', status: result.status });
    return result;
  } catch (error) { log({ kind: 'fetch_error', message: error.message }); throw error; }
};
const originalWork = PgBoss.prototype.work;
PgBoss.prototype.work = function (...args) {
  const handler = args[args.length - 1];
  args[args.length - 1] = (jobs) => context.run(jobs[0]?.data, async () => {
    const token = jobs[0]?.data?.attemptToken;
    if (token) log({ kind: 'handler_start', token, at: Date.now(), enqueuedAt: jobs[0].data.enqueuedAt });
    try { return await handler(jobs); }
    finally { if (token) log({ kind: 'handler_end', token, at: Date.now() }); }
  });
  return originalWork.apply(this, args);
};
const OriginalWorker = wt.Worker;
wt.Worker = class extends OriginalWorker {
  constructor(...args) {
    super(...args);
    this.perfTasks = new Map();
    this.on('message', (message) => {
      const task = this.perfTasks.get(message.taskId);
      if (!task) return;
      log({ kind: 'thread', token: task.token, startAt: task.at, endAt: Date.now(), workerThreadMs: performance.now() - task.start, candleCount: task.candleCount });
      this.perfTasks.delete(message.taskId);
    });
  }
  postMessage(message, ...rest) {
    const token = context.getStore()?.attemptToken;
    if (token && message.artifactPath) this.perfTasks.set(message.taskId, { token, at: Date.now(), start: performance.now(), candleCount: message.candles.length / 6 });
    return super.postMessage(message, ...rest);
  }
};
syncBuiltinESMExports();
`;
  writeFileSync(path, source);
}

function spawnLogged(entry, env, logPath, imports = []) {
  const child = spawn(process.execPath, [...imports.flatMap((item) => ['--import', item]), entry], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => appendFileSync(logPath, chunk));
  child.on('exit', (code, signal) => {
    appendFileSync(
      logPath,
      JSON.stringify({ kind: 'child_exit', code, signal, at: new Date().toISOString() }) + '\n',
    );
  });
  return child;
}

function monitor(pid, path, name) {
  return spawn(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      resolve(root, 'apps/api/perf/market-data/monitor.ps1'),
      '-TargetProcessId',
      String(pid),
      '-OutputPath',
      path,
      '-ProcessName',
      name,
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
}

async function request(account, path, body, method = body === undefined ? 'GET' : 'POST') {
  const started = performance.now();
  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers: {
      Origin: apiOrigin,
      'Content-Type': 'application/json',
      ...(account ? { Cookie: account.cookie } : {}),
      ...(path === '/api/search/sessions' ? { 'idempotency-key': randomUUID() } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  return {
    status: response.status,
    data,
    durationMs: performance.now() - started,
    receivedAt: Date.now(),
  };
}

function requireStatus(result, expected, label) {
  if (result.status !== expected)
    throw new Error(`${label} answered ${result.status}: ${JSON.stringify(result.data)}.`);
  return result.data;
}

async function seedAccounts(pool, passwordHash, tier) {
  const accounts = [];
  for (let index = 0; index < Math.max(1, tier / 2); index += 1) {
    const id = randomUUID();
    const email = `discovery-perf-${id}@example.test`;
    await pool.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)', [
      id,
      `Discovery Perf ${index}`,
      email,
    ]);
    await pool.query(
      "INSERT INTO account (id,account_id,provider_id,user_id,password) VALUES ($1,$2,'credential',$2,$3)",
      [randomUUID(), id, passwordHash],
    );
    let response;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await fetch(`${apiOrigin}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { Origin: apiOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'discovery-perf-password-2026' }),
      });
      const retryMs = signInRetryDelayMs(
        response.status,
        response.headers.get('retry-after'),
        Date.now(),
      );
      if (retryMs === null || attempt === 2) break;
      await response.body?.cancel();
      console.log(JSON.stringify({ kind: 'setup_sign_in_retry', retryMs }));
      await delay(retryMs);
    }
    if (response.status !== 200) throw new Error(`Benchmark sign-in answered ${response.status}.`);
    const cookie = response.headers
      .getSetCookie()
      .map((item) => item.split(';')[0])
      .join('; ');
    accounts.push({ id, cookie });
  }
  return accounts;
}

function httpSummary(samples) {
  const durations = samples.map((sample) => sample.durationMs);
  return {
    count: samples.length,
    p50Ms: durations.length ? nearestRankPercentile(durations, 50) : null,
    p95Ms: durations.length ? nearestRankPercentile(durations, 95) : null,
    p99Ms: durations.length ? nearestRankPercentile(durations, 99) : null,
    errors: samples.filter((sample) => sample.status !== 200).length,
  };
}

function summarizeProcesses(records) {
  const summaries = [];
  for (const concurrency of [...new Set(records.map((row) => row.concurrency))]) {
    for (const name of ['api', 'worker', 'driver']) {
      const samples = records.filter(
        (row) => row.kind === 'process' && row.concurrency === concurrency && row.process === name,
      );
      const cpuPercent = samples
        .slice(1)
        .map(
          (sample, index) =>
            ((sample.cpuSeconds - samples[index].cpuSeconds) * 100000) /
            (Date.parse(sample.utc) - Date.parse(samples[index].utc)),
        )
        .filter(Number.isFinite);
      summaries.push({
        concurrency,
        process: name,
        sampleCount: samples.length,
        peakRssBytes: samples.length
          ? Math.max(...samples.map((row) => row.workingSetBytes))
          : null,
        maxOneCoreCpuPercent: cpuPercent.length ? Math.max(...cpuPercent) : null,
        averageOneCoreCpuPercent: cpuPercent.length
          ? cpuPercent.reduce((sum, value) => sum + value, 0) / cpuPercent.length
          : null,
      });
    }
  }
  return summaries;
}

async function collectTelemetry(pool, tier, records) {
  const result = await pool.query(`SELECT clock_timestamp() AS at,
    (SELECT count(*) FROM search_dispatch WHERE state='pending') AS dispatch_pending,
    (SELECT count(*) FROM search_attempts WHERE state='running') AS attempts_running,
    (SELECT count(*) FROM search_candidates WHERE state='accepted_success') AS accepted,
    (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock') AS lock_waits,
    (SELECT count(*) FROM pg_locks WHERE NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS ungranted_locks`);
  records.push({ kind: 'postgres', concurrency: tier, ...result.rows[0] });
}

async function runTier(pool, tier, batch, env, cache, passwordHash, records) {
  const paths = Object.fromEntries(
    ['api', 'worker', 'driver', 'timing', 'event-loop'].map((name) => [
      name,
      resolve(cache, `${tier}-${name}.jsonl`),
    ]),
  );
  for (const path of Object.values(paths)) writeFileSync(path, '');
  const preload = resolve(cache, 'search-timing-preload.mjs');
  writeTimingPreload(preload);
  const api = spawnLogged(
    resolve(root, 'apps/api/dist/index.js'),
    { ...env, PERF_EVENT_LOOP_LOG_PATH: paths['event-loop'] },
    resolve(cache, `${tier}-api.log`),
    [pathToFileURL(resolve(root, 'apps/api/perf/strategy-backtest/api-event-loop-probe.mjs')).href],
  );
  let worker;
  const monitors = [];
  let running = false;
  let telemetryBusy = false;
  let telemetryTimer;
  let readLoop;
  let controlLoop;
  let controlFailure;
  const reads = [];
  const controls = [];
  const observations = [];
  const controlWindows = [];
  try {
    await until(async () => {
      if (api.exitCode !== null) throw new Error('The benchmark API stopped before readiness.');
      try {
        return (await fetch(`${apiOrigin}/api/health`)).ok;
      } catch {
        return false;
      }
    }, 'API readiness');
    const accounts = await seedAccounts(pool, passwordHash, tier);
    for (const account of accounts) {
      const preflight = requireStatus(
        await request(account, '/api/search/preflight', { configuration, evaluation }),
        200,
        'Preflight',
      );
      const started = requireStatus(
        await request(account, '/api/search/sessions', {
          configuration: preflight.configuration,
          evaluation: preflight.evaluation,
          preflightDigest: preflight.preflightDigest,
        }),
        201,
        'Search start',
      );
      account.sessionId = started.session.id;
    }
    worker = spawnLogged(
      resolve(root, 'apps/worker/dist/index.js'),
      { ...env, SEARCH_WORKER_CONCURRENCY: String(tier), PERF_SEARCH_TIMING: paths.timing },
      resolve(cache, `${tier}-worker.log`),
      [buildWorkerFetchPreloadUrl('http://127.0.0.1:3114'), pathToFileURL(preload).href],
    );
    for (const [name, pid] of [
      ['api', api.pid],
      ['worker', worker.pid],
      ['driver', process.pid],
    ])
      monitors.push(monitor(pid, paths[name], name));
    telemetryTimer = setInterval(() => {
      if (telemetryBusy) return;
      telemetryBusy = true;
      collectTelemetry(pool, tier, records)
        .catch((error) =>
          records.push({ kind: 'telemetry_error', message: error.message, concurrency: tier }),
        )
        .finally(() => {
          telemetryBusy = false;
        });
    }, 500);
    await until(async () => {
      if (worker.exitCode !== null)
        throw new Error('The benchmark Worker stopped before snapshot readiness.');
      const result = await pool.query(
        'SELECT input_state,candle_count FROM search_snapshots WHERE id IN (SELECT snapshot_id FROM search_sessions WHERE id=ANY($1::uuid[]))',
        [accounts.map((account) => account.sessionId)],
      );
      if (result.rows.some((row) => row.input_state === 'failed'))
        throw new Error('A benchmark candle snapshot failed.');
      if (
        result.rows.some(
          (row) => row.input_state === 'ready' && Number(row.candle_count) !== 100000,
        )
      )
        throw new Error('The benchmark snapshot must contain 100000 candles.');
      return (
        result.rows.length === accounts.length &&
        result.rows.every((row) => row.input_state === 'ready')
      );
    }, 'Snapshot readiness');
    running = true;
    if (tier === 8) {
      readLoop = (async () => {
        while (running) {
          for (const account of accounts) {
            let detailRevision;
            for (const suffix of ['', '/leaderboard']) {
              if (suffix !== '' && detailRevision === undefined) continue;
              try {
                let result = await request(
                  account,
                  suffix === ''
                    ? `/api/search/sessions/${account.sessionId}`
                    : buildLeaderboardPath(account.sessionId, detailRevision, configuration.topK),
                );
                const logicalStart = performance.now() - result.durationMs;
                for (
                  let retry = 0;
                  suffix !== '' && result.status === 409 && retry < 10;
                  retry += 1
                ) {
                  records.push({
                    kind: 'http_revision_conflict',
                    concurrency: tier,
                    sessionId: account.sessionId,
                    status: result.status,
                    durationMs: result.durationMs,
                    at: result.receivedAt,
                  });
                  const refreshed = requireStatus(
                    await request(account, `/api/search/sessions/${account.sessionId}`),
                    200,
                    'Leaderboard revision refresh',
                  );
                  result = await request(
                    account,
                    buildLeaderboardPath(
                      account.sessionId,
                      refreshed.session.eventRevision,
                      configuration.topK,
                    ),
                  );
                }
                result.durationMs = performance.now() - logicalStart;
                reads.push({
                  kind: 'http_read',
                  concurrency: tier,
                  sessionId: account.sessionId,
                  path: suffix || '/detail',
                  status: result.status,
                  durationMs: result.durationMs,
                  at: result.receivedAt,
                });
                if (suffix === '' && result.status === 200) {
                  detailRevision = result.data.session.eventRevision;
                  observations.push(checkQa08Fields(result.data, result.receivedAt));
                }
                const returned = suffix === '' ? result.data.leaderboard?.items : result.data.items;
                if (returned?.some((item) => item.sessionId !== account.sessionId))
                  records.push({
                    kind: 'leakage',
                    concurrency: tier,
                    sessionId: account.sessionId,
                  });
              } catch (error) {
                reads.push({
                  kind: 'http_read',
                  concurrency: tier,
                  sessionId: account.sessionId,
                  status: 0,
                  durationMs: 30000,
                  error: error.message,
                });
              }
            }
          }
          await delay(1500);
        }
      })();
      controlLoop = (async () => {
        for (const account of accounts) {
          if (!running) break;
          const startAt = Date.now();
          for (const action of ['pause', 'resume']) {
            if (action === 'resume')
              await until(async () => {
                const observed = (
                  await request(account, `/api/search/sessions/${account.sessionId}`)
                ).data.session?.status;
                if (observed === 'paused')
                  records.push({
                    kind: 'control_observation',
                    concurrency: tier,
                    sessionId: account.sessionId,
                    status: observed,
                    at: Date.now(),
                  });
                return observed === 'paused';
              }, 'Pause drain');
            const detail = requireStatus(
              await request(account, `/api/search/sessions/${account.sessionId}`),
              200,
              'Control detail',
            );
            const result = await request(
              account,
              `/api/search/sessions/${account.sessionId}/${action}`,
              { expectedCommandRevision: detail.session.commandRevision },
            );
            controls.push({
              kind: 'http_control',
              concurrency: tier,
              action,
              sessionId: account.sessionId,
              status: result.status,
              durationMs: result.durationMs,
              at: result.receivedAt,
              sessionStatus: result.data.session?.status,
            });
            requireStatus(result, 200, action);
            if (action === 'resume' && result.data.session?.status !== 'running')
              throw new Error('The resumed Search session must be running.');
          }
          controlWindows.push({ sessionId: account.sessionId, startAt, endAt: Date.now() });
        }
      })().catch((error) => {
        controlFailure = error;
        running = false;
      });
    }
    const perAccount = batch / accounts.length;
    await until(
      async () => {
        assertProcessRunning(worker, 'Worker');
        assertProcessRunning(api, 'API');
        if (controlFailure) throw controlFailure;
        const result = await pool.query(
          'SELECT id,status,accepted_sequence FROM search_sessions WHERE id=ANY($1::uuid[])',
          [accounts.map((account) => account.sessionId)],
        );
        if (result.rows.some((row) => row.status === 'failed'))
          throw new Error('A benchmark Search session failed.');
        return result.rows.every((row) => Number(row.accepted_sequence) >= perAccount);
      },
      'Measured candidate batch',
      900000,
      250,
    );
    await controlLoop;
    running = false;
    await readLoop;
    if (controlFailure) throw controlFailure;
    const candidates = (
      await pool.query(
        `SELECT c.*,a.attempt_token,a.started_at,a.completed_at,a.created_at AS admitted_at,a.outcome,p.acquired_at
      FROM search_candidates c JOIN search_attempts a ON a.candidate_id=c.id AND a.attempt_no=c.accepted_attempt_no
      LEFT JOIN search_permits p ON p.attempt_token=a.attempt_token
      WHERE c.session_id=ANY($1::uuid[]) AND c.sequence<=$2 ORDER BY c.session_id,c.sequence`,
        [accounts.map((account) => account.sessionId), perAccount],
      )
    ).rows;
    if (candidates.length !== batch)
      throw new Error('The measured candidate prefix is incomplete.');
    await until(
      () => {
        const available = lines(paths.timing);
        return candidates.every((candidate) =>
          available.some((row) => row.kind === 'thread' && row.token === candidate.attempt_token),
        );
      },
      'Buffered thread timing',
      10000,
      50,
    );
    const timing = lines(paths.timing);
    const stageSamples = candidates.map((candidate) => {
      const thread = timing.find(
        (row) => row.kind === 'thread' && row.token === candidate.attempt_token,
      );
      const handler = timing.find(
        (row) => row.kind === 'handler_start' && row.token === candidate.attempt_token,
      );
      if (!thread || !handler || thread.candleCount !== 100000)
        throw new Error('A measured candidate has no matching thread timing.');
      return {
        kind: 'candidate',
        concurrency: tier,
        id: candidate.id,
        sessionId: candidate.session_id,
        sequence: Number(candidate.sequence),
        token: candidate.attempt_token,
        admittedAt: candidate.admitted_at.toISOString(),
        acceptedAt: candidate.accepted_at.toISOString(),
        blockCount:
          candidate.definition_json.kind === 'composite'
            ? candidate.definition_json.blocks.length
            : 1,
        outcome: candidate.outcome,
        queueDispatchWaitMs: Math.max(0, handler.at - candidate.admitted_at.getTime()),
        admittedBacklogMs: Math.max(
          0,
          Date.parse(handler.enqueuedAt) - candidate.admitted_at.getTime(),
        ),
        queueDeliveryMs: Math.max(0, handler.at - Date.parse(handler.enqueuedAt)),
        handlerSqlMs: timing
          .filter((row) => row.kind === 'sql' && row.token === candidate.attempt_token)
          .reduce((sum, row) => sum + row.durationMs, 0),
        permitWaitMs: Math.max(0, candidate.acquired_at.getTime() - handler.at),
        workerThreadMs: thread.workerThreadMs,
        dbCommitMs: Math.max(0, candidate.accepted_at.getTime() - thread.endAt),
        turnaroundMs: candidate.accepted_at.getTime() - candidate.admitted_at.getTime(),
        threadStartAt: thread.startAt,
        threadEndAt: thread.endAt,
      };
    });
    const startAt = Math.min(...candidates.map((candidate) => candidate.admitted_at.getTime()));
    const endAt = Math.max(...candidates.map((candidate) => candidate.accepted_at.getTime()));
    const queueAttribution = computeQueueAttribution(stageSamples);
    const globalSqlMs = timing
      .filter((row) => row.kind === 'sql' && row.startAt >= startAt && row.endAt <= endAt)
      .reduce((sum, row) => sum + row.durationMs, 0);
    const deliveryMs = stageSamples.reduce((sum, row) => sum + row.queueDeliveryMs, 0);
    const threadMs = stageSamples.reduce((sum, row) => sum + row.workerThreadMs, 0);
    queueAttribution.allWorkerSqlMs = globalSqlMs;
    queueAttribution.deliveryPlusAllSqlUpperBoundRatio =
      (deliveryMs + globalSqlMs) / (deliveryMs + globalSqlMs + threadMs);
    queueAttribution.limitations =
      'All Worker SQL includes send, acknowledgement, heartbeat, coordinator, and maintenance. Delivery can overlap queue SQL, so the combined ratio is conservative. Thread intervals include startup and message transport.';
    const duplicate = await pool.query(
      'SELECT count(*) AS count FROM (SELECT session_id,sequence FROM search_candidates WHERE session_id=ANY($1::uuid[]) GROUP BY session_id,sequence HAVING count(*)>1) d',
      [accounts.map((account) => account.sessionId)],
    );
    const ownership = await pool.query(
      'SELECT count(*) AS count FROM search_candidates c JOIN search_sessions s ON s.id=c.session_id WHERE c.session_id=ANY($1::uuid[]) AND c.user_id<>s.user_id',
      [accounts.map((account) => account.sessionId)],
    );
    let crossAccountAccess = 0;
    for (const account of accounts) {
      for (const other of accounts.filter((item) => item.id !== account.id)) {
        const result = await request(account, `/api/search/sessions/${other.sessionId}`);
        if (result.status !== 404) crossAccountAccess += 1;
      }
    }
    for (const account of accounts) {
      const detail = requireStatus(
        await request(account, `/api/search/sessions/${account.sessionId}`),
        200,
        'Final detail',
      );
      observations.push(checkQa08Fields(detail, Date.now()));
      if (['running', 'pausing', 'paused'].includes(detail.session.status))
        requireStatus(
          await request(account, `/api/search/sessions/${account.sessionId}/stop`, {
            expectedCommandRevision: detail.session.commandRevision,
          }),
          200,
          'Stop',
        );
    }
    await until(
      async () =>
        Number(
          (
            await pool.query(
              "SELECT count(*) AS count FROM search_permits WHERE session_id=ANY($1::uuid[]) AND state IN ('held','quarantined')",
              [accounts.map((account) => account.sessionId)],
            )
          ).rows[0].count,
        ) === 0,
      'Stopped evaluation permits',
      120000,
    );
    const readSummary = httpSummary(reads);
    const controlSummary = httpSummary(controls);
    const result = {
      concurrency: tier,
      accounts: accounts.length,
      candidates: batch,
      wallMs: endAt - startAt,
      measurementStartAt: new Date(startAt).toISOString(),
      measurementEndAt: new Date(endAt).toISOString(),
      perAccountPrefix: perAccount,
      sessionIds: accounts.map((account) => account.sessionId),
      controlWindows,
      apiRead: readSummary,
      controlAck: controlSummary,
      qa21Passed:
        tier !== 8
          ? null
          : readSummary.count > 0 &&
            readSummary.p95Ms < 500 &&
            readSummary.errors === 0 &&
            controlSummary.count === 8 &&
            controlSummary.p95Ms < 1000 &&
            controlSummary.errors === 0,
      qa08Passed: observations.length > 0 && observations.every((item) => item.passed),
      qa08Samples: observations,
      duplicateSequences: Number(duplicate.rows[0].count),
      crossAccountViolations:
        Number(ownership.rows[0].count) +
        crossAccountAccess +
        records.filter((row) => row.kind === 'leakage' && row.concurrency === tier).length,
      stageBreakdown: computeStageBreakdown(stageSamples),
      queueAttribution,
      evaluationFailures: stageSamples.filter((sample) => sample.outcome !== 'success').length,
    };
    records.push(...stageSamples);
    return result;
  } finally {
    running = false;
    clearInterval(telemetryTimer);
    await Promise.allSettled([readLoop, controlLoop]);
    await stop(worker);
    await stop(api);
    await Promise.all(monitors.map(stop));
    records.push(
      ...reads,
      ...controls,
      ...lines(paths.timing).map((row) => ({ ...row, concurrency: tier })),
    );
    for (const name of ['api', 'worker', 'driver', 'event-loop'])
      records.push(
        ...lines(paths[name]).map((row) => ({
          kind: name === 'event-loop' ? 'event_loop' : 'process',
          concurrency: tier,
          ...row,
        })),
      );
    while (telemetryBusy) await delay(20);
    assertStopped([worker, api, ...monitors]);
    records.push({
      kind: 'process_cleanup',
      concurrency: tier,
      passed: true,
      pids: [worker, api, ...monitors].filter(Boolean).map((child) => child.pid),
    });
  }
}

async function main() {
  process.loadEnvFile(resolve(root, '.env'));
  const tiers = (process.argv.find((arg) => arg.startsWith('--tiers='))?.split('=')[1] ?? '1,2,4,8')
    .split(',')
    .map(Number);
  const batch = Number(
    process.argv.find((arg) => arg.startsWith('--candidates-per-tier='))?.split('=')[1] ?? 64,
  );
  const dryRun = process.argv.includes('--dry-run');
  if (
    tiers.length === 0 ||
    tiers.some((tier) => ![1, 2, 4, 8].includes(tier)) ||
    new Set(tiers).size !== tiers.length ||
    !Number.isSafeInteger(batch) ||
    batch < 1 ||
    tiers.some((tier) => batch % Math.max(1, tier / 2) !== 0)
  )
    throw new RangeError('Tiers require valid concurrency values and equal account batches.');
  const cache = resolve(root, 'node_modules/.cache/discovery-scaling', randomUUID());
  const output = dryRun
    ? cache
    : resolve(
        root,
        process.argv.find((arg) => arg.startsWith('--output='))?.slice('--output='.length) ??
          'docs/testing/evidence/discovery/scaling-and-isolation-v1',
      );
  mkdirSync(cache, { recursive: true });
  mkdirSync(output, { recursive: true });
  await Promise.all([assertPortFree(3014), assertPortFree(3114)]);
  for (const entry of [
    'apps/api/dist/index.js',
    'apps/worker/dist/index.js',
    'packages/engine/dist/search-engine-artifact.mjs',
  ])
    if (!existsSync(resolve(root, entry)))
      throw new Error(`The compiled entry is missing: ${entry}.`);
  const artifact = readFileSync(resolve(root, 'packages/engine/dist/search-engine-artifact.mjs'));
  const artifactDigest = createHash('sha256').update(artifact).digest('hex');
  const compiledBundles = compiledBundleDigests();
  const target = new URL(process.env.DATABASE_URL);
  target.pathname = `${target.pathname.replace(/\/$/, '')}_perf_discovery`;
  const dbName = target.pathname.slice(1);
  if (!/^[a-zA-Z0-9_]+_perf_discovery$/.test(dbName))
    throw new Error('The isolated database name is invalid.');
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',
      [dbName],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }
  const pool = new pg.Pool({ connectionString: target.href, max: 6 });
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    LOG_LEVEL: 'info',
    DATABASE_URL: target.href,
    DATABASE_POOL_MAX: '20',
    API_PORT: '3014',
    BETTER_AUTH_URL: apiOrigin,
    BETTER_AUTH_SECRET: 'discovery-perf-local-secret-at-least-32-chars',
    RESEND_API_KEY: 're_discovery_perf_unused',
    EMAIL_FROM: 'Discovery Perf <perf@example.test>',
    RIVER_API_KEY: 'river_discovery_perf_unused',
    BACKTEST_WORKER_CONCURRENCY: '1',
  };
  delete env.GOOGLE_CLIENT_ID;
  delete env.GOOGLE_CLIENT_SECRET;
  const records = [];
  const results = [];
  const attemptedTiers = [];
  let stub;
  let failure;
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: resolve(root, 'apps/api/drizzle'),
    });
    stub = await startStub();
    const passwordHash = await hashPassword('discovery-perf-password-2026');
    const postgres = (await pool.query('SHOW server_version')).rows[0].server_version;
    json(resolve(output, 'manifest.json'), {
      recordedUtc: new Date().toISOString(),
      gitHead: git(['rev-parse', 'HEAD']),
      dirtyPaths: git(['status', '--short']).split('\n'),
      host: {
        os: platform(),
        release: release(),
        cpu: cpus()[0].model,
        logicalCores: cpus().length,
        ramBytes: totalmem(),
        node: process.version,
        pnpm: execFileSync('cmd.exe', ['/d', '/s', '/c', 'pnpm --version'], {
          encoding: 'utf8',
        }).trim(),
        postgres,
      },
      artifactDigest,
      compiledBundles,
      database: dbName,
      apiPort: 3014,
      klinePort: 3114,
      tiers: tiers.map((concurrency) => ({ concurrency, accounts: Math.max(1, concurrency / 2) })),
      candidatesPerTier: batch,
      candleCount: 100000,
      seed,
      dryRun,
      configuration,
      evaluation,
      timing: {
        throughput:
          'First admitted candidate through last accepted candidate in equal per-account sequence prefixes. Includes control pauses at tier eight.',
        workerThreadMs:
          'Production thread postMessage through response. Includes startup, import, transport, and host scheduling.',
        queueDispatchWaitMs:
          'Attempt admission through pg-boss handler entry. Includes permit dispatch hold.',
        permitWaitMs: 'Handler entry through permit acquisition.',
        dbCommitMs:
          'Thread response through ledger acceptance timestamp. Includes completion, coordinator scheduling, and acceptance.',
        overheadRatio:
          'Sum of turnaround minus thread intervals divided by sum of turnaround. This is coordination overhead, not proof of a pg-boss bottleneck.',
      },
    });
    for (const tier of tiers) {
      attemptedTiers.push(tier);
      const result = await runTier(pool, tier, batch, env, cache, passwordHash, records);
      results.push(result);
      console.log(
        JSON.stringify({
          tier,
          candidates: result.candidates,
          wallMs: result.wallMs,
          qa21Passed: result.qa21Passed,
          overhead: result.stageBreakdown.queueAndDbOverheadRatio,
        }),
      );
    }
  } catch (error) {
    failure = error;
  } finally {
    await stub?.close();
    await pool.end();
    const scaled = results.some((tier) => tier.concurrency === 1)
      ? computeScalingSummary(results)
      : results.map((tier) => ({
          ...tier,
          candidatesPerMinute: (tier.candidates * 60000) / tier.wallMs,
          speedupVs1: null,
          scalingFactorVsIdeal: null,
          qa03Within120Percent: null,
          efficiencyPercent: null,
        }));
    const tier8 = scaled.find((tier) => tier.concurrency === 8);
    const zeroIntegrityViolations = scaled.every(
      (tier) => tier.duplicateSequences === 0 && tier.crossAccountViolations === 0,
    );
    const queueDecision = tier8
      ? evaluateQueueDecision({
          qa21Passed: tier8.qa21Passed,
          zeroIntegrityViolations,
          queueAndDbOverheadRatio: tier8.queueAttribution.deliveryPlusAllSqlUpperBoundRatio,
          queueAttributionValid: tier8.queueAttribution.queueAttributionValid,
        })
      : null;
    const artifactUnchanged =
      createHash('sha256')
        .update(readFileSync(resolve(root, 'packages/engine/dist/search-engine-artifact.mjs')))
        .digest('hex') === artifactDigest;
    const processTelemetry = summarizeProcesses(records);
    const summary = {
      benchmark: 'discovery-scaling-and-isolation',
      dryRun,
      complete: !failure && scaled.length === tiers.length,
      failure: failure?.message ?? null,
      tiers: scaled,
      attemptedTiers,
      qa03Passed: scaled.length > 0 && scaled.every((tier) => tier.qa03Within120Percent),
      qa08Passed: scaled.length > 0 && scaled.every((tier) => tier.qa08Passed),
      qa21Passed: tier8?.qa21Passed ?? null,
      zeroIntegrityViolations,
      artifactUnchanged,
      compiledBundlesUnchanged:
        JSON.stringify(compiledBundles) === JSON.stringify(compiledBundleDigests()),
      queueDecision,
      processCleanupPassed:
        records.filter((row) => row.kind === 'process_cleanup').length === attemptedTiers.length,
      processTelemetry,
      driverNotSaturated: processTelemetry
        .filter((row) => row.process === 'driver')
        .every((row) => row.sampleCount >= 2 && row.maxOneCoreCpuPercent < 80),
      queueDecisionAttribution:
        'The policy ratio includes intentional admitted backlog. A migration policy trigger does not establish pg-boss as the bottleneck.',
      limitations: [
        'Single local Windows host with concurrent work.',
        'Coordination overhead includes scheduler, snapshot, and artifact loading costs.',
        'Thread intervals include startup and message transport.',
        'Control pauses remain in tier-eight throughput. No Redis throughput is measured.',
      ],
    };
    writeFileSync(
      resolve(output, 'samples.jsonl'),
      records.map((record) => JSON.stringify(record)).join('\n') + '\n',
    );
    json(resolve(output, 'summary.json'), summary);
    console.log(
      JSON.stringify({
        output,
        complete: summary.complete,
        qa21Passed: summary.qa21Passed,
        queueDecision,
      }),
    );
    if (
      failure ||
      !artifactUnchanged ||
      (!dryRun &&
        (!summary.qa21Passed ||
          !summary.zeroIntegrityViolations ||
          queueDecision?.decision !== 'keep_pg_boss'))
    )
      process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
