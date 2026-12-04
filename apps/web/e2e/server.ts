// Starts one E2E server: `node --import tsx e2e/server.ts <main|withoutGoogle>`.
// Playwright runs this from `playwright.config.ts`; you do not run it by hand.
//
// Steps:
// 1. Drop and create the database of this server, then apply the migrations, so every run starts
//    with no accounts.
// 2. For `main`, start a deterministic local Binance kline HTTP stub on `127.0.0.1:<apiPort+100>`
//    and redirect `apps/worker` historical kline fetches to it so Backtest worker runs never call
//    live Binance.
// 3. Unless `RIVER_LIVE_TEST === 'true'`, start a deterministic local River AI HTTP stub on
//    `127.0.0.1:<apiPort+101>` for `main` and point `apps/api` at it. In live mode, load root
//    `.env` when `RIVER_API_KEY` is unset and pass River AI settings through to `apps/api`.
// 4. Start API, Worker (`main`), and Web with `VITE_API_MOCKING=false` and the ports and settings
//    from `E2E_SERVERS` in `environment.ts`. Resend is turned off so emails print to console.
// 5. Copy the combined console output to `server.consoleLog` and stop all child processes and stub
//    servers cleanly on exit.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { E2E_SERVERS, type E2eServer, e2eDatabase, originOf } from './environment';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const rootEnvFile = new URL('../../../.env', import.meta.url);
const shell = process.platform === 'win32';
const isRiverLiveMode = process.env.RIVER_LIVE_TEST === 'true';
const DEFAULT_RIVER_BASE_URL = 'https://api.river.ai/v1';
const DEFAULT_RIVER_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash-1017';

const name = process.argv[2] ?? 'main';

if (!(name in E2E_SERVERS)) {
  throw new Error(
    `Unknown E2E server "${name}". Use one of: ${Object.keys(E2E_SERVERS).join(', ')}.`,
  );
}
const server: E2eServer = E2E_SERVERS[name as keyof typeof E2E_SERVERS];
const isMain = name === 'main';

const INTERVAL_MS: Record<string, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

const PAIR_BASE_PRICE: Record<string, number> = {
  BTCUSDT: 50_000,
  ETHUSDT: 3_000,
  SOLUSDT: 150,
};

type BinanceKlineTuple = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  number,
  string,
  string,
  string,
];

function buildDeterministicKlines(
  symbol: string,
  interval: string,
  startTime: number,
  endTime: number,
  limit: number,
): BinanceKlineTuple[] {
  const stepMs = INTERVAL_MS[interval] ?? 300_000;
  const base = PAIR_BASE_PRICE[symbol] ?? 50_000;
  const maxRows = Math.max(1, Math.min(1_000, Number.isFinite(limit) ? Math.floor(limit) : 1_000));
  const firstOpenTime = Math.ceil(startTime / stepMs) * stepMs;
  const rows: BinanceKlineTuple[] = [];

  for (let offset = 0; offset < maxRows; offset += 1) {
    const openTime = firstOpenTime + offset * stepMs;

    if (openTime > endTime) break;
    const index = Math.floor(openTime / stepMs);
    const prevWave =
      Math.sin(((index - 1) * 2 * Math.PI) / 48) * 0.06 +
      Math.sin(((index - 1) * 2 * Math.PI) / 14) * 0.025;
    const wave =
      Math.sin((index * 2 * Math.PI) / 48) * 0.06 + Math.sin((index * 2 * Math.PI) / 14) * 0.025;
    const open = base * (1 + prevWave);
    const close = base * (1 + wave);
    const high = Math.max(open, close) * 1.004;
    const low = Math.min(open, close) * 0.996;
    const volume = 120 + (Math.abs(index) % 40) * 3.5;

    rows.push([
      openTime,
      open.toFixed(2),
      high.toFixed(2),
      low.toFixed(2),
      close.toFixed(2),
      volume.toFixed(2),
      openTime + stepMs - 1,
      '0',
      0,
      '0',
      '0',
      '0',
    ]);
  }

  return rows;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  if (res.writableEnded) return;
  res.writeHead(statusCode, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];

  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }

  if (chunks.length === 0) return null;

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return null;
  }
}

