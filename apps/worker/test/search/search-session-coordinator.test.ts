// Fault evidence: Dropping a rejected candidate fails the next-round identity assertion.
// Tests Search search-session-coordinator with PostgreSQL and injected boundary drivers.
// Run: pnpm --filter @crypto-force/worker exec vitest run test/search/search-session-coordinator.test.ts
// Expected results come from the Discovery task contract and literal fixture data.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineCandle, SearchEngineArtifactModule } from '@crypto-force/shared';
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import {
  createSearchArtifactLoader,
  defaultSearchEngineArtifactPath,
  registerWorkerSearchArtifact,
} from '../../src/search/artifact-loader';
import { createSearchSessionCoordinator } from '../../src/search/search-session-coordinator';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('The test fixture is missing.');

  return value;
}

let pool: pg.Pool;
let digest: string;
let module: SearchEngineArtifactModule;
let loader: ReturnType<typeof createSearchArtifactLoader>;

beforeAll(async () => {
  pool = await createSearchTestDatabase();
  digest = (await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())).digest;
  loader = createSearchArtifactLoader({
    pool,
    cacheDirectory: await mkdtemp(join(tmpdir(), 'cf-coordinator-')),
  });
  module = (await loader.load(digest)).module;
}, 60_000);
afterAll(async () => {
  await pool.end();
});
const repository = () => createWorkerSearchRepository(pool);
const candles: EngineCandle[] = Array.from({ length: 240 }, (_, i) => ({
  openTime: 1767225600000 + i * 3_600_000,
  open: 100,
  high: 102,
  low: 98,
  close: 101,
  volume: 5,
  isClosed: true,
}));

function coordinator(
  loadCandles = vi.fn(() =>
    Promise.resolve({ candles, tradingStartTimeMs: required(candles[20]).openTime }),
  ),
) {
  const publishChanged = vi.fn(() => Promise.resolve());
  const c = createSearchSessionCoordinator({
    repository: repository(),
    recovery: createWorkerSearchRecoveryRepository(pool),
    artifactLoader: loader,
    loadCandles,
    publishChanged,
    logger: pino({ level: 'silent' }),
  });

  return { c, publishChanged };
}

type Stop = {
  candidates: number | null;
  timeMinutes: number | null;
  stagnantRounds: number | null;
};

async function leased(
  inputState: 'ready' | 'loading' = 'ready',
  stopConditions: Stop = { candidates: 1000, timeMinutes: null, stagnantRounds: null },
) {
  const s = await insertSearchSession(pool, { inputState, buildDigest: digest, stopConditions });
  const lease = await repository().acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);

  return { ...s, epoch: lease.coordinatorEpoch };
}

async function expected(sessionId: string, count: number) {
  const { configuration_json } = required(
    (
      await pool.query<{ configuration_json: unknown }>(
        'SELECT configuration_json FROM search_snapshots s JOIN search_sessions x ON x.snapshot_id = s.id WHERE x.id = $1',
        [sessionId],
      )
    ).rows[0],
  );
  const stream = module.openSearchStream({ configuration: configuration_json });

  return Array.from({ length: count }, () => required(stream.next() ?? undefined).identity);
}

const identities = async (sessionId: string) =>
  (
    await pool.query<{ identity: string }>(
      'SELECT identity FROM search_candidates WHERE session_id = $1 ORDER BY sequence',
      [sessionId],
    )
  ).rows.map((r) => r.identity);

async function complete(sessionId: string, epoch: bigint, limit: number) {
  const rows = (
    await pool.query<{ attempt_token: string }>(
      "SELECT a.attempt_token FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id WHERE c.session_id = $1 AND a.state = 'pending' ORDER BY c.sequence LIMIT $2",
      [sessionId, limit],
    )
  ).rows;

  for (const { attempt_token } of rows) {
    await repository().startAttempt({ attemptToken: attempt_token, coordinatorEpoch: epoch });
    await repository().recordCompletion({
      attemptToken: attempt_token,
      coordinatorEpoch: epoch,
      outcome: {
        kind: 'success',
        metrics: {
          score: 1,
          netReturnPercent: 1,
          maxDrawdownPercent: -1,
          winRatePercent: 50,
          totalTrades: 2,
          profitFactor: null,
          sharpeRatio: null,
        },
      },
    });
  }
}

