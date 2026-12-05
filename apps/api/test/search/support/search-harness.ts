import { createHash } from 'node:crypto';
import { WebSocket } from 'ws';
import { canonicalSearchIdentity } from '@crypto-force/engine';
import type { SearchBusEvent, SearchEventBus } from '@crypto-force/shared';
import { createAuth } from '../../../src/configs/auth';
import { createAuthEmails } from '../../../src/services/auth-email.service';
import { createSearchService } from '../../../src/services/search.service';
import { createSearchRateLimitService } from '../../../src/services/search-rate-limit.service';
import { createSearchCursorCodec } from '../../../src/services/search-cursor';
import {
  createSearchActionService,
  searchLibraryInput,
} from '../../../src/services/search-action.service';
import { createSearchCandleStreamService } from '../../../src/services/search-candle-stream.service';
import { createSearchConnectionRegistry } from '../../../src/services/search-connection-registry';
import { createSearchReadRepository } from '../../../src/repositories/search-read.repository';
import { createSearchWriteRepository } from '../../../src/repositories/search-write.repository';
import {
  createSearchActionRepository,
  createSearchCandleRepository,
} from '../../../src/repositories/search-action.repository';
import { createRateLimitRepository } from '../../../src/repositories/rate-limit.repository';
import { createStrategyRepository } from '../../../src/repositories/strategy.repository';
import { createSessionRepository } from '../../../src/repositories/session.repository';
import { createWsSessionService } from '../../../src/services/ws-session.service';
import {
  loadSearchEngineArtifactFile,
  defaultSearchEngineArtifactPath,
} from '../../../src/providers/search/search-engine-artifact';
import { attachSearchWs } from '../../../src/api/ws/search.ws';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  createDefaultSearchConfiguration,
  searchPreflightResponseSchema,
  searchStartResponseSchema,
  type SearchSession,
} from '@crypto-force/shared';
import { createApp } from '../../../src/app';
import {
  createHarness,
  createVerifiedAccount,
  createIpPool,
  db,
  pool,
} from '../../support/harness';

const nativeFetch = globalThis.fetch;

