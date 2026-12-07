# Task 25: Session Coordinator Step

Read this file to learn the steps of Task 25, which adds one coordinator step for one leased Search session.

**Type:** Code

**Execution status:** Done after the approved scope extension and grouped verification gate. See the [report](../reports/task-25-session-coordinator.md).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Worker repository interface`, `Worker test fixtures`)
- `docs/architecture/20-state-machine.md` (the heading `Admission, vòng logic và chấp nhận kết quả`)
- `apps/worker/src/repositories/worker-search-recovery.repository.ts`, `apps/worker/src/search/artifact-loader.ts`
- `apps/worker/src/search/candle-snapshot-codec.ts` (the function `encodeCandleSnapshot`)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/worker/src/search/search-session-coordinator.ts`
- Test: `apps/worker/test/search/search-session-coordinator.test.ts`

**Interfaces:**

- Uses: `WorkerSearchRepository`, `WorkerSearchRecoveryRepository` (`recoverAttempts`, `scheduleDueRetries`), `SearchArtifactLoader`, `assertSameNodeMajor`, `registerWorkerSearchArtifact`, `createSearchArtifactLoader`, `defaultSearchEngineArtifactPath`, `encodeCandleSnapshot`. Fixtures from `apps/worker/test/support/search-database.ts`.
- Produces:

```ts
export interface SearchSessionCoordinatorDependencies {
  repository: WorkerSearchRepository;
  recovery: WorkerSearchRecoveryRepository;
  artifactLoader: Pick<SearchArtifactLoader, 'load'>;
  loadCandles(input: { evaluation: SearchEvaluationContext; warmupCount: number; signal: AbortSignal }): Promise<{ candles: EngineCandle[]; tradingStartTimeMs: number }>;
  publishChanged(sessionId: string): Promise<void>;
  logger: Logger;
}
export interface SearchSessionCoordinator {
  step(input: { sessionId: string; coordinatorEpoch: bigint }): Promise<'continue' | 'ended'>;
  drainInputLoads(): Promise<void>;
  forget(sessionId: string): void;
}
export function createSearchSessionCoordinator(dependencies: SearchSessionCoordinatorDependencies): SearchSessionCoordinator;
```

**Rules:**

`step` does these steps in order. Each `fenced`, `mismatch`, `completed`, `failed`, or `paused` result ends the step with `ended`.

1. `loadCoordinatorView`. Return `ended` when the view is null, the status is not `running` or `pausing`, or the epoch differs from the input.
2. `recovery.recoverAttempts`.
3. Input `loading`: when no input load runs for the session in this process, start one and do not await it. Then `settleSession({ inputLoading: true })` and return.
4. `applyAcceptedPrefix`, then `settleSession({ inputLoading: false })`, then `recovery.scheduleDueRetries`.
5. When `settleSession` gave `running`: admit candidates until `admitCandidate` gives `rejected` or the stream gives null. A `rejected` candidate stays in the stream cache, and the next step tries it first.
6. When step 2, 4, or 5 wrote one or more rows, call `publishChanged(sessionId)` one time. A rejected publish is logged and does not change the result.

Stream cache: one entry for each session and epoch. To open it, `artifactLoader.load(view.buildDigest)`, `assertSameNodeMajor(view.nodeMajor)`, and `module.openSearchStream({ configuration: view.configuration })`. Discard `view.emitted - 1` candidates. When `view.emitted > 0`, admit the next candidate again: the result must be `replayed`. A load error or a Node major error calls `failSession` with `ARTIFACT_UNAVAILABLE`.

Input load: `artifactLoader.load(view.buildDigest)` and `assertSameNodeMajor(view.nodeMajor)` first (`ARTIFACT_UNAVAILABLE` on error). Then `loadCandles({ evaluation, warmupCount: view.requiredWarmupBars, signal })`. `warmupCount` of the snapshot is the count of candles with `openTime < tradingStartTimeMs`. Then `encodeCandleSnapshot` and `publishInput`. A candle or codec error calls `failSession` with `INPUT_LOAD_FAILED`. Then `publishChanged`. `forget` aborts the load and deletes the cache entry.

**STOP when:** Task protocol only.

**Forbidden:** Import engine source for generation. Use `evaluated_count` as the generator position.

- [x] **Step 1: Write the failing test**

Run `pnpm --filter @crypto-force/engine build`. Create the test with a Testware header and this code:

```ts
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineCandle, SearchEngineArtifactModule } from '@crypto-force/shared';
import type pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createWorkerSearchRecoveryRepository } from '../../src/repositories/worker-search-recovery.repository';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchArtifactLoader, defaultSearchEngineArtifactPath, registerWorkerSearchArtifact } from '../../src/search/artifact-loader';
import { createSearchSessionCoordinator } from '../../src/search/search-session-coordinator';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool; let digest: string; let module: SearchEngineArtifactModule;
let loader: ReturnType<typeof createSearchArtifactLoader>;
beforeAll(async () => {
  pool = await createSearchTestDatabase();
  digest = (await registerWorkerSearchArtifact(pool, defaultSearchEngineArtifactPath())).digest;
  loader = createSearchArtifactLoader({ pool, cacheDirectory: await mkdtemp(join(tmpdir(), 'cf-coordinator-')) });
  module = (await loader.load(digest)).module;
}, 60_000);
afterAll(async () => { await pool.end(); });
const repository = () => createWorkerSearchRepository(pool);
const candles: EngineCandle[] = Array.from({ length: 240 }, (_, i) => ({ openTime: 1767225600000 + i * 3_600_000, open: 100, high: 102, low: 98, close: 101, volume: 5, isClosed: true }));
function coordinator(loadCandles = vi.fn(() => Promise.resolve({ candles, tradingStartTimeMs: candles[20]!.openTime }))) {
  const publishChanged = vi.fn(() => Promise.resolve());
  const c = createSearchSessionCoordinator({ repository: repository(), recovery: createWorkerSearchRecoveryRepository(pool), artifactLoader: loader, loadCandles, publishChanged, logger: pino({ level: 'silent' }) });
  return { c, publishChanged };
}
type Stop = { candidates: number | null; timeMinutes: number | null; stagnantRounds: number | null };
async function leased(inputState: 'ready' | 'loading' = 'ready', stopConditions: Stop = { candidates: 1000, timeMinutes: null, stagnantRounds: null }) {
  const s = await insertSearchSession(pool, { inputState, buildDigest: digest, stopConditions });
  const lease = await repository().acquireLease({ sessionId: s.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  return { ...s, epoch: lease.coordinatorEpoch };
}
async function expected(sessionId: string, count: number) {
  const { configuration_json } = (await pool.query('SELECT configuration_json FROM search_snapshots s JOIN search_sessions x ON x.snapshot_id = s.id WHERE x.id = $1', [sessionId])).rows[0];
  const stream = module.openSearchStream({ configuration: configuration_json });
  return Array.from({ length: count }, () => stream.next()!.identity);
}
const identities = async (sessionId: string) => (await pool.query('SELECT identity FROM search_candidates WHERE session_id = $1 ORDER BY sequence', [sessionId])).rows.map((r) => r.identity);
async function complete(sessionId: string, epoch: bigint, limit: number) {
  const rows = (await pool.query("SELECT a.attempt_token FROM search_attempts a JOIN search_candidates c ON c.id = a.candidate_id WHERE c.session_id = $1 AND a.state = 'pending' ORDER BY c.sequence LIMIT $2", [sessionId, limit])).rows;
  for (const { attempt_token } of rows) {
    await repository().startAttempt({ attemptToken: attempt_token, coordinatorEpoch: epoch });
    await repository().recordCompletion({ attemptToken: attempt_token, coordinatorEpoch: epoch, outcome: { kind: 'success', metrics: { score: 1, netReturnPercent: 1, maxDrawdownPercent: -1, winRatePercent: 50, totalTrades: 2, profitFactor: null, sharpeRatio: null } } });
  }
}
const session = async (id: string) => (await pool.query('SELECT * FROM search_sessions WHERE id = $1', [id])).rows[0];

it('publishes the input, then admits one round in generator order', async () => {
  const s = await leased('loading'); const { c, publishChanged } = coordinator();
  expect(await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe('continue');
  await c.drainInputLoads();
  expect((await pool.query('SELECT input_state, warmup_count FROM search_snapshots WHERE id = $1', [s.snapshotId])).rows[0]).toEqual({ input_state: 'ready', warmup_count: '20' });
  publishChanged.mockClear();
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 25));
  expect(publishChanged).toHaveBeenCalledTimes(1);
});
it('fails the session when the candles do not load', async () => {
  const s = await leased('loading'); const { c } = coordinator(vi.fn(() => Promise.reject(new Error('provider down'))));
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch }); await c.drainInputLoads();
  expect(await session(s.sessionId)).toMatchObject({ status: 'failed', failure_code: 'INPUT_LOAD_FAILED' });
});
it('keeps the rejected candidate and opens the next round after all 25 apply', async () => {
  const s = await leased(); const { c } = coordinator();
  await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await complete(s.sessionId, s.epoch, 1); await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect((await session(s.sessionId)).emitted_count).toBe('25');
  await complete(s.sessionId, s.epoch, 24); await c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 50));
});
it('continues after a takeover with the same order', async () => {
  const s = await leased(); await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  await complete(s.sessionId, s.epoch, 25);
  await pool.query("UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1", [s.sessionId]);
  const lease = await repository().acquireLease({ sessionId: s.sessionId, coordinatorId: 'c2' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch });
  expect(await identities(s.sessionId)).toEqual(await expected(s.sessionId, 50));
});
it('pauses a drained pausing session', async () => {
  const s = await leased();
  await pool.query("UPDATE search_sessions SET status = 'pausing' WHERE id = $1", [s.sessionId]);
  expect(await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe('ended');
  expect((await session(s.sessionId)).status).toBe('paused');
});
it('completes at the time limit before it admits a candidate', async () => {
  const s = await leased('ready', { candidates: null, timeMinutes: 1, stagnantRounds: null });
  await pool.query("UPDATE search_sessions SET active_since = statement_timestamp() - interval '61 seconds' WHERE id = $1", [s.sessionId]);
  expect(await coordinator().c.step({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toBe('ended');
  expect(await session(s.sessionId)).toMatchObject({ status: 'completed', stop_reasons_json: ['time'], emitted_count: '0' });
});
```

- [x] **Step 2: Run the test and make sure that it fails**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/search-session-coordinator.test.ts`.
Expected: FAIL on the missing module.

- [x] **Step 3: Implement the coordinator step**

Use the `Rules`.

- [x] **Step 4: Run the checks**

Run the Step 2 command. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the two files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only the new exports that Task 28 imports. Record each one.
Run `graphify update .`. Expected: exit code 0.

- [x] **Step 5: Display that the test can fail**

Mutate one item at a time. Run the test, record the failure, then restore. Mutations: (1) drop the rejected candidate instead of keeping it. (2) discard `view.emitted` candidates instead of `view.emitted - 1` before the replay check. (3) skip `settleSession` when the input is `ready`. Run the test after the last restore. Expected: exit code 0.

- [x] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-25-session-coordinator.md`.