const session = async (id: string) =>
  required(
    (
      await pool.query<{ status: string; emitted_count: string }>(
        'SELECT * FROM search_sessions WHERE id = $1',
        [id],
      )
    ).rows[0],
  );

it('publishes the input, then admits one round in generator order', async () => {
  const s = await leased('loading');
  const { c, publishChanged } = coordinator();

  expect(await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe('continue');
  await c.drainInputLoads();
  expect(
    (
      await pool.query('SELECT input_state, warmup_count FROM search_snapshots WHERE id = $1', [
        s.snapshotId,
      ])
    ).rows[0],
  ).toEqual({ input_state: 'ready', warmup_count: '20' });
  publishChanged.mockClear();
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 25));
  expect(publishChanged).toHaveBeenCalledTimes(1);
}, 60_000);
it('fails the session when the candles do not load', async () => {
  const s = await leased('loading');
  const { c } = coordinator(vi.fn(() => Promise.reject(new Error('provider down'))));

  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await c.drainInputLoads();
  expect(await session(s.sessionId)).toMatchObject({
    status: 'failed',
    failure_code: 'INPUT_LOAD_FAILED',
  });
}, 60_000);
it('keeps the rejected candidate and opens the next round after all 25 apply', async () => {
  const s = await leased();
  const { c } = coordinator();

  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await complete(s.sessionId, s.epoch, 1);
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect((await session(s.sessionId)).emitted_count).toBe('25');
  await complete(s.sessionId, s.epoch, 24);
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 50));
}, 60_000);
it('continues after a takeover with the same order', async () => {
  const s = await leased();

  await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await complete(s.sessionId, s.epoch, 25);
  await pool.query(
    "UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1",
    [s.sessionId],
  );
  const lease = await repository().acquireLease({ sessionId: s.sessionId, coordinatorId: 'c2' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 50));
}, 60_000);
it('pauses a drained pausing session', async () => {
  const s = await leased();

  await pool.query("UPDATE search_sessions SET status = 'pausing' WHERE id = $1", [s.sessionId]);
  expect(await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe(
    'ended',
  );
  expect((await session(s.sessionId)).status).toBe('paused');
}, 60_000);
it('completes at the time limit before it admits a candidate', async () => {
  const s = await leased('ready', { candidates: null, timeMinutes: 1, stagnantRounds: null });

  await pool.query(
    "UPDATE search_sessions SET active_since = statement_timestamp() - interval '61 seconds' WHERE id = $1",
    [s.sessionId],
  );
  expect(await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe(
    'ended',
  );
  expect(await session(s.sessionId)).toMatchObject({
    status: 'completed',
    stop_reasons_json: ['time'],
    emitted_count: '0',
  });
}, 60_000);
it('fails the session when the replayed stream is shorter than the emitted count', async () => {
  const s = await leased();

  await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await pool.query(
    "UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1",
    [s.sessionId],
  );
  const lease = await repository().acquireLease({ sessionId: s.sessionId, coordinatorId: 'c2' });

  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  const shortLoader = {
    async load(buildDigest: string) {
      const artifact = await loader.load(buildDigest);

      return {
        ...artifact,
        module: {
          ...artifact.module,
          openSearchStream(input: { configuration: unknown }) {
            const stream = artifact.module.openSearchStream(input);

            return { ...stream, next: () => null };
          },
        },
      };
    },
  };
  const c = createSearchSessionCoordinator({
    repository: repository(),
    recovery: createWorkerSearchRecoveryRepository(pool),
    artifactLoader: shortLoader,
    loadCandles: vi.fn(),
    publishChanged: vi.fn(() => Promise.resolve()),
    logger: pino({ level: 'silent' }),
  });

  expect(await c.step({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch })).toBe(
    'ended',
  );
  expect(await session(s.sessionId)).toMatchObject({
    status: 'failed',
    failure_code: 'REPLAY_MISMATCH',
  });
}, 60_000);