export async function createSearchHttpHarness() {
  const base = createHarness();

  const auth = createAuth({
    env: {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
      BETTER_AUTH_URL: 'http://localhost:5173',
      GOOGLE_CLIENT_ID: undefined,
      GOOGLE_CLIENT_SECRET: undefined,
    },
    db,
    emails: createAuthEmails(base.mailer, 'http://localhost:5173'),
    logger: base.logger,
    onSessionRevoked: (id) => {
      gateway.revokeSession(id);
    },
  });
  const authHarness = {
    ...base,
    auth,
    call: async (
      path: string,
      options: {
        method?: 'GET' | 'POST';
        cookie?: string;
        ip?: string;
        body?: unknown;
        headers?: Record<string, string>;
      } = {},
    ) =>
      auth.handler(
        new Request(path.startsWith('http') ? path : `http://localhost:5173/api/auth${path}`, {
          method: options.method ?? 'POST',
          headers: {
            origin: 'http://localhost:5173',
            'content-type': 'application/json',
            ...(options.cookie ? { cookie: options.cookie } : {}),
            ...(options.ip ? { 'x-forwarded-for': options.ip } : {}),
            ...options.headers,
          },
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        }),
      ),
  };
  const artifact = await loadSearchEngineArtifactFile(defaultSearchEngineArtifactPath());

  await db
    .insert((await import('../../../src/database/schema/search')).searchEngineArtifacts)
    .values({
      digest: artifact.digest,
      bytes: artifact.bytes,
      byteSize: artifact.bytes.length,
      abiVersion: 1,
      engineVersion: artifact.engineVersion,
    })
    .onConflictDoNothing();
  let rateTime = Date.now();
  const subscribers = new Set<(event: SearchBusEvent) => void>();
  const bus: SearchEventBus = {
    publish(event) {
      for (const subscriber of subscribers) subscriber(event);

      return Promise.resolve();
    },
    subscribe(fn) {
      subscribers.add(fn);

      return Promise.resolve(() => {
        subscribers.delete(fn);

        return Promise.resolve();
      });
    },
    close() {
      subscribers.clear();

      return Promise.resolve();
    },
  };
  const cursor = createSearchCursorCodec('test-secret-that-is-at-least-32-characters-long');
  const actionsRepository = createSearchActionRepository({
    db,
    strategies: createStrategyRepository(db),
    makeLibraryInput: searchLibraryInput,
    encodeCursor: (scope, key) => cursor.encode(scope, key),
  });
  const service = createSearchService({
    write: createSearchWriteRepository(db),
    read: createSearchReadRepository(db),
    engine: {
      digest: artifact.digest,
      nodeMajor: Number(process.versions.node.split('.')[0]),
      describeArtifact: () => artifact.module.describeArtifact(),
      openSearchStream(input) {
        if (harness.preflightFault) throw new Error('The preflight failed.');

        return artifact.module.openSearchStream(input);
      },
    },
    cursor,
    publishChanged: () => Promise.resolve(),
    terminalNotification: (userId, sessionId, eventId) =>
      actionsRepository.terminalNotification(userId, sessionId, eventId),
  });
  const registry = createSearchConnectionRegistry();
  const app = createApp({
    auth: authHarness.auth,
    logger: authHarness.logger,
    authConfig: { google: false },
    searchService: service,
    searchRateLimit: createSearchRateLimitService({
      repository: createRateLimitRepository(db),
      now: () => rateTime,
    }),
    searchActions: createSearchActionService({ repository: actionsRepository, cursor }),
    searchCandles: createSearchCandleStreamService({
      repository: createSearchCandleRepository(db),
      registry,
    }),
    searchOrigin: 'http://localhost:5173',
    marketDataProvider: {
      getCandles: () => Promise.reject(new Error('Unexpected market request.')),
      getSummary: () => Promise.reject(new Error('Unexpected market request.')),
    },
  });
  const server = createServer(app);

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('Missing HTTP address.');
  const origin = `http://127.0.0.1:${address.port}`;

  const gateway = attachSearchWs({
    server,
    auth,
    wsSessionService: createWsSessionService({
      sessionRepository: createSessionRepository(db),
      now: Date.now,
    }),
    searchService: service,
    bus,
    registry,
    allowedOrigin: 'http://localhost:5173',
    requireTls: false,
    maxConnectionsPerUser: 5,
    logger: base.logger,
    now: Date.now,
  });
  const ip = createIpPool(89);
  const harness = {
    pool,
    origin,
    preflightFault: false,
    advanceRateClock(ms: number) {
      rateTime += ms;
    },
    async request(
      path: string,
      options: {
        cookie?: string;
        method?: string;
        body?: unknown;
        rawBody?: string;
        headers?: Record<string, string>;
      } = {},
    ) {
      return nativeFetch(`${origin}/api/search${path}`, {
        method: options.method ?? 'GET',
        headers: {
          origin: 'http://localhost:5173',
          'content-type': 'application/json',
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...options.headers,
        },
        ...(options.rawBody !== undefined
          ? { body: options.rawBody }
          : options.body !== undefined
            ? { body: JSON.stringify(options.body) }
            : {}),
      });
    },
    async account() {
      const a = await createVerifiedAccount(authHarness, ip);
      const session = await authHarness.auth.api.getSession({
        headers: new Headers({ cookie: a.cookie }),
      });

      if (!session) throw new Error('Missing Auth session.');

      return { cookie: a.cookie, userId: session.user.id };
    },
    async start(cookie: string): Promise<SearchSession> {
      const input = {
        configuration: createDefaultSearchConfiguration(7),
        evaluation: {
          pair: 'BTCUSDT',
          timeframe: '1h',
          from: '2026-01-01',
          to: '2026-01-02',
          capitalUsd: 10000,
          feePercent: 0.1,
          slippageBps: 5,
        },
      };
      const p = searchPreflightResponseSchema.parse(
        await (await harness.request('/preflight', { cookie, method: 'POST', body: input })).json(),
      );

      return searchStartResponseSchema.parse(
        await (
          await harness.request('/sessions', {
            cookie,
            method: 'POST',
            body: { ...input, preflightDigest: p.preflightDigest },
            headers: { 'Idempotency-Key': randomUUID() },
          })
        ).json(),
      ).session;
    },
    async seedAccepted(
      sessionId: string,
      options: { state?: 'accepted_success' | 'pending'; totalTrades?: number } = {},
    ) {
      const candidateId = randomUUID();
      const definition = {
        kind: 'rsi' as const,
        period: 14,
        oversold: 30,
        overbought: 70,
        allowShort: false,
        stopLossPercent: null,
        takeProfitPercent: null,
      };
      const records = Buffer.alloc(96);

      for (let i = 0; i < 2; i++) {
        const values = [Date.UTC(2026, 0, 1) + i * 3600000, 100, 110, 90, 105, 10];

        values.forEach((v, j) => records.writeDoubleLE(v, i * 48 + j * 8));
      }
      const candleBytes = Buffer.concat([Buffer.from('cf-search-candles-v1\0'), records]);
      const digest = createHash('sha256').update(candleBytes).digest('hex');
      const connection = await pool.connect();

      try {
        await connection.query('BEGIN');
        const session = await connection.query<{ user_id: string; snapshot_id: string }>(
          'SELECT user_id,snapshot_id FROM search_sessions WHERE id=$1 FOR UPDATE',
          [sessionId],
        );
        const row = session.rows[0];

        if (!row) throw new Error('Missing fixture session.');
        await connection.query(
          "UPDATE search_snapshots SET input_state='ready',ready_at=statement_timestamp(),candle_digest=$2,candle_format='cf-search-candles-v1',candle_count=2,warmup_count=0,first_open_time_ms=$3,last_open_time_ms=$4 WHERE id=$1",
          [row.snapshot_id, digest, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1) + 3600000],
        );
        await connection.query(
          'INSERT INTO search_candle_chunks(snapshot_id,chunk_index,payload,candle_count,payload_digest) VALUES($1,0,$2,2,$3)',
          [row.snapshot_id, records, createHash('sha256').update(records).digest('hex')],
        );
        const accepted = options.state !== 'pending';
        const identity = canonicalSearchIdentity(definition);

        await connection.query(
          "INSERT INTO search_candidates(id,user_id,session_id,sequence,round_number,identity,identity_digest,definition_json,name_snapshot,state,current_attempt_no,accepted_attempt_no,budget_reserved,score,net_return_percent,max_drawdown_percent,win_rate_percent,total_trades,accepted_at) VALUES($1,$2,$3,1,1,$4,$5,$6,'RSI 14',$7,1,$8,false,$9,$10,$11,$12,$13,CASE WHEN $8::integer IS NOT NULL THEN statement_timestamp() ELSE NULL END)",
          [
            candidateId,
            row.user_id,
            sessionId,
            identity,
            createHash('sha256').update(identity).digest('hex'),
            definition,
            accepted ? 'accepted_success' : 'pending',
            accepted ? 1 : null,
            accepted ? '1' : null,
            accepted ? '1' : null,
            accepted ? '-1' : null,
            accepted ? '50' : null,
            accepted ? (options.totalTrades ?? 10) : null,
          ],
        );
        await connection.query(
          "INSERT INTO search_attempts(candidate_id,attempt_no,attempt_token,state,completed_at,outcome) VALUES($1,1,$2,$3,CASE WHEN $4::boolean THEN statement_timestamp() ELSE NULL END,CASE WHEN $4::boolean THEN 'success' ELSE NULL END)",
          [candidateId, randomUUID(), accepted ? 'completed' : 'pending', accepted],
        );
        await connection.query(
          'UPDATE search_sessions SET activity=NULL,emitted_count=1,accepted_sequence=$2,evaluated_count=$2,event_revision=event_revision+1 WHERE id=$1',
          [sessionId, accepted ? 1 : 0],
        );
        await connection.query('COMMIT');
      } catch (error) {
        await connection.query('ROLLBACK');
        throw error;
      } finally {
        connection.release();
      }

      return { candidateId, definition, candleBytes: new Uint8Array(candleBytes), digest };
    },
    async fail(sessionId: string) {
      const connection = await pool.connect();

      try {
        await connection.query('BEGIN');
        await connection.query('SELECT id FROM search_sessions WHERE id=$1 FOR UPDATE', [
          sessionId,
        ]);
        await connection.query(
          "SELECT search_finish_session($1::uuid,'failed','[]'::jsonb,'INPUT_LOAD_FAILED')",
          [sessionId],
        );
        await connection.query('COMMIT');
      } catch (error) {
        await connection.query('ROLLBACK');
        throw error;
      } finally {
        connection.release();
      }
    },
    async connect(cookie: string, headers: Record<string, string> = {}) {
      const socket = new WebSocket(origin.replace('http:', 'ws:') + '/api/search/ws', {
        headers: { origin: 'http://localhost:5173', cookie, ...headers },
      });

      await once(socket, 'open');

      return socket;
    },
    resync() {
      gateway.resync();
    },
    publish(event: SearchBusEvent) {
      return bus.publish(event);
    },
    async revoke(cookie: string) {
      const response = await authHarness.call('/sign-out', { cookie, body: {} });

      if (response.status !== 200) throw new Error('Auth revocation failed.');
    },
    async close() {
      await gateway.close();
      await bus.close();
      await new Promise<void>((resolve, reject) =>
        server.close((e) => {
          if (e) {
            reject(e);
          } else {
            resolve();
          }
        }),
      );
    },
  };

  return harness;
}

export type SearchHttpHarness = Awaited<ReturnType<typeof createSearchHttpHarness>>;
