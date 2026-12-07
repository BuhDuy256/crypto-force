import {
  BACKTEST_EVENTS_CHANNEL,
  backtestBusEventSchema,
  type BacktestBusEvent,
  type BacktestProgressBus,
} from '@crypto-force/shared';
import pg, { type Notification } from 'pg';
import type { Logger } from 'pino';

const MAX_NOTIFY_PAYLOAD_BYTES = 7_500;
const RECONNECT_DELAY_MS = 1_000;

export interface PgNotifyBacktestProgressBusOptions {
  connectionString: string;
  logger: Logger;
}

/** Builds the `LISTEN/NOTIFY` transport of Backtest progress events behind `BacktestProgressBus` (ADR-018). */
export function createPgNotifyBacktestProgressBus({
  connectionString,
  logger,
}: PgNotifyBacktestProgressBusOptions): BacktestProgressBus {
  const publisher = new pg.Pool({ connectionString });
  const subscribers = new Set<(event: BacktestBusEvent) => void>();
  let listener: pg.Client | undefined;
  let connecting: Promise<void> | undefined;
  let reconnectTimer: NodeJS.Timeout | undefined;
  let closing: Promise<void> | undefined;
  let closed = false;

  publisher.on('error', (error) => {
    logger.error({ err: error }, 'Backtest progress bus publisher error');
  });

  function handleNotification(notification: Notification): void {
    if (notification.channel !== BACKTEST_EVENTS_CHANNEL || !notification.payload) return;

    let value: unknown;

    try {
      value = JSON.parse(notification.payload);
    } catch (error) {
      logger.warn({ err: error }, 'Ignored malformed backtest event payload');

      return;
    }

    const parsed = backtestBusEventSchema.safeParse(value);

    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, 'Ignored invalid backtest event payload');

      return;
    }

    for (const subscriber of subscribers) {
      try {
        subscriber(parsed.data);
      } catch (error) {
        logger.error({ err: error }, 'Backtest event subscriber failed');
      }
    }
  }

  function scheduleReconnect(): void {
    if (closed || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      void openListener().catch(() => {
        // openListener logs the failure and schedules the next attempt.
      });
    }, RECONNECT_DELAY_MS);
    reconnectTimer.unref();
  }

  async function openListener(): Promise<void> {
    if (closed) return;

    if (listener) {
      if (connecting) await connecting;

      return;
    }

    const client = new pg.Client({ connectionString });

    listener = client;
    client.on('notification', handleNotification);
    client.on('error', (error) => {
      logger.error({ err: error }, 'Backtest progress bus connection error');

      if (listener === client) listener = undefined;
      scheduleReconnect();
    });
    client.on('end', () => {
      if (listener === client) listener = undefined;
      scheduleReconnect();
    });

    connecting = (async () => {
      await client.connect();
      await client.query(`LISTEN ${BACKTEST_EVENTS_CHANNEL}`);
    })();

    try {
      await connecting;
    } catch (error) {
      if (listener === client) listener = undefined;
      logger.error({ err: error }, 'Failed to listen for backtest events');
      await client.end().catch(() => undefined);
      scheduleReconnect();
      throw error;
    } finally {
      connecting = undefined;
    }
  }

  return {
    async publish(event) {
      const parsed = backtestBusEventSchema.parse(event);
      const payload = JSON.stringify(parsed);
      const bytes = Buffer.byteLength(payload, 'utf8');

      if (bytes > MAX_NOTIFY_PAYLOAD_BYTES) {
        throw new Error(`Backtest event payload has ${bytes} bytes; NOTIFY accepts at most 7,500.`);
      }
      await publisher.query('SELECT pg_notify($1, $2)', [BACKTEST_EVENTS_CHANNEL, payload]);
    },
    async subscribe(onEvent) {
      if (closed) throw new Error('Backtest progress bus is closed.');
      subscribers.add(onEvent);

      try {
        await openListener();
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
        closed = true;
        subscribers.clear();

        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }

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
