// Starts one E2E server: `node --import tsx e2e/server.ts <main|withoutGoogle>`.
// Playwright runs this from `playwright.config.ts`; you do not run it by hand.
//
// Steps:
// 1. Drop and create the database of this server, then apply the migrations, so every run starts
//    with no accounts.
// 2. For `main`, start a deterministic local Binance kline HTTP stub on `127.0.0.1:<apiPort+100>`
//    and redirect `apps/worker` historical kline fetches to it so Backtest worker runs never call
//    live Binance.
// 3. Start API, Worker (`main`), and Web with `VITE_API_MOCKING=false` and the ports and settings
//    from `E2E_SERVERS` in `environment.ts`. Resend is turned off so emails print to console.
// 4. Copy the combined console output to `server.consoleLog` and stop all child processes cleanly
//    on exit.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { E2E_SERVERS, type E2eServer, e2eDatabase, originOf } from './environment';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const shell = process.platform === 'win32';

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

const databaseUrl = await recreateDatabase();
mkdirSync(dirname(server.consoleLog), { recursive: true });
const consoleLog = createWriteStream(server.consoleLog, { flags: 'w' });

const candleStub = isMain ? await startCandleStub(server.apiPort + 100) : null;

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