async function startCandleStub(port: number): Promise<{ server: Server; origin: string }> {
  let hold = false;
  let failStatus: number | null = null;
  let requests = 0;
  const unexpectedHosts: string[] = [];
  const heldWaiters = new Set<() => void>();

  function releaseAll(): void {
    const waiters = [...heldWaiters];

    heldWaiters.clear();

    for (const release of waiters) release();
  }

  const stubServer = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${String(port)}`);

      if (req.method === 'POST' && url.pathname === '/__e2e/candles/hold') {
        hold = true;
        sendJson(res, 200, { ok: true });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/__e2e/candles/release') {
        hold = false;
        releaseAll();
        sendJson(res, 200, { ok: true });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/__e2e/candles/fail') {
        const body = (await readJsonBody(req)) as { status?: unknown } | null;

        failStatus =
          typeof body?.status === 'number' && Number.isInteger(body.status) ? body.status : 503;
        sendJson(res, 200, { ok: true, status: failStatus });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/__e2e/candles/reset') {
        hold = false;
        failStatus = null;
        requests = 0;
        unexpectedHosts.length = 0;
        releaseAll();
        sendJson(res, 200, { ok: true });

        return;
      }

      if (req.method === 'GET' && url.pathname === '/__e2e/candles/state') {
        sendJson(res, 200, { requests, heldCount: heldWaiters.size, unexpectedHosts });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/__e2e/candles/unexpected') {
        const body = (await readJsonBody(req)) as { url?: unknown } | null;

        if (typeof body?.url === 'string') unexpectedHosts.push(body.url);
        sendJson(res, 200, { ok: true });

        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/v3/klines') {
        requests += 1;

        if (hold) {
          const aborted = await new Promise<boolean>((resolve) => {
            const onClose = () => {
              if (res.writableEnded) return;
              heldWaiters.delete(onRelease);
              resolve(true);
            };
            const onRelease = () => {
              res.off('close', onClose);
              heldWaiters.delete(onRelease);
              resolve(false);
            };

            heldWaiters.add(onRelease);
            res.once('close', onClose);
          });

          if (aborted || res.writableEnded) return;
        }

        if (failStatus !== null) {
          sendJson(res, failStatus, { error: 'Injected candle stub error' });

          return;
        }
        const symbol = url.searchParams.get('symbol') ?? 'BTCUSDT';
        const interval = url.searchParams.get('interval') ?? '5m';
        const startTime = Number(url.searchParams.get('startTime') ?? '0');
        const endTime = Number(url.searchParams.get('endTime') ?? '0');
        const limit = Number(url.searchParams.get('limit') ?? '1000');
        const rows = buildDeterministicKlines(symbol, interval, startTime, endTime, limit);

        sendJson(res, 200, rows);

        return;
      }
      sendJson(res, 404, { error: 'Not found' });
    })();
  });

  await new Promise<void>((resolve, reject) => {
    stubServer.once('error', reject);
    stubServer.listen(port, '127.0.0.1', () => {
      stubServer.off('error', reject);
      resolve();
    });
  });

  return { server: stubServer, origin: `http://127.0.0.1:${String(port)}` };
}

type RiverStubMode = 'rule_set' | 'missing_exit' | 'no_strategy' | 'invalid_json' | 'unavailable';

function isRiverStubMode(value: unknown): value is RiverStubMode {
  return (
    value === 'rule_set' ||
    value === 'missing_exit' ||
    value === 'no_strategy' ||
    value === 'invalid_json' ||
    value === 'unavailable'
  );
}

function readLastUserMessage(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('messages' in body)) return '';
  const messages = (body as { messages?: unknown }).messages;

  if (!Array.isArray(messages)) return '';

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const entry = messages[index] as { role?: unknown; content?: unknown } | undefined;

    if (entry?.role === 'user' && typeof entry.content === 'string') return entry.content;
  }

  return '';
}

