import { createServer } from 'node:http';
import { BENCHMARK_SEED, generateSeededCandles } from './candles-fixture.mjs';

const ONE_MINUTE_MS = 60_000;
const MAX_KLINE_LIMIT = 1_000;

/**
 * Starts two hours before 2025-01-01T00:00:00Z so 101,000 1m candles cover
 * 2024-12-31 warmup bars, the full 100,800-candle 2025-01-01..2025-03-11 range,
 * and into 2025-03-12.
 */
const DEFAULT_KLINE_START_TIME_MS = Date.UTC(2024, 11, 31, 22, 0, 0);

const PAIR_CONFIGS = [
  { symbol: 'BTCUSDT', basePrice: 50_000, seed: BENCHMARK_SEED },
  { symbol: 'ETHUSDT', basePrice: 3_000, seed: BENCHMARK_SEED + 1 },
  { symbol: 'SOLUSDT', basePrice: 150, seed: BENCHMARK_SEED + 2 },
];

function buildKlineTuples({ count, startTimeMs, basePrice, seed }) {
  const candles = generateSeededCandles({
    count,
    timeframeMs: ONE_MINUTE_MS,
    startTimeMs,
    basePrice,
    seed,
  });
  return candles.map((candle) => [
    candle.openTime,
    candle.open.toFixed(4),
    candle.high.toFixed(4),
    candle.low.toFixed(4),
    candle.close.toFixed(4),
    candle.volume.toFixed(4),
    candle.openTime + ONE_MINUTE_MS - 1,
    '0',
    0,
    '0',
    '0',
    '0',
  ]);
}

function lowerBound(rows, targetOpenTime) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid][0] < targetOpenTime) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function upperBound(rows, targetOpenTime) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid][0] <= targetOpenTime) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function sendJson(res, statusCode, body) {
  if (res.writableEnded) return;
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  if (chunks.length === 0) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

export function buildWorkerFetchPreloadUrl(stubOrigin) {
  const source = [
    `const stubOrigin = ${JSON.stringify(stubOrigin)};`,
    `const realFetch = globalThis.fetch.bind(globalThis);`,
    `globalThis.fetch = async (input, init) => {`,
    `  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;`,
    `  const parsed = new URL(raw);`,
    `  if (parsed.origin === 'https://api.binance.com' && parsed.pathname === '/api/v3/klines') {`,
    `    return realFetch(new URL('/api/v3/klines' + parsed.search, stubOrigin), init);`,
    `  }`,
    `  if (parsed.origin === stubOrigin) return realFetch(input, init);`,
    `  throw new TypeError('Blocked unexpected outbound fetch from perf worker: ' + parsed.origin);`,
    `};`,
  ].join('\n');
  return `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
}

export async function startKlineStub({
  port = 3098,
  candleCount = 101_000,
  startTimeMs = DEFAULT_KLINE_START_TIME_MS,
} = {}) {
  const klinesByPair = new Map();
  for (const config of PAIR_CONFIGS) {
    klinesByPair.set(
      config.symbol,
      buildKlineTuples({
        count: candleCount,
        startTimeMs,
        basePrice: config.basePrice,
        seed: config.seed,
      }),
    );
  }

  let failPair = null;

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (req.method === 'POST' && url.pathname === '/__perf/fault') {
        const body = await readJsonBody(req);
        if (body === null || (body.failPair !== null && typeof body.failPair !== 'string')) {
          sendJson(res, 400, { error: 'failPair must be a pair string or null.' });
          return;
        }
        failPair = body.failPair;
        sendJson(res, 200, { ok: true, failPair });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/v3/klines') {
        const symbol = url.searchParams.get('symbol') ?? 'BTCUSDT';
        if (failPair !== null && symbol === failPair) {
          sendJson(res, 500, { error: 'Injected kline stub fault.', symbol });
          return;
        }

        const rows = klinesByPair.get(symbol);
        if (!rows) {
          sendJson(res, 200, []);
          return;
        }

        const startParam = url.searchParams.get('startTime');
        const endParam = url.searchParams.get('endTime');
        const limitParam = url.searchParams.get('limit');
        const rawStart = startParam !== null && startParam !== '' ? Number(startParam) : Number.NaN;
        const rawEnd = endParam !== null && endParam !== '' ? Number(endParam) : Number.NaN;
        const rawLimit = limitParam !== null && limitParam !== '' ? Number(limitParam) : Number.NaN;

        const start = Number.isFinite(rawStart) ? rawStart : 0;
        const end = Number.isFinite(rawEnd) ? rawEnd : Number.MAX_SAFE_INTEGER;
        const limit = Number.isFinite(rawLimit)
          ? Math.max(1, Math.min(MAX_KLINE_LIMIT, Math.floor(rawLimit)))
          : MAX_KLINE_LIMIT;

        const lo = lowerBound(rows, start);
        const hi = upperBound(rows, end);
        const sliceEnd = Math.min(hi, lo + limit);
        sendJson(res, 200, sliceEnd > lo ? rows.slice(lo, sliceEnd) : []);
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    })();
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  const boundPort = typeof address === 'object' && address !== null ? address.port : port;
  const origin = `http://127.0.0.1:${String(boundPort)}`;

  async function close() {
    server.closeAllConnections();
    await new Promise((resolveClose) => {
      server.close(() => {
        resolveClose();
      });
    });
  }

  return { server, origin, close };
}
