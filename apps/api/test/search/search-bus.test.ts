// This test sends a strict Search event through real PostgreSQL LISTEN and NOTIFY.
// No Auth, HTTP server, Worker, engine artifact, or fake bus runs in this test.
// Expected results follow the Search bus port in docs/architecture/22-api-endpoints.md.
// Run: pnpm --filter @crypto-force/api test -- test/search/search-bus.test.ts.
import { pino } from 'pino';
import { expect, it } from 'vitest';
import { createPgNotifySearchBus } from '../../src/providers/search/pg-notify-search-bus';
import { getTestDatabaseUrl } from '../test-database';
import type { SearchBusEvent } from '@crypto-force/shared';
it('delivers one strict event through PostgreSQL', async () => {
  const options = {
    connectionString: getTestDatabaseUrl().testUrl,
    logger: pino({ level: 'silent' }),
  };
  const sender = createPgNotifySearchBus(options);
  const receiver = createPgNotifySearchBus(options);
  let resolve!: (event: SearchBusEvent) => void;
  const received = new Promise<SearchBusEvent>((r) => {
    resolve = r;
  });
  const seen: SearchBusEvent[] = [];
  const off = await receiver.subscribe((event) => {
    seen.push(event);
    resolve(event);
  });
  const event: SearchBusEvent = {
    kind: 'changed',
    userId: 'u1',
    sessionId: '00000000-0000-4000-8000-000000000001',
    eventRevision: '2',
    commandRevision: '1',
    eventId: null,
  };

  try {
    await sender.publish(event);
    expect(await received).toEqual(event);
    expect(seen).toEqual([event]);
  } finally {
    await off();
    await receiver.close();
    await sender.close();
  }
});
