import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type {
  BacktestBusEvent,
  BacktestProgressBus,
  BacktestWsServerEvent,
} from '@crypto-force/shared';
import { fromNodeHeaders } from 'better-auth/node';
import type { Logger } from 'pino';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { Auth } from '../../configs/auth';
import type { WsSessionService } from '../../services/ws-session.service';

const WS_PATH = '/api/backtests/ws';
const MAX_PAYLOAD_BYTES = 4_096;
const MAX_BUFFERED_BYTES = 65_536;
const HEARTBEAT_INTERVAL_MS = 5_000;
const MEMORY_SESSION_CHECK_MS = 1_000;
const DB_SESSION_CHECK_MS = 3_000;
const BUS_RETRY_MS = 1_000;

export interface BacktestWsGateway {
  revokeSession(sessionId: string): void;
  close(): Promise<void>;
}

interface ClientConnection {
  id: string;
  ws: WebSocket;
  userId: string;
  sessionId: string;
  expiresAt: number;
  closed: boolean;
}

function rejectUpgrade(socket: Duplex, statusCode: 401 | 403, statusText: string) {
  socket.write(`HTTP/1.1 ${String(statusCode)} ${statusText}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function isTlsRequest(req: IncomingMessage): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];

  if (typeof forwardedProto === 'string' && forwardedProto.toLowerCase() === 'https') {
    return true;
  }

  return 'encrypted' in req.socket && Boolean((req.socket as { encrypted?: boolean }).encrypted);
}

/** Frames that a browser receives; `cancel_requested` is internal to API and Worker (ADR-018). */
function frameForEvent(event: BacktestBusEvent): string | undefined {
  switch (event.type) {
    case 'progress':
      return JSON.stringify({
        type: 'backtest_progress',
        runId: event.runId,
        progressPercent: event.progressPercent,
        updatedAt: event.updatedAt,
      });
    case 'completed':
      return JSON.stringify({ type: 'backtest_completed', run: event.run });
    case 'failed':
      return JSON.stringify({ type: 'backtest_failed', run: event.run });
    case 'cancelled':
      return JSON.stringify({ type: 'backtest_cancelled', run: event.run });
    case 'cancel_requested':
      return undefined;
  }
}

export function attachBacktestWs({
  server,
  auth,
  wsSessionService,
  progressBus,
  allowedOrigin,
  requireTls,
  maxConnectionsPerUser,
  logger,
  now,
}: {
  server: Server;
  auth: Auth;
  wsSessionService: WsSessionService;
  progressBus: BacktestProgressBus;
  allowedOrigin: string;
  requireTls: boolean;
  maxConnectionsPerUser: number;
  logger: Logger;
  now: () => number;
}): BacktestWsGateway {
  const expectedOrigin = new URL(allowedOrigin).origin;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  const connections = new Map<string, ClientConnection>();
  const userConnections = new Map<string, Set<ClientConnection>>();
  const sessionConnections = new Map<string, Set<ClientConnection>>();
  let closing = false;
  let dbCheckRunning = false;
  let unsubscribeBus: (() => Promise<void>) | undefined;
  let busRetryTimer: ReturnType<typeof setTimeout> | undefined;

  function sendError(
    ws: WebSocket,
    code: Extract<BacktestWsServerEvent, { type: 'error' }>['code'],
    message: string,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'error', code, message }));
  }

  function cleanupConnection(client: ClientConnection, closeCode?: number) {
    if (client.closed) return;
    client.closed = true;
    connections.delete(client.id);
    const byUser = userConnections.get(client.userId);

    if (byUser) {
      byUser.delete(client);

      if (byUser.size === 0) userConnections.delete(client.userId);
    }
    const bySession = sessionConnections.get(client.sessionId);

    if (bySession) {
      bySession.delete(client);

      if (bySession.size === 0) sessionConnections.delete(client.sessionId);
    }

    if (closeCode !== undefined) {
      logger.info(
        { path: WS_PATH, clientId: client.id, closeCode },
        'Backtest WebSocket connection closed.',
      );
    }
  }

  function closeSlowConsumer(client: ClientConnection) {
    if (client.closed) return;
    const bufferedAmount = client.ws.bufferedAmount;

    logger.warn(
      { path: WS_PATH, clientId: client.id, closeCode: 4008, bufferedAmount },
      'Closed slow Backtest WebSocket consumer.',
    );
    cleanupConnection(client);

    if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
      client.ws.close(4008, 'Slow consumer');
    }
  }

  function deliverFrame(client: ClientConnection, frame: string) {
    if (client.closed || client.ws.readyState !== WebSocket.OPEN) return;

    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      closeSlowConsumer(client);

      return;
    }
    client.ws.send(frame);

    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      closeSlowConsumer(client);
    }
  }

  function revokeSessions(sessionIds: string[]) {
    let closedCount = 0;

    for (const sessionId of sessionIds) {
      const targets = sessionConnections.get(sessionId);

      if (!targets || targets.size === 0) continue;

      for (const client of [...targets]) {
        closedCount += 1;
        cleanupConnection(client);

        if (
          client.ws.readyState === WebSocket.OPEN ||
          client.ws.readyState === WebSocket.CONNECTING
        ) {
          client.ws.close(4401, 'Session expired or revoked');
        }
      }
    }

    if (closedCount > 0) {
      logger.info(
        { path: WS_PATH, closeCode: 4401, revokedWsSessionsCount: closedCount },
        'Closed Backtest WebSocket connections after session expiration or revocation.',
      );
    }
  }

  function handleEvent(event: BacktestBusEvent) {
    const frame = frameForEvent(event);

    if (frame === undefined) return;
    const targets = userConnections.get(event.userId);

    if (!targets) return;

    for (const client of [...targets]) {
      deliverFrame(client, frame);
    }
  }

  async function subscribeToBus(): Promise<void> {
    try {
      const unsubscribe = await progressBus.subscribe(handleEvent);

      if (closing) {
        await unsubscribe();

        return;
      }
      unsubscribeBus = unsubscribe;
    } catch (error) {
      logger.error(
        { path: WS_PATH, err: error },
        'Failed to subscribe to the Backtest progress bus.',
      );

      if (!closing) {
        busRetryTimer = setTimeout(() => {
          busRetryTimer = undefined;
          subscriptionAttempt = subscribeToBus();
        }, BUS_RETRY_MS);
      }
    }
  }

  let subscriptionAttempt = subscribeToBus();

  const heartbeatTimer = setInterval(() => {
    if (closing || connections.size === 0) return;
    const frame = JSON.stringify({ type: 'heartbeat', serverTime: now() });

    for (const client of [...connections.values()]) {
      deliverFrame(client, frame);
    }
  }, HEARTBEAT_INTERVAL_MS);

  const memorySessionTimer = setInterval(() => {
    if (closing || connections.size === 0) return;
    const active = [...connections.values()].map((client) => ({
      sessionId: client.sessionId,
      expiresAt: client.expiresAt,
    }));
    const expired = wsSessionService.findExpiredInMemory(active);

    if (expired.length > 0) revokeSessions(expired);
  }, MEMORY_SESSION_CHECK_MS);

  const dbSessionTimer = setInterval(() => {
    if (closing || dbCheckRunning || connections.size === 0) return;
    dbCheckRunning = true;
    const start = performance.now();
    const active = [...connections.values()].map((client) => ({
      sessionId: client.sessionId,
      expiresAt: client.expiresAt,
    }));

    void wsSessionService
      .findExpiredOrRevoked(active)
      .then((revoked) => {
        const sessionRevalidationDurationMs = performance.now() - start;

        if (revoked.length > 0) {
          revokeSessions(revoked);
        }
        logger.debug(
          {
            path: WS_PATH,
            sessionRevalidationDurationMs,
            checkedConnections: active.length,
            revokedCount: revoked.length,
          },
          'Completed batch Backtest WebSocket session revalidation.',
        );
      })
      .catch((error: unknown) => {
        logger.warn(
          { path: WS_PATH, err: error },
          'Failed batch Backtest WebSocket session revalidation.',
        );
      })
      .finally(() => {
        dbCheckRunning = false;
      });
  }, DB_SESSION_CHECK_MS);

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (req.url ?? '').split('?')[0];

    if (pathname !== WS_PATH) return;

    if (closing) {
      rejectUpgrade(socket, 403, 'Forbidden');

      return;
    }

    const origin = req.headers.origin;

    if (!origin || origin !== expectedOrigin) {
      logger.warn(
        { path: WS_PATH, upgradeStatus: 403, reason: 'origin' },
        'Rejected Backtest WebSocket upgrade with invalid origin.',
      );
      rejectUpgrade(socket, 403, 'Forbidden');

      return;
    }

    if (requireTls && !isTlsRequest(req)) {
      logger.warn(
        { path: WS_PATH, upgradeStatus: 403, reason: 'tls' },
        'Rejected non-TLS Backtest WebSocket upgrade in production.',
      );
      rejectUpgrade(socket, 403, 'Forbidden');

      return;
    }

    void auth.api
      .getSession({ headers: fromNodeHeaders(req.headers) })
      .then(async (sessionResult) => {
        await subscriptionAttempt;

        if (closing || unsubscribeBus === undefined || socket.destroyed) {
          if (!socket.destroyed) rejectUpgrade(socket, 403, 'Forbidden');

          return;
        }

        if (!sessionResult || sessionResult.session.expiresAt.getTime() <= now()) {
          logger.warn(
            { path: WS_PATH, upgradeStatus: 401 },
            'Rejected unauthenticated Backtest WebSocket upgrade.',
          );
          rejectUpgrade(socket, 401, 'Unauthorized');

          return;
        }

        const userId = sessionResult.user.id;
        const sessionId = sessionResult.session.id;
        const expiresAt = sessionResult.session.expiresAt.getTime();

        wss.handleUpgrade(req, socket, head, (ws) => {
          const existingForUser = userConnections.get(userId);

          if ((existingForUser?.size ?? 0) >= maxConnectionsPerUser) {
            sendError(
              ws,
              'CONNECTION_LIMIT_EXCEEDED',
              'Too many live tabs are open for this account.',
            );
            logger.warn(
              {
                path: WS_PATH,
                closeCode: 4429,
                reason: 'CONNECTION_LIMIT_EXCEEDED',
                activeUserConnections: existingForUser?.size ?? 0,
              },
              'Rejected Backtest WebSocket connection above per-account limit.',
            );
            ws.close(4429, 'Connection limit exceeded');

            return;
          }

          const client: ClientConnection = {
            id: randomUUID(),
            ws,
            userId,
            sessionId,
            expiresAt,
            closed: false,
          };

          connections.set(client.id, client);
          const userSet = userConnections.get(userId) ?? new Set<ClientConnection>();

          userSet.add(client);
          userConnections.set(userId, userSet);
          const sessionSet = sessionConnections.get(sessionId) ?? new Set<ClientConnection>();

          sessionSet.add(client);
          sessionConnections.set(sessionId, sessionSet);

          logger.info(
            { path: WS_PATH, upgradeStatus: 101, clientId: client.id },
            'Accepted Backtest WebSocket connection.',
          );

          ws.on('message', (_raw: RawData) => {
            sendError(
              ws,
              'UNSUPPORTED_MESSAGE',
              'The Backtest channel accepts no client messages.',
            );
          });
          ws.on('close', (code) => {
            cleanupConnection(client, code);
          });
          ws.on('error', () => {
            cleanupConnection(client);
          });
        });
      })
      .catch((error: unknown) => {
        logger.warn(
          { path: WS_PATH, err: error },
          'Backtest WebSocket upgrade session check failed.',
        );
        rejectUpgrade(socket, 401, 'Unauthorized');
      });
  };

  server.on('upgrade', handleUpgrade);

  return {
    revokeSession(sessionId) {
      revokeSessions([sessionId]);
    },
    async close() {
      if (closing) return;
      closing = true;
      clearInterval(heartbeatTimer);
      clearInterval(memorySessionTimer);
      clearInterval(dbSessionTimer);

      if (busRetryTimer !== undefined) clearTimeout(busRetryTimer);
      await subscriptionAttempt;

      if (unsubscribeBus !== undefined) {
        await unsubscribeBus();
        unsubscribeBus = undefined;
      }
      server.off('upgrade', handleUpgrade);

      const openClients = [...connections.values()];

      await Promise.all(
        openClients.map(
          (client) =>
            new Promise<void>((resolve) => {
              cleanupConnection(client);

              if (client.ws.readyState === WebSocket.CLOSED) {
                resolve();

                return;
              }
              client.ws.once('close', () => {
                resolve();
              });
              client.ws.close(1001, 'Server shutting down');
            }),
        ),
      );

      await new Promise<void>((resolve) => {
        wss.close(() => {
          resolve();
        });
      });
    },
  };
}