function buildRuleSetPayload(userText: string): Record<string, unknown> {
  if (/MA\(20\)[\s\S]*MA\(50\)/i.test(userText)) {
    return {
      hasStrategy: true,
      definition: {
        kind: 'rule_set',
        entryLong: {
          op: 'and',
          conditions: [
            {
              kind: 'ma_compare',
              maType: 'sma',
              fastPeriod: 20,
              slowPeriod: 50,
              operator: 'cross_above',
            },
          ],
        },
        entryShort: null,
        exitLong: {
          op: 'and',
          conditions: [
            {
              kind: 'ma_compare',
              maType: 'sma',
              fastPeriod: 20,
              slowPeriod: 50,
              operator: 'cross_below',
            },
          ],
        },
        exitShort: null,
        allowShort: false,
        stopLossPercent: 5,
        takeProfitPercent: 10,
      },
      longRules: ['LONG when MA(20) crosses above MA(50)'],
      shortRules: [],
      exitRules: ['Exit LONG when MA(20) crosses below MA(50)'],
      riskSummary: 'Stop loss 5% · take profit 10%',
      timeframe: '4h',
      timeframeAssumed: false,
      pairs: 'All USDT pairs, spot',
      pairsAssumed: true,
      assumptions: ['No pairs specified, so all USDT spot pairs are assumed.'],
      notConverted: [],
      suggestedName: 'MA20_50_LONG_SL5_TP10',
      suggestedTags: ['MA', 'Trend'],
      missingEntry: false,
      missingExit: false,
    };
  }

  return {
    hasStrategy: true,
    definition: {
      kind: 'rule_set',
      entryLong: {
        op: 'and',
        conditions: [
          { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 30 },
          {
            op: 'or',
            conditions: [
              {
                kind: 'bollinger_band',
                period: 20,
                stdDevMultiplier: 2,
                band: 'lower',
                operator: 'below_or_equal',
              },
              {
                kind: 'support_resistance',
                lookback: 20,
                tolerancePercent: 1,
                condition: 'near_support',
              },
            ],
          },
        ],
      },
      entryShort: {
        op: 'and',
        conditions: [
          { kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 70 },
          {
            kind: 'bollinger_band',
            period: 20,
            stdDevMultiplier: 2,
            band: 'upper',
            operator: 'above_or_equal',
          },
        ],
      },
      exitLong: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'cross_above', threshold: 55 }],
      },
      exitShort: {
        op: 'and',
        conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'cross_below', threshold: 45 }],
      },
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 4,
    },
    longRules: [
      'LONG when RSI(14) is below 30 and (close is under lower Bollinger Band(20, 2) or near support)',
    ],
    shortRules: ['SHORT when RSI(14) is above 70 and close is above upper Bollinger Band(20, 2)'],
    exitRules: [
      'Exit LONG when RSI(14) crosses above 55',
      'Exit SHORT when RSI(14) crosses below 45',
    ],
    riskSummary: 'Stop loss 2% · take profit 4%',
    timeframe: '4h',
    timeframeAssumed: false,
    pairs: 'All USDT pairs, spot',
    pairsAssumed: true,
    assumptions: ['No pairs specified, so all USDT spot pairs are assumed.'],
    notConverted: ['MACD histogram'],
    suggestedName: 'RSI_BB_SR_RULESET_SL2_TP4',
    suggestedTags: ['RSI', 'Bollinger', 'Mean Reversion'],
    missingEntry: false,
    missingExit: false,
  };
}

function buildMissingExitPayload(): Record<string, unknown> {
  return {
    hasStrategy: true,
    definition: null,
    longRules: ['LONG when RSI(14) is below 30'],
    shortRules: [],
    exitRules: [],
    riskSummary: 'No stop loss or take profit specified.',
    timeframe: '1h',
    timeframeAssumed: true,
    pairs: 'All USDT pairs, spot',
    pairsAssumed: true,
    assumptions: [
      'No timeframe given, so 1h is assumed.',
      'No pairs specified, so all USDT spot pairs are assumed.',
    ],
    notConverted: [],
    suggestedName: 'RSI_LONG_NO_EXIT',
    suggestedTags: ['RSI'],
    missingEntry: false,
    missingExit: true,
  };
}

