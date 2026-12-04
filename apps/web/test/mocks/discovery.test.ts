// Fault: changed throughput to 20, removed terminal transitions and active-session guard.
// All six initial tests failed on these handler faults.
// The competing-limit case failed when time was ignored with a candidate limit.
// Checks Discovery HTTP stubs in Node with MSW and a controlled clock.
// Run: pnpm --filter @crypto-force/web test -- test/mocks/discovery.test.ts
// Expected results: docs/design/prototype/docs/requirements/discovery.md.
import { setupServer } from 'msw/node';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { discoveryHandlers, resetDiscoveryMockState } from '../../mocks/discovery.handlers';
import {
  controlDiscovery,
  getDiscoveryLeaderboard,
  getDiscoverySession,
  startDiscovery,
} from '~/api/discovery';

const server = setupServer(...discoveryHandlers);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T00:00:00Z'));
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: new URL('http://localhost:5173'),
  });
  resetDiscoveryMockState();
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.close();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, 'location');
});

it('keeps progress on pause and resume, and keeps results on stop', async () => {
  expect((await getDiscoverySession()).status).toBe('idle');
  expect(await getDiscoveryLeaderboard()).toEqual([]);
  expect(
    (await startDiscovery({ method: 'random', candidates: 500, minutes: null, stagnant: null }))
      .status,
  ).toBe('running');
  vi.setSystemTime(new Date('2026-12-03T00:00:02Z'));
  await controlDiscovery('pause');
  expect((await getDiscoverySession()).status).toBe('paused');
  expect((await getDiscoverySession()).evaluated).toBe(50);
  vi.setSystemTime(new Date('2026-12-03T01:00:00Z'));
  expect((await getDiscoverySession()).evaluated).toBe(50);
  expect((await controlDiscovery('resume')).evaluated).toBe(50);
  vi.setSystemTime(new Date('2026-12-03T01:00:01Z'));
  expect((await controlDiscovery('stop')).evaluated).toBe(75);
  expect((await getDiscoverySession()).status).toBe('stopped');
  expect((await getDiscoveryLeaderboard())[0]?.name).toBe('MA + RSI + S/R');
});
it.each([
  [
    { method: 'random', candidates: 10, minutes: null, stagnant: null },
    1000,
    'Reached 10 candidates evaluated.',
    10,
  ],
  [
    { method: 'domain', candidates: null, minutes: 2, stagnant: null },
    5000,
    'Reached 2 minutes of search time.',
    50,
  ],
  [
    { method: 'random', candidates: null, minutes: null, stagnant: 1 },
    5000,
    'Reached 1 rounds without improvement.',
    50,
  ],
  [
    { method: 'domain', candidates: 100, minutes: 1, stagnant: 50 },
    10000,
    'Reached 1 minutes of search time.',
    25,
  ],
] as const)('stops at the first enabled limit: %j', async (config, elapsed, reason, evaluated) => {
  await startDiscovery(config);
  vi.setSystemTime(new Date(Date.now() + elapsed));

  expect((await getDiscoverySession()).status).toBe('completed');
  expect((await getDiscoverySession()).reason).toBe(reason);
  expect((await getDiscoverySession()).evaluated).toBe(evaluated);
});
it('fails the Genetic demo and allows a new session with the same settings', async () => {
  const config = { method: 'genetic', candidates: 50, minutes: null, stagnant: null } as const;

  await startDiscovery(config);
  vi.setSystemTime(new Date(Date.now() + 1000));
  expect((await getDiscoverySession()).status).toBe('failed');
  expect((await getDiscoveryLeaderboard()).length).toBe(10);
  await startDiscovery(config);
  expect((await getDiscoverySession()).status).toBe('running');
  expect((await getDiscoverySession()).config).toEqual(config);
  expect((await getDiscoverySession()).evaluated).toBe(0);
});
it('rejects invalid settings and illegal transitions without losing state', async () => {
  await expect(
    startDiscovery({ method: 'random', candidates: 9, minutes: null, stagnant: null }),
  ).rejects.toThrow('invalid');
  await expect(
    startDiscovery({ method: 'random', candidates: null, minutes: null, stagnant: null }),
  ).rejects.toThrow('invalid');
  await expect(controlDiscovery('resume')).rejects.toThrow('state');
  await startDiscovery({ method: 'random', candidates: 100, minutes: 10, stagnant: 5 });
  await expect(
    startDiscovery({ method: 'domain', candidates: 100, minutes: null, stagnant: null }),
  ).rejects.toThrow('state');
  expect((await getDiscoverySession()).config.method).toBe('random');
});
