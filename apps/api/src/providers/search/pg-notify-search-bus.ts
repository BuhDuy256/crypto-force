import {
  SEARCH_EVENTS_CHANNEL,
  searchBusEventSchema,
  type SearchEventBus,
  type SearchBusEvent,
} from '@crypto-force/shared';
import pg, { type Notification } from 'pg';
import type { Logger } from 'pino';

export function createPgNotifySearchBus({
  connectionString,
  logger,
  onRestored,
}: {
  connectionString: string;
  logger: Logger;
  onRestored?: () => void;
}): SearchEventBus {
  const publisher = new pg.Pool({ connectionString });
  const subscribers = new Set<(event: SearchBusEvent) => void>();
  let listener: pg.Client | undefined;
  let connecting: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  const state = { closed: false, ready: false, lost: false };
  let closing: Promise<void> | undefined;

  publisher.on('error', () => {
    logger.error({ code: 'SEARCH_BUS_PUBLISH_FAILED' }, 'The Search bus publisher failed.');
  });

  function deliver(notification: Notification) {
    if (notification.channel !== SEARCH_EVENTS_CHANNEL) return;
    let parsed;

    try {
      parsed = searchBusEventSchema.safeParse(JSON.parse(notification.payload ?? ''));
    } catch {
      logger.warn({ code: 'SEARCH_BUS_INVALID_EVENT' }, 'The Search bus ignored an invalid event.');

      return;
    }

    if (!parsed.success) {
      logger.warn({ code: 'SEARCH_BUS_INVALID_EVENT' }, 'The Search bus ignored an invalid event.');

      return;
    }

    for (const subscriber of subscribers) {
      try {
        subscriber(parsed.data);
      } catch {
        logger.warn({ code: 'SEARCH_BUS_SUBSCRIBER_FAILED' }, 'A Search bus subscriber failed.');
      }
    }
  }

  function reconnect() {
    if (state.closed || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void open().catch(() => undefined);
    }, 1000);
    timer.unref();
  }

  async function open(): Promise<void> {
    if (state.closed) throw new Error('The Search bus is closed.');

    if (state.ready) return;

    if (connecting) return connecting;
    const client = new pg.Client({ connectionString });

    listener = client;

    function disconnected() {
      if (listener !== client) return;
      state.ready = false;
      state.lost = true;
      listener = undefined;
      client.removeListener('notification', deliver);
      void client.end().catch(() => undefined);
      reconnect();
    }

    client.on('notification', deliver);
    client.on('error', disconnected);
    client.on('end', disconnected);
    connecting = (async () => {
      try {
        await client.connect();
        await client.query(`LISTEN ${SEARCH_EVENTS_CHANNEL}`);

        if (state.closed || listener !== client) {
          await client.end();

          return;
        }
        state.ready = true;

        if (state.lost) {
          state.lost = false;
          onRestored?.();
        }
      } catch (error) {
        disconnected();
        throw error;
      } finally {
        connecting = undefined;
      }
    })();

    return connecting;
  }

  return {
    async publish(event) {
      if (state.closed || state.lost) throw new Error('The Search bus is not available.');
      const parsed = searchBusEventSchema.parse(event);

      await open();

      if (!state.ready) throw new Error('The Search bus is not available.');
      await publisher.query('SELECT pg_notify($1,$2)', [
        SEARCH_EVENTS_CHANNEL,
        JSON.stringify(parsed),
      ]);
    },
    async subscribe(onEvent) {
      if (state.closed) throw new Error('The Search bus is closed.');
      subscribers.add(onEvent);

      try {
        await open();
      } catch (error) {
        subscribers.delete(onEvent);
        throw error;
      }

      return () => {
        subscribers.delete(onEvent);

        return Promise.resolve();
      };
    },
    async close() {
      closing ??= (async () => {
        state.closed = true;
        state.ready = false;
        subscribers.clear();

        if (timer) clearTimeout(timer);

        if (connecting) await connecting.catch(() => undefined);
        const client = listener;

        listener = undefined;

        if (client) await client.end().catch(() => undefined);
        await publisher.end();
      })();
      await closing;
    },
  };
}