function buildChatCompletionEnvelope(content: string): Record<string, unknown> {
  return {
    model: DEFAULT_RIVER_MODEL,
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 120, completion_tokens: 180, total_tokens: 300 },
  };
}

async function startRiverStub(port: number): Promise<{ server: Server; origin: string }> {
  let mode: RiverStubMode = 'rule_set';

  const stubServer = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${String(port)}`);

      if (req.method === 'POST' && url.pathname === '/__e2e/river/mode') {
        const body = (await readJsonBody(req)) as { mode?: unknown } | null;

        if (!isRiverStubMode(body?.mode)) {
          sendJson(res, 400, { error: 'Invalid river stub mode.' });

          return;
        }
        mode = body.mode;
        sendJson(res, 200, { ok: true, mode });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/__e2e/river/reset') {
        mode = 'rule_set';
        sendJson(res, 200, { ok: true, mode });

        return;
      }

      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        const body = await readJsonBody(req);

        if (mode === 'unavailable') {
          sendJson(res, 503, { error: { message: 'Injected River AI outage.' } });

          return;
        }

        if (mode === 'invalid_json') {
          sendJson(res, 200, buildChatCompletionEnvelope('{not valid json'));

          return;
        }

        if (mode === 'no_strategy') {
          sendJson(res, 200, buildChatCompletionEnvelope(JSON.stringify({ hasStrategy: false })));

          return;
        }

        if (mode === 'missing_exit') {
          sendJson(
            res,
            200,
            buildChatCompletionEnvelope(JSON.stringify(buildMissingExitPayload())),
          );

          return;
        }
        const userText = readLastUserMessage(body);

        sendJson(
          res,
          200,
          buildChatCompletionEnvelope(JSON.stringify(buildRuleSetPayload(userText))),
        );

        return;
      }
      sendJson(res, 404, { error: 'Not found' });
    })();
  });

  await new Promise<void>((resolve, reject) => {
    stubServer.once('error', reject);
    stubServer.listen(port, '127.0.0.1', () => {
      stubServer.off('error', reject);
      resolve();
    });
  });

  return { server: stubServer, origin: `http://127.0.0.1:${String(port)}` };
}

