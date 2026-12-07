/**
 * Faults changed clock steps, command guards, stop checks, replay, and read state.
 * Checks Search MSW contracts with the real HTTP client and a controlled clock.
 * Uses isolated in-memory sessions. No database or Worker is required.
 * Run the Web test command with this file path.
 * Expected lifecycle and error results follow the Search HTTP contract.
 */
import { setupServer } from 'msw/node';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { discoveryHandlers, resetDiscoveryMockState } from '../../mocks/discovery.handlers';
import {
  getActiveSearch,
  getSearchDetail,
  preflightSearch,
  startSearch,
  controlSearch,
  getSearchNotifications,
  markSearchNotificationRead,
  retestSearchCandidate,
  saveSearchCandidate,
} from '~/api/discovery';
import { searchBundle } from '../support/search-fixtures';
const server = setupServer(...discoveryHandlers);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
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

async function start(
  candidates: number | null = 500,
  timeMinutes: number | null = null,
  stagnantRounds: number | null = null,
) {
  const base = searchBundle('1');

  base.session.configuration.stopConditions = { candidates, timeMinutes, stagnantRounds };
  const preview = await preflightSearch({
    configuration: base.session.configuration,
    evaluation: base.session.evaluation,
  });

  return startSearch(
    {
      configuration: preview.configuration,
      evaluation: preview.evaluation,
      preflightDigest: preview.preflightDigest,
    },
    '00000000-0000-4000-8000-000000000009',
  );
}

it('keeps progress across Pause and Resume and retains results after Stop', async () => {
  expect((await getActiveSearch()).session).toBeNull();
  const initial = await start();

  vi.setSystemTime(new Date('2026-01-01T00:00:02Z'));
  let detail = await getSearchDetail(initial.session.id, {
    sort: 'score',
    limit: 25,
    candidateId: null,
  });

  expect(detail.session.progress.evaluated).toBe('50');
  const pausing = await controlSearch(initial.session.id, 'pause', {
    expectedCommandRevision: detail.session.commandRevision,
  });

  expect(pausing.session.status).toBe('pausing');
  detail = await getSearchDetail(initial.session.id, {
    sort: 'score',
    limit: 25,
    candidateId: null,
  });
  expect(detail.session.status).toBe('paused');
  vi.setSystemTime(new Date('2026-01-01T01:00:00Z'));
  expect(
    (await getSearchDetail(initial.session.id, { sort: 'score', limit: 25, candidateId: null }))
      .session.progress.evaluated,
  ).toBe('50');
  const resumed = await controlSearch(initial.session.id, 'resume', {
    expectedCommandRevision: detail.session.commandRevision,
  });

  vi.setSystemTime(new Date('2026-01-01T01:00:01Z'));
  detail = await getSearchDetail(initial.session.id, {
    sort: 'score',
    limit: 25,
    candidateId: null,
  });
  const stopped = await controlSearch(initial.session.id, 'stop', {
    expectedCommandRevision: resumed.session.commandRevision,
  });

  expect(stopped.session.status).toBe('stopped');
  expect(stopped.session.progress.evaluated).toBe('75');
  expect(detail.leaderboard.items).toHaveLength(10);
});
it('rejects stale command revisions without changing the session', async () => {
  const initial = await start();

  await expect(
    controlSearch(initial.session.id, 'pause', { expectedCommandRevision: '0' }),
  ).rejects.toMatchObject({ status: 409, body: { error: { code: 'STALE_COMMAND' } } });
  expect((await getActiveSearch()).session?.status).toBe('running');
});
it.each([
  [10, null, null, '10'],
  [null, 2, null, '50'],
  [null, null, 1, '50'],
  [100, 1, 50, '25'],
] as const)(
  'stops on the first enabled bound %s %s %s',
  async (candidates, minutes, stagnant, evaluated) => {
    const initial = await start(candidates, minutes, stagnant);

    vi.setSystemTime(new Date('2026-01-01T00:00:10Z'));
    const detail = await getSearchDetail(initial.session.id, {
      sort: 'score',
      limit: 25,
      candidateId: null,
    });

    expect(detail.session.status).toBe('completed');
    expect(detail.session.progress.evaluated).toBe(evaluated);
  },
);
it('replays the same Start operation and rejects a changed body with that key', async () => {
  const initial = await start();
  const again = await start();

  expect(again.session.id).toBe(initial.session.id);
  expect(again.replayed).toBe(true);
  const base = searchBundle('1');

  await expect(
    startSearch(
      {
        configuration: base.session.configuration,
        evaluation: base.session.evaluation,
        preflightDigest: 'changed',
      },
      '00000000-0000-4000-8000-000000000009',
    ),
  ).rejects.toMatchObject({ body: { error: { code: 'OPERATION_KEY_REUSED' } } });
});
it('retains terminal notification read state on another HTTP read', async () => {
  const initial = await start();

  await controlSearch(initial.session.id, 'stop', {
    expectedCommandRevision: initial.session.commandRevision,
  });
  const page = await getSearchNotifications({ limit: 25, unreadOnly: false });

  expect(page.items).toHaveLength(1);
  const item = page.items[0];

  if (!item) throw new Error('Missing notification.');
  expect(item.readAt).toBeNull();
  await markSearchNotificationRead(item.eventId);
  expect((await getSearchNotifications({ limit: 25, unreadOnly: false })).items[0]?.readAt).toBe(
    '2026-01-01T00:00:00.000Z',
  );
});

it('keeps the second candidate definition in detail, Re-test, and Save', async () => {
  const initial = await start();

  vi.setSystemTime(new Date('2026-01-01T00:00:02Z'));
  const candidate = '00000000-0000-4000-8000-000000000101';
  const detail = await getSearchDetail(initial.session.id, {
    sort: 'score',
    limit: 25,
    candidateId: candidate,
  });
  const retest = await retestSearchCandidate(initial.session.id, candidate);
  const saved = await saveSearchCandidate(
    initial.session.id,
    candidate,
    'Second candidate identity',
  );

  for (const definition of [
    detail.candidate?.definition,
    retest.definition,
    saved.strategy.executableDefinition,
  ]) {
    expect(JSON.stringify(definition)).toContain('"kind":"bollinger_bands"');
    expect(JSON.stringify(definition)).not.toContain('"kind":"support_resistance"');
  }
  expect(retest.rules).toEqual([
    'MA, Bollinger Bands each vote BUY, SELL or HOLD on every candle',
    'Majority vote decides the signal; ties hold',
  ]);
});
