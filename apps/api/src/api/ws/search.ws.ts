import { randomUUID } from 'node:crypto';
import type { Server, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { fromNodeHeaders } from 'better-auth/node';
import { WebSocket, WebSocketServer } from 'ws';
import {
  searchBusEventSchema,
  searchWsServerEventSchema,
  type SearchEventBus,
  type SearchBusEvent,
} from '@crypto-force/shared';
import type { Logger } from 'pino';
import type { Auth } from '../../configs/auth';
import type { SearchService } from '../../services/search.service';
import type { WsSessionService } from '../../services/ws-session.service';
import type { SearchConnectionRegistry } from '../../services/search-connection-registry';

export interface SearchWsGateway {
  revokeSession(authSessionId: string): void;
  resync(): void;
  close(): Promise<void>;
}

interface Client {
  id: string;
  ws: WebSocket;
  userId: string;
  sessionId: string;
  expiresAt: number;
  release: () => void;
  closed: boolean;
  window: number;
  frames: number;
}

export function attachSearchWs({
  server,
  auth,
  wsSessionService,
  searchService,
  bus,
  registry,
  allowedOrigin,
  requireTls,
  maxConnectionsPerUser,
  logger,
  now,
}: {
  server: Server;
  auth: Auth;
  wsSessionService: WsSessionService;
  searchService: Pick<SearchService, 'authorizeHint' | 'terminalHint'>;
  bus: SearchEventBus;
  registry: SearchConnectionRegistry;
  allowedOrigin: string;
  requireTls: boolean;
  maxConnectionsPerUser: number;
  logger: Logger;
  now: () => number;
}): SearchWsGateway {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const clients = new Set<Client>();
  const upgrades = new Set<Promise<void>>();
  const pending = new Map<string, { event: SearchBusEvent; changed: boolean }>();
  const lifecycle = { closing: false };
  let flush: NodeJS.Immediate | undefined;
  let draining = false;
  let chain = Promise.resolve();
  let dbRunning = false;
  let unsubscribe: (() => Promise<void>) | undefined;
  let busRetry: NodeJS.Timeout | undefined;

  function cleanup(c: Client) {
    if (c.closed) return;
    c.closed = true;
    clients.delete(c);
    c.release();
  }

  function close(c: Client, code: number) {
    cleanup(c);

    if (c.ws.readyState === WebSocket.OPEN) c.ws.close(code);
  }

  function send(c: Client, value: unknown) {
    if (c.closed || c.ws.readyState !== WebSocket.OPEN) return;

    if (c.ws.bufferedAmount > 65536) {
      close(c, 4008);

      return;
    }
    c.ws.send(JSON.stringify(searchWsServerEventSchema.parse(value)));

    if (c.ws.bufferedAmount > 65536) close(c, 4008);
  }

  function reject(socket: Duplex, code: number) {
    if (socket.destroyed) return;
    socket.end(`HTTP/1.1 ${code} Rejected\r\nConnection: close\r\n\r\n`);
  }

  async function deliver(event: SearchBusEvent, changed: boolean) {
    for (const c of [...clients]) {
      if (c.userId !== event.userId || c.closed) continue;

      try {
        const session = await searchService.authorizeHint(c.userId, event.sessionId);

        if (!session) continue;
        let notification = null;

        if (event.kind === 'terminal') {
          if (event.eventId)
            notification = await searchService.terminalHint(
              c.userId,
              event.sessionId,
              event.eventId,
            );

          if (!notification && !changed) continue;
        }
        const current = await searchService.authorizeHint(c.userId, event.sessionId);

        if (!current) continue;
        const common = {
          sessionId: current.id,
          eventRevision: current.eventRevision,
          commandRevision: current.commandRevision,
          occurredAt: new Date(now()).toISOString(),
        };

        if (notification)
          send(c, {
            ...common,
            type: 'search_terminal',
            eventId: notification.eventId,
            terminalStatus: notification.terminalStatus,
          });
        else send(c, { ...common, type: 'search_changed' });
      } catch {
        close(c, 4401);
      }
    }
  }

  function handle(event: SearchBusEvent) {
    const parsed = searchBusEventSchema.safeParse(event);

    if (!parsed.success || lifecycle.closing) return;
    const e = parsed.data;
    const previous = pending.get(e.sessionId);
    const changed = e.kind === 'changed' || previous?.changed === true;

    if (
      !previous ||
      BigInt(e.eventRevision) > BigInt(previous.event.eventRevision) ||
      (e.eventRevision === previous.event.eventRevision && e.kind === 'terminal')
    ) {
      pending.set(e.sessionId, { event: e, changed });
    } else if (changed) {
      previous.changed = true;
    }

    scheduleFlush();
  }

  function scheduleFlush() {
    if (flush || draining || lifecycle.closing) return;
    flush = setImmediate(() => {
      flush = undefined;
      draining = true;
      const batch = [...pending.values()];

      pending.clear();
      chain = chain
        .then(async () => {
          for (const item of batch) await deliver(item.event, item.changed);
        })
        .catch(() => {
          for (const c of [...clients]) close(c, 4401);
        })
        .finally(() => {
          draining = false;

          if (pending.size) scheduleFlush();
        });
    });
  }

  async function subscribe() {
    try {
      unsubscribe = await bus.subscribe(handle);
    } catch {
      if (!lifecycle.closing)
        busRetry = setTimeout(() => {
          busRetry = undefined;
          subscription = subscribe();
        }, 1000);
    }
  }

  let subscription = subscribe();
  const heartbeat = setInterval(() => {
    for (const c of clients)
      send(c, { type: 'heartbeat', serverTime: new Date(now()).toISOString() });
  }, 5000);
  const memory = setInterval(() => {
    const expired = wsSessionService.findExpiredInMemory(
      [...clients].map((c) => ({ sessionId: c.sessionId, expiresAt: c.expiresAt })),
    );

    for (const c of [...clients]) if (expired.includes(c.sessionId)) close(c, 4401);
  }, 1000);
  const database = setInterval(() => {
    if (dbRunning || lifecycle.closing) return;
    dbRunning = true;
    void wsSessionService
      .findExpiredOrRevoked(
        [...clients].map((c) => ({ sessionId: c.sessionId, expiresAt: c.expiresAt })),
      )
      .then((ids) => {
        for (const c of [...clients]) if (ids.includes(c.sessionId)) close(c, 4401);
      })
      .catch(() => {
        for (const c of [...clients]) close(c, 4401);
      })
      .finally(() => {
        dbRunning = false;
      });
  }, 3000);

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if ((req.url ?? '').split('?')[0] !== '/api/search/ws') return;
    const tls =
      ('encrypted' in req.socket && Boolean(req.socket.encrypted)) ||
      req.headers['x-forwarded-proto'] === 'https';

    if (
      lifecycle.closing ||
      req.headers.origin !== new URL(allowedOrigin).origin ||
      (requireTls && !tls)
    ) {
      reject(socket, 403);

      return;
    }
    const unavailable = () => lifecycle.closing || socket.destroyed;
    const work = (async () => {
      const upgradeState: { release: (() => void) | null; transferred: boolean } = {
        release: null,
        transferred: false,
      };

      try {
        const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

        if (!result || result.session.expiresAt.getTime() <= now()) {
          reject(socket, 401);

          return;
        }
        await subscription;

        if (lifecycle.closing || !unsubscribe || socket.destroyed) {
          reject(socket, 403);

          return;
        }
        upgradeState.release = await registry.acquire(
          result.user.id,
          'socket',
          maxConnectionsPerUser,
        );

        if (unavailable()) return;
        wss.handleUpgrade(req, socket, head, (ws) => {
          if (!upgradeState.release) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'CONNECTION_LIMIT_EXCEEDED',
                message: 'The Search connection limit is reached.',
              }),
            );
            ws.close(4429);

            return;
          }
          const c: Client = {
            id: randomUUID(),
            ws,
            userId: result.user.id,
            sessionId: result.session.id,
            expiresAt: result.session.expiresAt.getTime(),
            release: upgradeState.release,
            closed: false,
            window: performance.now(),
            frames: 0,
          };

          clients.add(c);
          upgradeState.transferred = true;
          ws.on('close', () => {
            cleanup(c);
          });
          ws.on('error', () => {
            cleanup(c);
          });
          ws.on('message', () => {
            const time = performance.now();

            if (time - c.window >= 10000) {
              c.window = time;
              c.frames = 0;
            }
            c.frames++;

            if (c.frames > 20) {
              send(c, {
                type: 'error',
                code: 'RATE_LIMITED',
                message: 'The Search message limit is reached.',
              });
              close(c, 4429);

              return;
            }
            send(c, {
              type: 'error',
              code: 'UNSUPPORTED_MESSAGE',
              message: 'The Search channel accepts no data messages.',
            });
          });
        });
      } catch {
        reject(socket, 401);
      } finally {
        if (!upgradeState.transferred) upgradeState.release?.();
      }
    })();

    upgrades.add(work);
    void work.finally(() => upgrades.delete(work));
  }

  server.on('upgrade', upgrade);
  logger.debug({ code: 'SEARCH_WS_ATTACHED' }, 'The Search gateway is attached.');

  return {
    revokeSession(authSessionId) {
      for (const c of [...clients]) if (c.sessionId === authSessionId) close(c, 4401);
    },
    resync() {
      for (const c of clients)
        send(c, { type: 'resync_required', occurredAt: new Date(now()).toISOString() });
    },
    async close() {
      if (lifecycle.closing) return;
      lifecycle.closing = true;
      server.off('upgrade', upgrade);
      clearInterval(heartbeat);
      clearInterval(memory);
      clearInterval(database);

      if (busRetry) clearTimeout(busRetry);

      if (flush) clearImmediate(flush);
      pending.clear();
      await subscription;
      await Promise.all(upgrades);
      await chain;

      if (unsubscribe) await unsubscribe();

      for (const c of [...clients]) close(c, 1001);
      await new Promise<void>((resolve) => {
        wss.close(() => {
          resolve();
        });
      });
    },
  };
}