function resolveLiveRiverEnv(): {
  RIVER_API_KEY: string;
  RIVER_BASE_URL: string;
  RIVER_MODEL: string;
} {
  if (!process.env.RIVER_API_KEY?.trim() && existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
  const apiKey = process.env.RIVER_API_KEY?.trim() ?? '';

  if (apiKey === '') {
    throw new Error('RIVER_API_KEY is missing in environment and .env for RIVER_LIVE_TEST=true.');
  }

  return {
    RIVER_API_KEY: apiKey,
    RIVER_BASE_URL: process.env.RIVER_BASE_URL?.trim() || DEFAULT_RIVER_BASE_URL,
    RIVER_MODEL: process.env.RIVER_MODEL?.trim() || DEFAULT_RIVER_MODEL,
  };
}

function buildWorkerPreloadUrl(candleStubOrigin: string): string {
  const source = [
    `const stubOrigin = ${JSON.stringify(candleStubOrigin)};`,
    `const realFetch = globalThis.fetch.bind(globalThis);`,
    `globalThis.fetch = async (input, init) => {`,
    `  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;`,
    `  const parsed = new URL(raw);`,
    `  if (parsed.hostname === 'api.binance.com' && parsed.pathname === '/api/v3/klines') {`,
    `    return realFetch(new URL('/api/v3/klines' + parsed.search, stubOrigin), init);`,
    `  }`,
    `  if (parsed.origin === stubOrigin) return realFetch(input, init);`,
    `  void realFetch(new URL('/__e2e/candles/unexpected', stubOrigin), {`,
    `    method: 'POST',`,
    `    headers: { 'content-type': 'application/json' },`,
    `    body: JSON.stringify({ url: parsed.origin }),`,
    `  }).catch(() => undefined);`,
    `  throw new TypeError('Blocked unexpected outbound fetch from E2E worker: ' + parsed.origin);`,
    `};`,
  ].join('\n');

  return `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
}

async function recreateDatabase() {
  const { adminUrl, url, name: database } = e2eDatabase(server);
  const quoted = `"${database.replaceAll('"', '""')}"`;
  const admin = new pg.Client({ connectionString: adminUrl });

  await admin.connect();

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${quoted}`);
  } finally {
    await admin.end();
  }
  const migration = spawnSync('pnpm', ['db:migrate'], {
    cwd: root,
    shell,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });

  if (migration.status !== 0) throw new Error(`Migration of the database ${database} failed.`);

  return url;
}

function killProcessTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return;

  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });

    return;
  }
  child.kill('SIGTERM');
}

const riverEnv = isRiverLiveMode
  ? resolveLiveRiverEnv()
  : {
      RIVER_BASE_URL: `http://127.0.0.1:${String(E2E_SERVERS.main.apiPort + 101)}/v1`,
      RIVER_API_KEY: 'e2e-test-river-key',
      RIVER_MODEL: DEFAULT_RIVER_MODEL,
    };

const databaseUrl = await recreateDatabase();

mkdirSync(dirname(server.consoleLog), { recursive: true });
const consoleLog = createWriteStream(server.consoleLog, { flags: 'w' });

const candleStub = isMain ? await startCandleStub(server.apiPort + 100) : null;
const riverStub = isMain && !isRiverLiveMode ? await startRiverStub(server.apiPort + 101) : null;

const apiOrigin = `http://localhost:${String(server.apiPort)}`;
// A variable set here wins over the same variable in .env, also when the value is empty.
const sharedEnv: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: databaseUrl,
  WEB_PORT: String(server.webPort),
  VITE_API_MOCKING: 'false',
  VITE_CACHE_DIR: `node_modules/.vite-e2e-${name}`,
  API_PORT: String(server.apiPort),
  API_PROXY_TARGET: apiOrigin,
  BETTER_AUTH_URL: originOf(server),
  GOOGLE_CLIENT_ID: server.google ? 'e2e-google-client-id' : '',
  GOOGLE_CLIENT_SECRET: server.google ? 'e2e-google-client-secret' : '',
  RESEND_API_KEY: '',
  EMAIL_FROM: '',
  ...riverEnv,
};

const children: ChildProcess[] = [];

function registerChild(child: ChildProcess): void {
  children.push(child);

  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    stream.on('data', (chunk: Buffer) => {
      consoleLog.write(chunk);
      process.stdout.write(chunk);
    });
  }
}

registerChild(
  spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: join(root, 'apps/api'),
    env: sharedEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
);

if (candleStub !== null) {
  registerChild(
    spawn(
      process.execPath,
      ['--import', buildWorkerPreloadUrl(candleStub.origin), '--import', 'tsx', 'src/index.ts'],
      {
        cwd: join(root, 'apps/worker'),
        env: sharedEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ),
  );
}

registerChild(
  spawn('pnpm', ['--filter', '@crypto-force/web', 'dev'], {
    cwd: root,
    shell,
    env: sharedEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
);

let stopping = false;

function stop(exitCode = 0): void {
  if (stopping) return;
  stopping = true;

  if (candleStub !== null) {
    candleStub.server.closeAllConnections();
    candleStub.server.close();
  }

  if (riverStub !== null) {
    riverStub.server.closeAllConnections();
    riverStub.server.close();
  }

  for (const child of children) killProcessTree(child);
  consoleLog.end();
  process.exit(exitCode);
}

process.once('SIGINT', () => {
  stop(0);
});
process.once('SIGTERM', () => {
  stop(0);
});

for (const child of children) {
  child.once('exit', (code) => {
    if (!stopping) stop(code ?? 1);
  });
}
