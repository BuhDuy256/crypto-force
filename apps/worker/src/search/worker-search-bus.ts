import pg from 'pg';
import type { Logger } from 'pino';
import {
  SEARCH_EVENTS_CHANNEL,
  searchBusEventSchema,
  type SearchEventBus,
} from '@crypto-force/shared';

export function createWorkerSearchBus(options: {
  connectionString: string;
  logger: Logger;
}): Pick<SearchEventBus, 'publish' | 'close'> {
  const pool = new pg.Pool({ connectionString: options.connectionString });

  pool.on('error', () => {
    options.logger.error('The Search bus connection failed.');
  });

  return {
    async publish(event) {
      await pool.query('SELECT pg_notify($1, $2)', [
        SEARCH_EVENTS_CHANNEL,
        JSON.stringify(searchBusEventSchema.parse(event)),
      ]);
    },
    async close() {
      await pool.end();
    },
  };
}
