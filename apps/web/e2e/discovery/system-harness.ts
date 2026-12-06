// Test-only system harness for the Phase 5 Search convergence measurement.
// It starts the isolated Discovery server (PostgreSQL, API, Worker, Vite, Chromium), runs four
// Search sessions on 100,000 closed 1m candles each, and measures acceptance and control latency
// from the database trigger clock to the animation-frame render in two visible tabs per account.
// Nothing here is a production endpoint or export. Run it through `convergence-runner.ts`.
//
// Clock method: the trigger records `clock_timestamp()` before commit; pg_notify delivers after
// commit. Offsets map each remote clock to runner time, and latencyUpperBound uses the most
// conservative endpoints. Receipt time is kept in the raw record but is never the start.
//
// The harness has no fixed sleeps. It polls conditions with setInterval (`pollUntil`) and waits for
// rendered frames with Playwright `waitForFunction`.
import { randomUUID } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import {
  chromium,
  request,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import pg from 'pg';
import { loadEnv } from '../environment';
import { startE2eServer, type StartedE2eServer } from '../server';
import { latencyUpperBound, unionOffset, type ClockOffset } from './measurement';

const SEED = 7;
const ACCOUNT_COUNT = 4;
const PAGES_PER_ACCOUNT = 2;
const CANDIDATE_BUDGET = 10_000;
const EXPECTED_CANDLE_COUNT = 100_000;
const REQUIRED_WARMUP_BARS = 640;
const EVALUATION = {
  pair: 'BTCUSDT',
  timeframe: '1m',
  from: '2026-01-02',
  to: '2026-03-11',
  capitalUsd: 10_000,
  feePercent: 0.1,
  slippageBps: 5,
};
// Four strategy blocks. The 640-bar MA slow period sets requiredWarmupBars = 640, so
// 640 + 69 whole days of 1m candles = 100,000 published candles.
const CONFIGURATION = {
  method: 'random',
  seed: SEED,
  space: {
    blocks: [
      {
        kind: 'ma_crossover',
        parameters: {
          fastPeriod: [10, 20, 50],
          slowPeriod: [20, 50, REQUIRED_WARMUP_BARS],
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
  stopConditions: { candidates: CANDIDATE_BUDGET, timeMinutes: null, stagnantRounds: null },
  topK: 10,
};
const RENDER_TIMEOUT_MS = 15_000;
const CONTROL_SETTLE_TIMEOUT_MS = 180_000;
const SNAPSHOT_TIMEOUT_MS = 180_000;
const RECOVERY_TIMEOUT_MS = 120_000;
const EVENT_TIMEOUT_MS = 30_000;
const ACCEPTANCE_COLLECTION_TIMEOUT_MS = 600_000;
const SERIALIZER_SHIM_SCRIPT = `window.__name = window.__name || function (target) { return target; };`;
const RECORDER_SCRIPT = `(() => {
  const records = [];
  const highest = new Map();
  let lastSignature = null;
  let scheduled = false;
  window.__searchRollback = false;
  const read = () => {
    const root = document.querySelector('[data-search-session]');
    if (!root) return;
    const session = root.getAttribute('data-search-session') || '';
    const rev = root.getAttribute('data-search-revision') || '';
    const status = root.getAttribute('data-search-status') || '';
    const signature = session + '|' + rev + '|' + status;
    if (signature === lastSignature) return;
    lastSignature = signature;
    if (session) {
      try {
        const value = BigInt(rev === '' ? '0' : rev);
        const previous = highest.get(session);
        if (previous === undefined || value > previous) highest.set(session, value);
        else if (value < previous) window.__searchRollback = true;
      } catch {}
    }
    const rows = Array.from(root.querySelectorAll('table tbody tr')).map((row) => {
      const span = row.querySelector('th span');
      return span ? (span.textContent || '') : '';
    });
    records.push({ at: Date.now(), session: session, rev: rev, status: status, rows: rows });
    if (records.length > 5000) records.splice(0, 1000);
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; read(); });
  };
  const observer = new MutationObserver(schedule);
  window.__searchObservations = records;
  try {
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-search-session', 'data-search-revision', 'data-search-status'],
    });
  } catch {}
  schedule();
})();`;
const WS_PROXY_SCRIPT = `(() => {
  const Native = window.WebSocket;
  const frames = [];
  const instances = [];
  const Wrapped = new Proxy(Native, {
    construct(target, args) {
      const socket = Reflect.construct(target, args);
      instances.push(socket);
      socket.addEventListener('message', (event) => {
        if (typeof event.data === 'string') {
          frames.push(event.data);
          if (frames.length > 5000) frames.splice(0, 1000);
        }
      });
      return socket;
    },
  });
  window.WebSocket = Wrapped;
  window.__wsFrames = frames;
  window.__replayWsFrame = (data) => {
    for (const socket of instances) {
      if (socket.readyState === 1) {
        socket.dispatchEvent(new MessageEvent('message', { data: data }));
      }
    }
  };
})();`;

interface FrameRecord {
  at: number;
  session: string;
  rev: string;
  status: string;
  rows: string[];
}

interface RecorderWindow {
  __searchObservations?: FrameRecord[];
  __searchRollback?: boolean;
  __wsFrames?: string[];
  __replayWsFrame?: (data: string) => void;
}

interface DiagEvent {
  sessionId: string;
  eventRevision: string;
  commandRevision: string;
  acceptedSequence: string;
  evaluatedCount: string;
  failedCount: string;
  status: string;
  atMs: number;
  receiptMs: number;
}

interface RawSample {
  sessionId: string;
  eventRevision: string;
  kind: 'acceptance' | 'control';
  status: string;
  dbStartMs: number;
  receiptMs: number;
  tabRenderAt: [number, number];
  dbOffset: ClockOffset;
  browserOffset: ClockOffset;
  upperBoundMs: number;
  rollback: boolean;
}

interface ControlResponse {
  status: number;
  body: unknown;
}

interface InvalidSample {
  batch: 'acceptance' | 'control';
  sessionId: string;
  eventRevision: string;
  reason: string;
}

interface AccountRuntime {
  userId: string;
  email: string;
  cookie: string;
  sessionId: string;
  command: APIRequestContext;
  contexts: BrowserContext[];
  pages: [Page, Page];
}

export interface AcceptanceSample {
  sessionId: string;
  eventRevision: string;
  upperBoundMs: number;
  rollback: boolean;
}

export interface ControlSample {
  sessionId: string;
  eventRevision: string;
  upperBoundMs: number;
  terminalChanged: boolean;
}

export interface RecoveryResult {
  killedPid: number;
  replacementPid: number;
  recoveryMs: number;
  beforeAccepted: number[];
  afterAccepted: number[];
  duplicateCount: number;
  snapshotBefore: string;
  snapshotAfter: string;
}

export interface SearchSystemHarness {
  accounts: Array<{ userId: string; cookie: string; sessionId: string; pages: Page[] }>;
  startWorkload(): Promise<void>;
  sampleAcceptance(count: number): Promise<AcceptanceSample[]>;
  sampleControlRaces(count: number): Promise<ControlSample[]>;
  crashAndRecover(): Promise<RecoveryResult>;
  describe(): Record<string, unknown>;
  close(): Promise<void>;
}

interface CalibrationRecord {
  batch: 'acceptance' | 'control';
  phase: 'before' | 'after';
  db: ClockOffset;
  browser: ClockOffset;
  uncertaintyMs: number;
}

interface SessionRow {
  status: string;
  command_revision: string;
  event_revision: string;
  accepted_sequence: string;
  evaluated_count: string;
  failed_count: string;
  coordinator_epoch: string;
  snapshot_id: string;
  ended_at: Date | null;
}

interface SnapshotRow {
  input_state: string;
  candle_count: string | null;
  warmup_count: string | null;
  required_warmup_bars: string;
  domain_size: string;
  failure_code: string | null;
  build_digest: string;
}

class HarnessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessError';
  }
}

function numeric(value: unknown, label: string): number {
  const result = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(result)) throw new HarnessError(`${label} is not a finite number.`);

  return result;
}

/** Polls an async condition. This is condition-based, not a fixed wait. */
function pollUntil<T>(
  probe: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  options: { timeoutMs: number; intervalMs?: number; label: string },
): Promise<T> {
  const intervalMs = options.intervalMs ?? 50;

  return new Promise<T>((resolve, reject) => {
    const started = Date.now();
    const timerRef: { current?: ReturnType<typeof setInterval> } = {};
    let busy = false;
    let done = false;

    const finish = (settle: () => void) => {
      if (done) return;
      done = true;

      if (timerRef.current !== undefined) clearInterval(timerRef.current);
      settle();
    };
    const tick = async () => {
      if (busy || done) return;
      busy = true;

      try {
        const value = await probe();

        if (value !== null && value !== undefined && value !== false) {
          finish(() => {
            resolve(value);
          });
        } else if (Date.now() - started > options.timeoutMs) {
          finish(() => {
            reject(new HarnessError(`${options.label} timed out after ${options.timeoutMs} ms.`));
          });
        }
      } catch (error) {
        if (Date.now() - started > options.timeoutMs) {
          finish(() => {
            reject(error instanceof Error ? error : new HarnessError(String(error)));
          });
        }
      } finally {
        busy = false;
      }
    };

    timerRef.current = setInterval(() => {
      void tick();
    }, intervalMs);
    void tick();
  });
}

async function assertPortsFree(ports: readonly number[]): Promise<void> {
  for (const port of ports) {
    await new Promise<void>((resolve, reject) => {
      const server = createServer();

      server.once('error', (error: NodeJS.ErrnoException) => {
        reject(
          error.code === 'EADDRINUSE'
            ? new HarnessError(`Port ${String(port)} is occupied.`)
            : error,
        );
      });
      server.listen(port, '127.0.0.1', () => {
        server.close(() => {
          resolve();
        });
      });
    });
  }
}

function isControlSessionBody(
  body: unknown,
): body is { session: { eventRevision: string; status: string } } {
  if (typeof body !== 'object' || body === null || !('session' in body)) return false;
  const session = (body as { session?: unknown }).session;

  return (
    typeof session === 'object' &&
    session !== null &&
    'eventRevision' in session &&
    typeof (session as { eventRevision?: unknown }).eventRevision === 'string' &&
    'status' in session &&
    typeof (session as { status?: unknown }).status === 'string'
  );
}

function parseDiag(payload: string | undefined, receiptMs: number): DiagEvent | null {
  if (payload === undefined) return null;

  try {
    const value: unknown = JSON.parse(payload);

    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;

    if (
      typeof row.sessionId !== 'string' ||
      typeof row.eventRevision !== 'string' ||
      typeof row.commandRevision !== 'string' ||
      typeof row.acceptedSequence !== 'string' ||
      typeof row.evaluatedCount !== 'string' ||
      typeof row.failedCount !== 'string' ||
      typeof row.status !== 'string'
    )
      return null;

    return {
      sessionId: row.sessionId,
      eventRevision: row.eventRevision,
      commandRevision: row.commandRevision,
      acceptedSequence: row.acceptedSequence,
      evaluatedCount: row.evaluatedCount,
      failedCount: row.failedCount,
      status: row.status,
      atMs: numeric(row.atMs, 'The trigger clock'),
      receiptMs,
    };
  } catch {
    return null;
  }
}

const INSTALL_DIAG_SQL = `
CREATE OR REPLACE FUNCTION discovery_diag() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('discovery_diag', json_build_object(
    'sessionId', NEW.id,
    'eventRevision', NEW.event_revision::text,
    'commandRevision', NEW.command_revision::text,
    'acceptedSequence', NEW.accepted_sequence::text,
    'evaluatedCount', NEW.evaluated_count::text,
    'failedCount', NEW.failed_count::text,
    'status', NEW.status,
    'atMs', (extract(epoch from clock_timestamp()) * 1000)::float8
  )::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS discovery_diag_trigger ON search_sessions;
CREATE TRIGGER discovery_diag_trigger AFTER UPDATE ON search_sessions
FOR EACH ROW WHEN (OLD.event_revision IS DISTINCT FROM NEW.event_revision)
EXECUTE FUNCTION discovery_diag();
`;

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

/** Waits for the Worker's own ready line (`The Search worker started.`). */
async function waitForWorkerReady(child: ChildProcess): Promise<void> {
  let seen = false;
  let exited = false;
  let buffered = '';
  const onChunk = (chunk: Buffer) => {
    buffered += chunk.toString('utf8');

    if (buffered.includes('The Search worker started.')) seen = true;

    if (buffered.length > 20_000) buffered = buffered.slice(-10_000);
  };

  child.stdout?.on('data', onChunk);
  child.stderr?.on('data', onChunk);
  child.once('exit', () => {
    exited = true;
  });

  try {
    await pollUntil(
      () => {
        if (exited) throw new HarnessError('The Worker exited before its ready event.');

        return seen;
      },
      { timeoutMs: 120_000, intervalMs: 50, label: 'The Worker ready event' },
    );
  } finally {
    child.stdout?.off('data', onChunk);
    child.stderr?.off('data', onChunk);
  }
}

export async function createSearchSystemHarness(): Promise<SearchSystemHarness> {
  loadEnv();
  await assertPortsFree([5188, 3012, 3112]);

  const server: StartedE2eServer = await startE2eServer('discovery');
  const pool = new pg.Pool({ connectionString: server.databaseUrl, max: 8 });
  const versionResult = await pool.query<{ server_version: string }>('SHOW server_version');
  const databaseVersion = versionResult.rows[0]?.server_version ?? 'unknown';
  const diagClient = new pg.Client({ connectionString: server.databaseUrl });
  const diagEvents: DiagEvent[] = [];
  const calibration: CalibrationRecord[] = [];
  const invalidSamples: InvalidSample[] = [];
  const rawAcceptance: RawSample[] = [];
  const rawControls: RawSample[] = [];
  const accounts: AccountRuntime[] = [];
  const replaySignals: { oldSent: number; duplicateSent: number; rollback: boolean } = {
    oldSent: 0,
    duplicateSent: 0,
    rollback: false,
  };
  const workloadInfo: Record<string, unknown> = {};
  let browser: Browser | null = null;
  let workloadStarted = false;
  let closed = false;
  let initialWorkerPid = server.worker?.pid ?? 0;
  let acceptanceStartIndex = 0;
  const baselineAccepted = new Map<string, bigint>();

  try {
    const now = () => Date.now();

    await diagClient.connect();
    await diagClient.query(INSTALL_DIAG_SQL);
    await diagClient.query('LISTEN discovery_diag');
    diagClient.on('notification', (message) => {
      const event = parseDiag(message.payload, now());

      if (event !== null) diagEvents.push(event);
    });

    async function waitForApi(): Promise<void> {
      await pollUntil(
        async () => {
          try {
            const response = await fetch(`${server.apiOrigin}/api/health`);

            return response.ok;
          } catch {
            return false;
          }
        },
        { timeoutMs: 180_000, intervalMs: 250, label: 'The API health check' },
      );
    }

    async function waitForWeb(): Promise<void> {
      await pollUntil(
        async () => {
          try {
            const response = await fetch(server.webOrigin);

            return response.ok;
          } catch {
            return false;
          }
        },
        { timeoutMs: 240_000, intervalMs: 250, label: 'The Web server' },
      );
    }

    await Promise.all([waitForApi(), waitForWeb()]);

    const initialWorker = server.spawnWorker();

    initialWorkerPid = initialWorker.pid ?? 0;
    initialWorker.once('exit', (code) => {
      workloadInfo.initialWorkerExitCode = code ?? null;
    });
    await waitForWorkerReady(initialWorker);

    browser = await chromium.launch({ headless: true });

    async function resetRateLimits(): Promise<void> {
      await pool.query(
        `DELETE FROM rate_limit WHERE key LIKE '127.0.0.1|%' OR key LIKE 'no-trusted-ip|%'`,
      );
    }

    async function resetAuthBucket(path: string): Promise<void> {
      await pool.query('DELETE FROM rate_limit WHERE key LIKE $1', [`%|${path}`]);
    }

    async function createAccount(index: number): Promise<AccountRuntime> {
      const email = `discovery-${String(index)}-${randomUUID()}@example.test`;
      const password = 'discovery-password-123';
      const command = await request.newContext({
        baseURL: server.webOrigin,
        extraHTTPHeaders: { Origin: server.webOrigin },
      });

      await resetAuthBucket('/sign-up/email');
      const signUp = await command.post('/api/auth/sign-up/email', {
        data: { name: `Discovery ${String(index)}`, email, password },
        headers: { Origin: server.webOrigin },
      });

      if (signUp.status() !== 200) {
        throw new HarnessError(`Account sign-up answered ${String(signUp.status())}.`);
      }
      await pool.query('UPDATE "user" SET email_verified = true WHERE email = $1', [email]);
      await resetAuthBucket('/sign-in/email');
      const signIn = await command.post('/api/auth/sign-in/email', {
        data: { email, password, rememberMe: true },
        headers: { Origin: server.webOrigin },
      });

      if (signIn.status() !== 200) {
        throw new HarnessError(`Account sign-in answered ${String(signIn.status())}.`);
      }
      const userResult = await pool.query<{ id: string }>(
        'SELECT id FROM "user" WHERE email = $1',
        [email],
      );
      const userId = userResult.rows[0]?.id;

      if (userId === undefined) throw new HarnessError('The account row is missing.');
      const storageState = await command.storageState();
      const cookie =
        storageState.cookies.find((entry) => entry.name.includes('session'))?.value ?? '';

      if (cookie === '') throw new HarnessError('The account session cookie is missing.');

      if (browser === null) throw new HarnessError('The browser is not running.');
      const contexts: BrowserContext[] = [];

      for (let slot = 0; slot < PAGES_PER_ACCOUNT; slot += 1) {
        const context = await browser.newContext({
          storageState,
          viewport: { width: 1280, height: 900 },
        });

        await context.addInitScript({ content: SERIALIZER_SHIM_SCRIPT });
        await context.addInitScript({ content: RECORDER_SCRIPT });
        await context.addInitScript({ content: WS_PROXY_SCRIPT });
        contexts.push(context);
      }
      const pageA = await contexts[0]?.newPage();
      const pageB = await contexts[1]?.newPage();

      if (pageA === undefined || pageB === undefined) {
        throw new HarnessError('The browser pages did not open.');
      }

      return {
        userId,
        email,
        cookie,
        sessionId: '',
        command,
        contexts,
        pages: [pageA, pageB],
      };
    }

    await resetRateLimits();

    for (let index = 0; index < ACCOUNT_COUNT; index += 1) {
      accounts.push(await createAccount(index));
    }

    const bySession = new Map<string, AccountRuntime>();

    async function pageRollback(page: Page): Promise<boolean> {
      return page.evaluate(() => (window as unknown as RecorderWindow).__searchRollback === true);
    }

    async function waitForRendered(
      page: Page,
      sessionId: string,
      minRevision: string,
      statuses: readonly string[],
      timeoutMs = RENDER_TIMEOUT_MS,
    ): Promise<FrameRecord | null> {
      try {
        const handle = await page.waitForFunction(
          (input: { sessionId: string; minRevision: string; statuses: string[] }) => {
            const records = (window as unknown as RecorderWindow).__searchObservations ?? [];
            const target = BigInt(input.minRevision);

            for (const frame of records) {
              if (frame.session !== input.sessionId) continue;

              if (!input.statuses.includes(frame.status)) continue;

              try {
                if (BigInt(frame.rev === '' ? '0' : frame.rev) >= target) return frame;
              } catch {
                return null;
              }
            }

            return null;
          },
          { sessionId, minRevision, statuses: [...statuses] },
          { timeout: timeoutMs, polling: 100 },
        );

        return await handle.jsonValue();
      } catch {
        return null;
      }
    }

    /**
     * Waits until both tabs show the same revision and the same Leaderboard rows.
     * The activity region and the Leaderboard come from one bundle, so equal rows at one revision
     * prove that both tabs show the matching Top-K.
     */
    async function waitForConvergedFrames(
      pages: readonly [Page, Page],
      sessionId: string,
      minRevision: string,
      statuses: readonly string[],
      timeoutMs = RENDER_TIMEOUT_MS,
    ): Promise<[FrameRecord, FrameRecord] | null> {
      const deadline = now() + timeoutMs;
      let threshold = minRevision;

      for (;;) {
        const remaining = deadline - now();

        if (remaining <= 0) return null;
        const [first, second] = await Promise.all([
          waitForRendered(pages[0], sessionId, threshold, statuses, remaining),
          waitForRendered(pages[1], sessionId, threshold, statuses, remaining),
        ]);

        if (first === null || second === null) return null;
        let firstRevision: bigint;
        let secondRevision: bigint;

        try {
          firstRevision = BigInt(first.rev === '' ? '0' : first.rev);
          secondRevision = BigInt(second.rev === '' ? '0' : second.rev);
        } catch {
          return null;
        }

        if (firstRevision === secondRevision)
          return JSON.stringify(first.rows) === JSON.stringify(second.rows)
            ? [first, second]
            : null;
        threshold = (firstRevision > secondRevision ? firstRevision : secondRevision).toString();
      }
    }

    async function calibrateDb(): Promise<ClockOffset> {
      const before = now();
      const result = await pool.query<{ ms: number }>(
        'SELECT (extract(epoch from clock_timestamp()) * 1000)::float8 AS ms',
      );
      const after = now();
      const dbMs = numeric(result.rows[0]?.ms, 'The database clock');

      return { low: before - dbMs, high: after - dbMs };
    }

    async function calibrateBrowser(): Promise<ClockOffset> {
      const offsets: ClockOffset[] = [];

      for (const account of accounts) {
        for (const page of account.pages) {
          const before = now();
          const pageMs = await page.evaluate(() => Date.now());
          const after = now();

          offsets.push({ low: before - pageMs, high: after - pageMs });
        }
      }
      const [first, ...rest] = offsets;

      if (first === undefined) throw new HarnessError('No browser clock offset was calibrated.');

      return rest.reduce((union, offset) => unionOffset(union, offset), first);
    }

    async function batchCalibration(
      batch: 'acceptance' | 'control',
      phase: 'before' | 'after',
    ): Promise<{ db: ClockOffset; browser: ClockOffset; uncertaintyMs: number }> {
      const db = await calibrateDb();
      const browserOffset = await calibrateBrowser();
      const record: CalibrationRecord = {
        batch,
        phase,
        db,
        browser: browserOffset,
        uncertaintyMs: db.high - db.low + (browserOffset.high - browserOffset.low),
      };

      calibration.push(record);

      return { db, browser: browserOffset, uncertaintyMs: record.uncertaintyMs };
    }

    async function sessionRow(sessionId: string): Promise<SessionRow> {
      const result = await pool.query<SessionRow>(
        `SELECT status, command_revision, event_revision, accepted_sequence, evaluated_count,
              failed_count, coordinator_epoch, snapshot_id, ended_at
       FROM search_sessions WHERE id = $1`,
        [sessionId],
      );
      const row = result.rows[0];

      if (row === undefined) throw new HarnessError('The Search session row is missing.');

      return row;
    }

    async function startSessionFor(account: AccountRuntime): Promise<void> {
      const preflightResponse = await account.command.post('/api/search/preflight', {
        data: { configuration: CONFIGURATION, evaluation: EVALUATION },
        headers: { Origin: server.webOrigin },
      });

      if (preflightResponse.status() !== 200) {
        throw new HarnessError(`Search preflight answered ${String(preflightResponse.status())}.`);
      }
      const preflight = (await preflightResponse.json()) as {
        configuration: unknown;
        evaluation: unknown;
        preflightDigest: string;
        requiredWarmupBars: number;
        domainSize: string;
      };

      if (preflight.requiredWarmupBars !== REQUIRED_WARMUP_BARS) {
        throw new HarnessError(
          `The preflight warmup is ${String(preflight.requiredWarmupBars)}, not ${String(REQUIRED_WARMUP_BARS)}.`,
        );
      }
      const startResponse = await account.command.post('/api/search/sessions', {
        data: {
          configuration: preflight.configuration,
          evaluation: preflight.evaluation,
          preflightDigest: preflight.preflightDigest,
        },
        headers: { 'idempotency-key': randomUUID(), Origin: server.webOrigin },
      });

      if (startResponse.status() !== 201 && startResponse.status() !== 200) {
        throw new HarnessError(`Search start answered ${String(startResponse.status())}.`);
      }
      const body = (await startResponse.json()) as { session: { id: string } };

      account.sessionId = body.session.id;
      bySession.set(account.sessionId, account);
      workloadInfo.requiredWarmupBars = preflight.requiredWarmupBars;
      workloadInfo.domainSize = preflight.domainSize;
    }

    async function waitForSnapshot(sessionId: string): Promise<void> {
      await pollUntil(
        async () => {
          const result = await pool.query<SnapshotRow>(
            `SELECT sn.input_state, sn.candle_count::text, sn.warmup_count::text,
                  sn.required_warmup_bars::text, sn.domain_size::text, s.failure_code, sn.build_digest
           FROM search_sessions s JOIN search_snapshots sn ON sn.id = s.snapshot_id
           WHERE s.id = $1`,
            [sessionId],
          );
          const row = result.rows[0];

          if (row === undefined) return false;

          if (row.input_state === 'failed') {
            throw new HarnessError(
              `The Search input failed with ${row.failure_code ?? 'no failure code'}.`,
            );
          }

          if (row.input_state !== 'ready') return false;

          if (row.candle_count !== String(EXPECTED_CANDLE_COUNT)) {
            throw new HarnessError(
              `The published candle count is ${row.candle_count ?? 'null'}, not ${String(EXPECTED_CANDLE_COUNT)}.`,
            );
          }
          workloadInfo.candleCount = row.candle_count;
          workloadInfo.warmupCount = row.warmup_count;
          workloadInfo.buildDigest = row.build_digest;

          return true;
        },
        { timeoutMs: SNAPSHOT_TIMEOUT_MS, intervalMs: 200, label: 'The Search snapshot input' },
      );
    }

    async function waitForReadyPage(page: Page, sessionId: string): Promise<void> {
      await page.waitForFunction(
        (id: string) => {
          const root = document.querySelector('[data-search-session]');

          return (
            root?.getAttribute('data-search-session') === id &&
            (root.getAttribute('data-search-revision') ?? '') !== ''
          );
        },
        sessionId,
        { timeout: 60_000, polling: 100 },
      );
    }

    function findDiag(
      sessionId: string,
      eventRevision: string,
      fromIndex: number,
    ): { event: DiagEvent; index: number } | null {
      for (let index = fromIndex; index < diagEvents.length; index += 1) {
        const event = diagEvents[index];

        if (
          event !== undefined &&
          event.sessionId === sessionId &&
          event.eventRevision === eventRevision
        )
          return { event, index };
      }

      return null;
    }

    async function waitForDiag(
      sessionId: string,
      eventRevision: string,
    ): Promise<DiagEvent | null> {
      try {
        return await pollUntil(
          () => {
            const found = findDiag(sessionId, eventRevision, 0);

            return found === null ? null : found.event;
          },
          { timeoutMs: EVENT_TIMEOUT_MS, intervalMs: 25, label: 'The trigger diagnostic event' },
        );
      } catch {
        return null;
      }
    }

    async function nextDiagFrom(
      index: number,
    ): Promise<{ event: DiagEvent; index: number } | null> {
      try {
        return await pollUntil(
          () => {
            if (diagEvents.length > index) {
              const event = diagEvents[index];

              return event === undefined ? null : { event, index };
            }

            return null;
          },
          { timeoutMs: EVENT_TIMEOUT_MS, intervalMs: 25, label: 'A trigger diagnostic event' },
        );
      } catch {
        return null;
      }
    }

    async function replayOldFrames(): Promise<void> {
      for (const account of accounts) {
        for (const page of account.pages) {
          const frames = await page.evaluate(
            () => (window as unknown as RecorderWindow).__wsFrames ?? [],
          );
          const changed = frames.filter((frame) => frame.includes('"search_changed"'));
          const oldest = changed[0];
          const newest = changed.at(-1);

          if (oldest !== undefined) {
            await page.evaluate(
              (data: string) => (window as unknown as RecorderWindow).__replayWsFrame?.(data),
              oldest,
            );
            replaySignals.oldSent += 1;
          }

          if (newest !== undefined) {
            await page.evaluate(
              (data: string) => (window as unknown as RecorderWindow).__replayWsFrame?.(data),
              newest,
            );
            replaySignals.duplicateSent += 1;
          }
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                let frames = 0;
                const step = () => {
                  frames += 1;

                  if (frames >= 3) resolve();
                  else requestAnimationFrame(step);
                };

                requestAnimationFrame(step);
              }),
          );
        }
      }

      for (const account of accounts) {
        for (const page of account.pages) {
          if (await pageRollback(page)) replaySignals.rollback = true;
        }
      }
    }

    async function ensureVisible(pages: readonly Page[]): Promise<void> {
      for (const page of pages) {
        const state = await page.evaluate(() => document.visibilityState);

        if (state !== 'visible') throw new HarnessError(`A measured tab is ${state}.`);
      }
    }

    const harness: SearchSystemHarness = {
      get accounts() {
        return accounts.map((account) => ({
          userId: account.userId,
          cookie: account.cookie,
          sessionId: account.sessionId,
          pages: [...account.pages],
        }));
      },

      async startWorkload() {
        if (workloadStarted) throw new HarnessError('The workload already started.');
        workloadStarted = true;

        for (const account of accounts) {
          await startSessionFor(account);
          await waitForSnapshot(account.sessionId);

          if (server.worker !== null && server.worker.exitCode !== null) {
            throw new HarnessError('The Worker exited while the Search input was loading.');
          }
        }
        await Promise.all(
          accounts.map(async (account) => {
            const url = `${server.webOrigin}/discovery?session=${account.sessionId}`;

            await Promise.all(
              account.pages.map((page) => page.goto(url, { waitUntil: 'domcontentloaded' })),
            );
            await Promise.all(
              account.pages.map((page) => waitForReadyPage(page, account.sessionId)),
            );
          }),
        );
        acceptanceStartIndex = diagEvents.length;

        for (const account of accounts) {
          const row = await sessionRow(account.sessionId);

          baselineAccepted.set(account.sessionId, BigInt(row.accepted_sequence));
        }
      },

      async sampleAcceptance(count: number): Promise<AcceptanceSample[]> {
        if (!workloadStarted) throw new HarnessError('Start the workload before sampling.');

        const before = await batchCalibration('acceptance', 'before');
        const collected: Array<{ sample: AcceptanceSample; raw: RawSample }> = [];
        const lastAccepted = new Map<string, bigint>(baselineAccepted);
        let eventIndex = acceptanceStartIndex;
        const deadline = now() + ACCEPTANCE_COLLECTION_TIMEOUT_MS;

        while (collected.length < count && now() < deadline) {
          if (server.worker !== null && server.worker.exitCode !== null) {
            throw new HarnessError('The Worker exited during acceptance sampling.');
          }
          const next = await nextDiagFrom(eventIndex);

          if (next === null) break;
          eventIndex = next.index + 1;
          const event = next.event;
          const account = bySession.get(event.sessionId);

          if (account === undefined) continue;
          let sequence: bigint;

          try {
            sequence = BigInt(event.acceptedSequence);
          } catch {
            continue;
          }
          const previous = lastAccepted.get(event.sessionId) ?? 0n;

          if (sequence <= previous) continue;
          lastAccepted.set(event.sessionId, sequence);
          const [pageA, pageB] = account.pages;

          await ensureVisible(account.pages);
          const frames = await waitForConvergedFrames(
            account.pages,
            event.sessionId,
            event.eventRevision,
            ['running'],
          );

          if (frames === null) {
            invalidSamples.push({
              batch: 'acceptance',
              sessionId: event.sessionId,
              eventRevision: event.eventRevision,
              reason: 'The tabs did not show one common revision with matching Top-K rows.',
            });
            continue;
          }
          const [frameA, frameB] = frames;
          const rollback = (await pageRollback(pageA)) || (await pageRollback(pageB));
          const upperBoundMs = latencyUpperBound({
            dbStartMs: event.atMs,
            browserEndMs: Math.max(frameA.at, frameB.at),
            dbOffset: before.db,
            browserOffset: before.browser,
          });

          collected.push({
            sample: {
              sessionId: event.sessionId,
              eventRevision: event.eventRevision,
              upperBoundMs,
              rollback,
            },
            raw: {
              sessionId: event.sessionId,
              eventRevision: event.eventRevision,
              kind: 'acceptance',
              status: event.status,
              dbStartMs: event.atMs,
              receiptMs: event.receiptMs,
              tabRenderAt: [frameA.at, frameB.at],
              dbOffset: before.db,
              browserOffset: before.browser,
              upperBoundMs,
              rollback,
            },
          });
        }

        await replayOldFrames();
        const after = await batchCalibration('acceptance', 'after');
        const combinedDb = unionOffset(before.db, after.db);
        const combinedBrowser = unionOffset(before.browser, after.browser);

        return collected.map(({ sample, raw }) => {
          const upperBoundMs = latencyUpperBound({
            dbStartMs: raw.dbStartMs,
            browserEndMs: Math.max(raw.tabRenderAt[0], raw.tabRenderAt[1]),
            dbOffset: combinedDb,
            browserOffset: combinedBrowser,
          });

          raw.dbOffset = combinedDb;
          raw.browserOffset = combinedBrowser;
          raw.upperBoundMs = upperBoundMs;
          rawAcceptance.push(raw);

          return { ...sample, upperBoundMs };
        });
      },

      async sampleControlRaces(count: number): Promise<ControlSample[]> {
        if (!workloadStarted) throw new HarnessError('Start the workload before sampling.');

        const before = await batchCalibration('control', 'before');
        const samples: ControlSample[] = [];
        const raw: RawSample[] = [];
        const cycles = Math.ceil(count / 2 / ACCOUNT_COUNT);
        let stopConflicts = 0;

        async function readSession(sessionId: string): Promise<SessionRow> {
          return sessionRow(sessionId);
        }

        async function race(
          account: AccountRuntime,
          action: 'pause' | 'resume' | 'stop',
        ): Promise<{ winner: ControlResponse; conflicts: number; staleStop: boolean }> {
          const current = await readSession(account.sessionId);
          const expected = current.command_revision;
          const [pageA, pageB] = account.pages;
          const requestFor = (page: Page, requested: string, revision: string) =>
            page.evaluate(
              async (input: {
                origin: string;
                sessionId: string;
                action: string;
                expected: string;
              }) => {
                const response = await fetch(
                  `${input.origin}/api/search/sessions/${input.sessionId}/${input.action}`,
                  {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ expectedCommandRevision: input.expected }),
                  },
                );
                const payload: unknown = await response.json();

                return { status: response.status, body: payload };
              },
              {
                origin: server.webOrigin,
                sessionId: account.sessionId,
                action: requested,
                expected: revision,
              },
            );
          const [first, second, staleStop] = await Promise.all([
            requestFor(pageA, action, expected),
            requestFor(pageB, action, expected),
            requestFor(pageB, 'stop', '0'),
          ]);
          const responses: ControlResponse[] = [first, second];
          const winner = responses.find((response) => response.status === 200);
          const conflicts = responses.filter((response) => response.status === 409).length;

          // A stale Stop that arrives after the valid Stop meets a terminal session.
          // docs/architecture/22-api-endpoints.md: Stop on a terminal session always answers 200.
          const lateStopOnTerminal =
            action === 'stop' &&
            staleStop.status === 200 &&
            isControlSessionBody(staleStop.body) &&
            ['stopped', 'completed', 'failed'].includes(staleStop.body.session.status);

          if (staleStop.status !== 409 && !lateStopOnTerminal) {
            throw new HarnessError(
              `The stale Stop command answered ${String(staleStop.status)}, not 409.`,
            );
          }

          if (staleStop.status === 409) stopConflicts += 1;

          if (winner === undefined) {
            return { winner: { status: 0, body: null }, conflicts, staleStop: false };
          }

          return { winner, conflicts, staleStop: true };
        }

        async function waitStatus(sessionId: string, status: string): Promise<SessionRow> {
          return pollUntil(
            async () => {
              const row = await readSession(sessionId);

              return row.status === status ? row : null;
            },
            {
              timeoutMs: CONTROL_SETTLE_TIMEOUT_MS,
              intervalMs: 50,
              label: `The ${status} status`,
            },
          );
        }

        async function ledgerSnapshot(sessionId: string): Promise<{
          acceptedSequence: string;
          evaluated: string;
          failed: string;
          sequences: number[];
        }> {
          const row = await readSession(sessionId);
          const sequences = await acceptedSequences(sessionId);

          return {
            acceptedSequence: row.accepted_sequence,
            evaluated: row.evaluated_count,
            failed: row.failed_count,
            sequences,
          };
        }

        await Promise.all(
          accounts.map(async (account) => {
            const sessionId = account.sessionId;

            for (let cycle = 0; cycle < cycles && samples.length < count; cycle += 1) {
              if (server.worker !== null && server.worker.exitCode !== null) {
                throw new HarnessError('The Worker exited during control sampling.');
              }
              await waitStatus(sessionId, 'running');
              const pause = await race(account, 'pause');

              if (pause.winner.status !== 200) continue;
              const paused = await waitStatus(sessionId, 'paused');
              const pausedEvent = await waitForDiag(sessionId, paused.event_revision);

              if (pausedEvent !== null) {
                await ensureVisible(account.pages);
                const frames = await waitForConvergedFrames(
                  account.pages,
                  sessionId,
                  paused.event_revision,
                  ['paused'],
                );

                if (frames !== null) {
                  const [frameA, frameB] = frames;
                  const upperBoundMs = latencyUpperBound({
                    dbStartMs: pausedEvent.atMs,
                    browserEndMs: Math.max(frameA.at, frameB.at),
                    dbOffset: before.db,
                    browserOffset: before.browser,
                  });
                  const terminalChanged = false;

                  samples.push({
                    sessionId,
                    eventRevision: paused.event_revision,
                    upperBoundMs,
                    terminalChanged,
                  });
                  raw.push({
                    sessionId,
                    eventRevision: paused.event_revision,
                    kind: 'control',
                    status: 'paused',
                    dbStartMs: pausedEvent.atMs,
                    receiptMs: pausedEvent.receiptMs,
                    tabRenderAt: [frameA.at, frameB.at],
                    dbOffset: before.db,
                    browserOffset: before.browser,
                    upperBoundMs,
                    rollback: false,
                  });
                } else {
                  invalidSamples.push({
                    batch: 'control',
                    sessionId,
                    eventRevision: paused.event_revision,
                    reason: 'The tabs did not show one common paused revision with matching rows.',
                  });
                }
              } else {
                invalidSamples.push({
                  batch: 'control',
                  sessionId,
                  eventRevision: paused.event_revision,
                  reason: 'The trigger diagnostic event for paused is missing.',
                });
              }

              if (samples.length >= count) break;
              const resume = await race(account, 'resume');

              if (resume.winner.status !== 200 || !isControlSessionBody(resume.winner.body))
                continue;
              const resumed = resume.winner.body.session;
              const resumedEvent = await waitForDiag(sessionId, resumed.eventRevision);

              if (resumedEvent !== null) {
                await ensureVisible(account.pages);
                const frames = await waitForConvergedFrames(
                  account.pages,
                  sessionId,
                  resumed.eventRevision,
                  ['running'],
                );

                if (frames !== null) {
                  const [frameA, frameB] = frames;
                  const upperBoundMs = latencyUpperBound({
                    dbStartMs: resumedEvent.atMs,
                    browserEndMs: Math.max(frameA.at, frameB.at),
                    dbOffset: before.db,
                    browserOffset: before.browser,
                  });
                  const terminalChanged = false;

                  samples.push({
                    sessionId,
                    eventRevision: resumed.eventRevision,
                    upperBoundMs,
                    terminalChanged,
                  });
                  raw.push({
                    sessionId,
                    eventRevision: resumed.eventRevision,
                    kind: 'control',
                    status: 'running',
                    dbStartMs: resumedEvent.atMs,
                    receiptMs: resumedEvent.receiptMs,
                    tabRenderAt: [frameA.at, frameB.at],
                    dbOffset: before.db,
                    browserOffset: before.browser,
                    upperBoundMs,
                    rollback: false,
                  });
                } else {
                  invalidSamples.push({
                    batch: 'control',
                    sessionId,
                    eventRevision: resumed.eventRevision,
                    reason: 'The tabs did not show one common running revision with matching rows.',
                  });
                }
              } else {
                invalidSamples.push({
                  batch: 'control',
                  sessionId,
                  eventRevision: resumed.eventRevision,
                  reason: 'The trigger diagnostic event for running is missing.',
                });
              }
            }
          }),
        );

        for (const account of accounts) {
          let row = await sessionRow(account.sessionId);

          if (row.status === 'pausing') row = await waitStatus(account.sessionId, 'paused');

          if (row.status === 'paused') {
            const resumed = await account.command.post(
              `/api/search/sessions/${account.sessionId}/resume`,
              {
                data: { expectedCommandRevision: row.command_revision },
                headers: { Origin: server.webOrigin },
              },
            );

            if (resumed.status() !== 200) {
              throw new HarnessError(
                `The control cleanup resume answered ${String(resumed.status())}.`,
              );
            }
          }
          await waitStatus(account.sessionId, 'running');
        }

        const terminalAccount = accounts[0];

        if (terminalAccount !== undefined) {
          const terminalSessionId = terminalAccount.sessionId;
          const stop = await race(terminalAccount, 'stop');

          if (stop.winner.status !== 200) {
            workloadInfo.terminalCheck = { performed: false, reason: 'The Stop race conflicted.' };
          } else {
            const stopped = await waitStatus(terminalSessionId, 'stopped');
            const at = await ledgerSnapshot(terminalSessionId);

            await pollUntil(
              async () => {
                const permits = await pool.query<{ n: number }>(
                  `SELECT count(*)::int AS n FROM search_permits
                   WHERE session_id = $1 AND state IN ('held', 'quarantined')`,
                  [terminalSessionId],
                );
                const dispatch = await pool.query<{ n: number }>(
                  `SELECT count(*)::int AS n FROM search_dispatch
                   WHERE session_id = $1 AND state IN ('pending', 'claimed')`,
                  [terminalSessionId],
                );

                return (permits.rows[0]?.n ?? 0) === 0 && (dispatch.rows[0]?.n ?? 0) === 0;
              },
              {
                timeoutMs: 60_000,
                intervalMs: 100,
                label: 'The terminal completion barrier',
              },
            );
            const after = await ledgerSnapshot(terminalSessionId);
            const late = await pool.query<{ n: number }>(
              `SELECT count(*)::int AS n FROM search_attempts a
               JOIN search_candidates c ON c.id = a.candidate_id
               WHERE c.session_id = $1 AND a.completed_at IS NOT NULL
                 AND a.completed_at > (SELECT ended_at FROM search_sessions WHERE id = $1)`,
              [terminalSessionId],
            );
            const lateCompletions = late.rows[0]?.n ?? 0;
            const postTerminalAdded = after.sequences.filter(
              (value) => !at.sequences.includes(value),
            ).length;
            const changed =
              at.acceptedSequence !== after.acceptedSequence ||
              at.evaluated !== after.evaluated ||
              at.failed !== after.failed ||
              postTerminalAdded > 0 ||
              lateCompletions > 0;
            const frames = await waitForConvergedFrames(
              terminalAccount.pages,
              terminalSessionId,
              stopped.event_revision,
              ['stopped'],
            );

            workloadInfo.terminalCheck = {
              performed: true,
              eventRevision: stopped.event_revision,
              changed,
              postTerminalAdded,
              lateCompletions,
              bothTabsDisplayed: frames !== null,
              before: at,
              after,
            };
          }
        }

        const after = await batchCalibration('control', 'after');
        const combinedDb = unionOffset(before.db, after.db);
        const combinedBrowser = unionOffset(before.browser, after.browser);
        const finalSamples = samples.slice(0, count);
        const finalRaw = raw.slice(0, count);

        rawControls.push(...finalRaw);
        workloadInfo.stopConflicts = stopConflicts;
        workloadInfo.controlCycles = cycles;

        return finalSamples.map((sample, index) => {
          const record = finalRaw[index];

          if (record === undefined) return sample;
          const upperBoundMs = latencyUpperBound({
            dbStartMs: record.dbStartMs,
            browserEndMs: Math.max(record.tabRenderAt[0], record.tabRenderAt[1]),
            dbOffset: combinedDb,
            browserOffset: combinedBrowser,
          });

          record.dbOffset = combinedDb;
          record.browserOffset = combinedBrowser;
          record.upperBoundMs = upperBoundMs;

          return { ...sample, upperBoundMs };
        });
      },

      async crashAndRecover(): Promise<RecoveryResult> {
        if (!workloadStarted) throw new HarnessError('Start the workload before the crash test.');

        const permit = await pollUntil(
          async () => {
            const result = await pool.query<{
              session_id: string;
              process_incarnation: string;
              attempt_token: string;
            }>(
              `SELECT p.session_id, p.process_incarnation, p.attempt_token
             FROM search_permits p
             WHERE p.state = 'held' AND p.session_id = ANY($1::uuid[])
             ORDER BY p.acquired_at DESC LIMIT 1`,
              [accounts.map((account) => account.sessionId)],
            );

            return result.rows[0] ?? null;
          },
          { timeoutMs: 60_000, intervalMs: 20, label: 'A held Search permit' },
        );

        await pollUntil(
          async () => {
            const result = await pool.query<{ state: string }>(
              `SELECT state FROM search_attempts WHERE attempt_token = $1`,
              [permit.attempt_token],
            );

            return result.rows[0]?.state === 'running';
          },
          { timeoutMs: 10_000, intervalMs: 20, label: 'A running Search attempt' },
        );
        const sessionId = permit.session_id;
        const session = await sessionRow(sessionId);
        const before = await acceptedSequences(sessionId);
        const snapshotBefore = session.snapshot_id;
        const oldAccepted = BigInt(session.accepted_sequence);
        const oldIncarnation = permit.process_incarnation;
        const oldWorker = server.worker;

        if (oldWorker === null || oldWorker.pid === undefined) {
          throw new HarnessError('The Worker process handle is missing.');
        }
        initialWorkerPid = oldWorker.pid;
        const killedPid = oldWorker.pid;
        const exited = createDeferred();

        if (oldWorker.exitCode !== null) exited.resolve();
        else oldWorker.once('exit', exited.resolve);

        server.killWorker();
        await exited.promise;

        const replacement = server.spawnWorker();

        await waitForWorkerReady(replacement);
        const readyAt = now();

        if (replacement.pid === undefined)
          throw new HarnessError('The replacement PID is missing.');
        const replacementPid = replacement.pid;
        const incarnation = await pollUntil(
          async () => {
            const result = await pool.query<{ process_incarnation: string }>(
              `SELECT process_incarnation FROM search_worker_processes
             WHERE process_incarnation <> $1 AND stopped_at IS NULL
             ORDER BY started_at DESC LIMIT 1`,
              [oldIncarnation],
            );

            return result.rows[0]?.process_incarnation ?? null;
          },
          { timeoutMs: 60_000, intervalMs: 100, label: 'The replacement Worker incarnation' },
        );

        workloadInfo.replacementIncarnation = incarnation;
        workloadInfo.killedIncarnation = oldIncarnation;

        await pollUntil(
          async () => {
            const row = await sessionRow(sessionId);

            if (['completed', 'stopped', 'failed'].includes(row.status)) {
              throw new HarnessError(`The session ended as ${row.status} after the crash.`);
            }
            const current = BigInt(row.accepted_sequence);

            if (current > oldAccepted) {
              const sequences = await acceptedSequences(sessionId);

              return sequences.includes(Number(oldAccepted + 1n)) ? row : null;
            }
            const attemptState = await pool.query<{ state: string }>(
              'SELECT state FROM search_attempts WHERE attempt_token = $1',
              [permit.attempt_token],
            );
            const state = attemptState.rows[0]?.state;

            if (state === undefined || state === 'superseded' || state === 'completed') return null;

            return null;
          },
          { timeoutMs: RECOVERY_TIMEOUT_MS, intervalMs: 100, label: 'The Search recovery' },
        );
        const recoveredAt = now();
        const recoveryMs = recoveredAt - readyAt;
        const after = await acceptedSequences(sessionId);
        const duplicates = await pool.query<{ total: number; distinct: number }>(
          `SELECT count(*)::int AS total, count(DISTINCT sequence)::int AS distinct
         FROM search_candidates WHERE session_id = $1 AND state IN ('accepted_success', 'accepted_failure')`,
          [sessionId],
        );
        const counts = duplicates.rows[0];
        const duplicateCount =
          counts === undefined ? -1 : Math.max(0, counts.total - counts.distinct);
        const final = await sessionRow(sessionId);

        if (['completed', 'stopped', 'failed'].includes(final.status)) {
          throw new HarnessError(`The session changed to ${final.status} after the recovery.`);
        }

        return {
          killedPid,
          replacementPid,
          recoveryMs,
          beforeAccepted: before,
          afterAccepted: after,
          duplicateCount,
          snapshotBefore,
          snapshotAfter: final.snapshot_id,
        };
      },

      describe(): Record<string, unknown> {
        return {
          workload: {
            accounts: ACCOUNT_COUNT,
            pagesPerAccount: PAGES_PER_ACCOUNT,
            seed: SEED,
            candidateBudget: CANDIDATE_BUDGET,
            expectedCandleCount: EXPECTED_CANDLE_COUNT,
            requiredWarmupBars: REQUIRED_WARMUP_BARS,
            configuration: CONFIGURATION,
            evaluation: EVALUATION,
            ...workloadInfo,
          },
          ports: {
            api: server.server.apiPort,
            web: server.server.webPort,
            candle: server.server.apiPort + 100,
          },
          clocks: {
            method:
              'Trigger clock_timestamp() before commit; pg_notify after commit. Offsets map the ' +
              'remote clock to runner time as (runner - remote), bounded by the request/response ' +
              'interval. The upper bound is the latest possible render minus the earliest possible ' +
              'start. Receipt time is recorded but never used as the start.',
            calibration,
          },
          processes: {
            initialWorkerPid,
            currentWorkerPid: server.worker?.pid ?? null,
            apiPid: server.api.pid ?? null,
            webPid: server.web.pid ?? null,
            childPids: server.children.map((child) => child.pid ?? null),
          },
          database: { url: stripPassword(server.databaseUrl), version: databaseVersion },
          replay: replaySignals,
          invalidSamples,
          diagnosticEvents: diagEvents.length,
          rawAcceptance,
          rawControls,
        };
      },

      async close(): Promise<void> {
        if (closed) return;
        closed = true;

        for (const account of accounts) {
          await account.command.dispose();

          for (const context of account.contexts) await context.close();
        }
        await browser?.close();
        await diagClient.end();
        await pool.end();
        await server.stop();
      },
    };

    async function acceptedSequences(sessionId: string): Promise<number[]> {
      const result = await pool.query<{ sequence: string }>(
        `SELECT sequence::text FROM search_candidates
       WHERE session_id = $1 AND state IN ('accepted_success', 'accepted_failure')
       ORDER BY sequence`,
        [sessionId],
      );

      return result.rows.map((row) => Number(row.sequence));
    }

    return harness;
  } catch (error) {
    await browser?.close().catch(() => undefined);
    await diagClient.end().catch(() => undefined);
    await pool.end().catch(() => undefined);
    await server.stop();
    throw error;
  }
}

function stripPassword(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl);

    if (url.password !== '') url.password = 'redacted';

    return url.toString();
  } catch {
    return 'redacted';
  }
}
