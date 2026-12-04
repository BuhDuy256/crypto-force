# Task 20: Worker Ledger Repository

Read this file to add the worker Search ledger transactions and the terminal SQL function.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `plan/phase-5-wave-2-design.md` (the headings `Wave 2 decisions`, `Terminal function`, `Worker repository interface`, and `Worker test fixtures`)
- `docs/architecture/21-database.md` (the heading `Các đơn vị ghi nguyên tử`)
- `apps/api/src/database/schema/search.ts`, `apps/api/src/database/schema/search-coordination.ts`
- `packages/engine/src/search/lifecycle-rules.ts`, `apps/worker/src/search/candle-snapshot-codec.ts`
- `docs/conventions/testware.md`, `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/drizzle/0007_search_finish_session.sql` and the files that drizzle-kit adds in `apps/api/drizzle/meta/`
- Create: `packages/engine/src/search/candidate-labels.ts`. Change: `packages/engine/src/index.ts` (export `searchCandidateName`)
- Create: `apps/worker/src/repositories/worker-search.repository.ts`, `apps/worker/test/support/search-database.ts`
- Test: `apps/worker/test/search/worker-search-repository.test.ts`, `packages/engine/test/search-candidate-labels.test.ts`

**Interfaces:**

- Uses: `collectStopReasons`, `decideAdmission`, `applyAcceptance`, `decideDrain`, `decideCandidateRetry`, `searchActiveMs`, `SearchLoopState`, `SearchLoopTransition` from `@crypto-force/engine`. `EncodedCandleSnapshot` from the codec.
- Produces: `searchCandidateName` and the module `worker-search.repository.ts` with the exact interface in `plan/phase-5-wave-2-design.md` (the heading `Worker repository interface`).

**Rules:**

- Write `search_finish_session` with the rule in `plan/phase-5-wave-2-design.md` (the heading `Terminal function`).
- Each method is one transaction with the Wave 2 lock order. A `coordinator_epoch` that differs from the input gives `fenced`.
- `acquireLease`: `ended` for a terminal or `paused` session. `held` when `lease_until` is in the future. Else add 1 to `coordinator_epoch`, set `coordinator_id` and `lease_until = statement_timestamp() + interval '30 seconds'`. `renewLease` extends the same lease only for the same ID and epoch.
- `admitCandidate`: a sequence at or below `emitted_count` compares `identity` with the stored row: equal gives `replayed`, different calls `search_finish_session(..., 'failed', '[]', 'REPLAY_MISMATCH')` and gives `mismatch`. A sequence above `emitted_count + 1` throws `Error('Search admission sequence gap.')`. A snapshot that is not `ready` gives `input_not_ready`. Else call `decideAdmission`. On admit, insert the candidate (`identity_digest` = SHA-256 hex of `identity`, `name_snapshot` = `searchCandidateName`, `state` `pending`, `current_attempt_no` 1, `budget_reserved` true), attempt 1 (`pending`, current epoch, new `attempt_token`), and dispatch `evaluate:<candidateId>:1`. Write the new counters and add 1 to `event_revision`.
- `startAttempt`: only a `pending` attempt of the current epoch and a `running` or `pausing` session. Set `running`, `started_at`, `deadline_at = started_at + 600000 ms`. Set session `activity` to NULL when it is `waiting_for_capacity` or `recovering`, with `event_revision + 1`.
- `recordCompletion`: a `completed` attempt gives `duplicate`. Else the attempt must be `running`, the candidate `pending`, and both epochs equal to the input, or the result is `fenced`. Success with finite metrics: attempt `completed`, `outcome` `success`, `metrics_json`. candidate `completed`. A metric that is not finite gives a final failure `INVALID_METRICS`. Transient failure with a retry from `decideCandidateRetry`: `outcome` `transient_failure`, `retry_kind` `candidate`, `retry_at` = now + delay. the candidate stays `pending`. Other failures: `outcome` `final_failure`, failure fields on attempt and candidate, candidate `completed`.
- `applyAcceptedPrefix`: loop while candidate `accepted_sequence + 1` is `completed`. Call `applyAcceptance`. Copy metrics or failure to the candidate, set `accepted_success` or `accepted_failure`, `accepted_attempt_no`, `accepted_at`, `budget_reserved` false. After an accepted success set `infra_retry_count` to 0. Add 1 to `event_revision` once when one or more rows applied. `completed` transition: `search_finish_session(..., 'completed', <reasons>, NULL)`. `failed` transition: `search_finish_session(..., 'failed', '[]', 'CANDIDATE_FAILURE_STREAK')`.
- `settleSession`: stop reasons first (`completed`). Then for `pausing`, `decideDrain` with `unfinished` = candidates in `pending, completed`. `paused`: set `paused_at`, `paused_expires_at = paused_at + 604800000 ms`, close the active segment, `activity`, `lease_until`, `coordinator_id` to NULL, add 1 to both revisions.
- `publishInput`: only a `loading` snapshot. Insert the chunks, set the candle fields, `ready_at`, session `activity` NULL, `event_revision + 1`.

**STOP when:** drizzle-kit changes an existing migration.

**Forbidden:** Write a terminal status outside `search_finish_session`.

- [ ] **Step 1: Write the failing tests**

Run `pnpm --filter @crypto-force/api exec drizzle-kit generate --custom --name search_finish_session` and write the function in the new SQL file. Write `search-database.ts` with the contract of `Worker test fixtures`. Write one label test for each line: RSI `14, 30, 70` gives `RSI 14 30/70`. MA `ema, 5, 15, crossover` gives `MA EMA 5/15 crossover`. Bollinger `20, 2, reversion` gives `Bollinger 20 x2 reversion`. S/R `50, 0.5, breakout` gives `S/R 50 0.5% breakout`. A weighted composite of that RSI and MA gives `Weighted vote: RSI 14 30/70 + MA EMA 5/15 crossover` (`Majority vote: ` for majority). `macd` throws. Create the repository test with a Testware header and this code:

```ts
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkerSearchRepository, type WorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { encodeCandleSnapshot } from '../../src/search/candle-snapshot-codec';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';

let pool: pg.Pool;
let repo: WorkerSearchRepository;
beforeAll(async () => { pool = await createSearchTestDatabase(); repo = createWorkerSearchRepository(pool); }, 60_000);
afterAll(async () => { await pool.end(); });
const rsi = (period: number) => ({ kind: 'rsi' as const, period, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null });
const ok = (score: number) => ({ kind: 'success' as const, metrics: { score, netReturnPercent: 1, maxDrawdownPercent: -2, winRatePercent: 50, totalTrades: 3, profitFactor: null, sharpeRatio: null } });
const bad = { kind: 'failure' as const, failure: 'deterministic' as const, code: 'ENGINE_ERROR', message: 'The engine failed.' };
type Stop = { candidates: number | null; timeMinutes: number | null; stagnantRounds: number | null };
async function leased(stopConditions: Stop = { candidates: 100, timeMinutes: null, stagnantRounds: null }, inputState: 'ready' | 'loading' = 'ready') {
  const fixture = await insertSearchSession(pool, { stopConditions, inputState });
  const lease = await repo.acquireLease({ sessionId: fixture.sessionId, coordinatorId: 'c1' });
  if (lease.kind !== 'acquired') throw new Error(lease.kind);
  return { ...fixture, epoch: lease.coordinatorEpoch };
}
async function admit(s: { sessionId: string; epoch: bigint }, sequence: number) {
  const result = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: s.epoch, candidate: { sequence, identity: `id-${sequence}`, definition: rsi(sequence + 1) } });
  if (result.kind !== 'admitted') throw new Error(result.kind);
  await repo.startAttempt({ attemptToken: result.attemptToken, coordinatorEpoch: s.epoch });
  return result.attemptToken;
}
const row = async (id: string) => (await pool.query('SELECT * FROM search_sessions WHERE id = $1', [id])).rows[0];
const count = async (sql: string, id: string) => (await pool.query(sql, [id])).rowCount;

it('admits candidates in sequence and rejects an admission over the candidate budget', async () => {
  const s = await leased({ candidates: 2, timeMinutes: null, stagnantRounds: null });
  await admit(s, 1); await admit(s, 2);
  expect(await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: s.epoch, candidate: { sequence: 3, identity: 'id-3', definition: rsi(4) } })).toEqual({ kind: 'rejected', reason: 'budget' });
  expect(await row(s.sessionId)).toMatchObject({ emitted_count: '2', reserved_count: '2' });
  expect(await count("SELECT 1 FROM search_dispatch WHERE session_id = $1 AND kind = 'evaluate'", s.sessionId)).toBe(2);
});
it('accepts completions only in sequence order and ignores a duplicate', async () => {
  const s = await leased();
  const first = await admit(s, 1); const second = await admit(s, 2);
  expect(await repo.recordCompletion({ attemptToken: second, coordinatorEpoch: s.epoch, outcome: ok(2) })).toBe('recorded');
  expect((await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).applied).toBe(0);
  await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: ok(1) });
  expect(await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: ok(9) })).toBe('duplicate');
  expect(await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).toEqual({ applied: 2, transition: { kind: 'continue' } });
  expect(await row(s.sessionId)).toMatchObject({ accepted_sequence: '2', evaluated_count: '2', reserved_count: '0' });
});
it('fences a completion of an older coordinator epoch', async () => {
  const s = await leased(); const token = await admit(s, 1);
  await pool.query("UPDATE search_sessions SET lease_until = statement_timestamp() - interval '1 second' WHERE id = $1", [s.sessionId]);
  expect(await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'c2' })).toEqual({ kind: 'acquired', coordinatorEpoch: s.epoch + 1n });
  expect(await repo.recordCompletion({ attemptToken: token, coordinatorEpoch: s.epoch, outcome: ok(1) })).toBe('fenced');
});
it('completes at the candidate limit with a 30-day retention', async () => {
  const s = await leased({ candidates: 1, timeMinutes: null, stagnantRounds: null });
  await repo.recordCompletion({ attemptToken: await admit(s, 1), coordinatorEpoch: s.epoch, outcome: ok(1) });
  expect((await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).transition).toEqual({ kind: 'completed', reasons: ['candidates'] });
  const ended = await row(s.sessionId);
  expect(ended).toMatchObject({ status: 'completed', stop_reasons_json: ['candidates'] });
  expect(ended.expires_at.getTime() - ended.ended_at.getTime()).toBe(2_592_000_000);
});
it('fails on the failure streak and discards and fences the unapplied candidate', async () => {
  const s = await leased();
  await pool.query('UPDATE search_sessions SET failure_streak = 9 WHERE id = $1', [s.sessionId]);
  const first = await admit(s, 1); const second = await admit(s, 2);
  await repo.recordCompletion({ attemptToken: first, coordinatorEpoch: s.epoch, outcome: bad });
  expect((await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch })).transition).toEqual({ kind: 'failed', code: 'CANDIDATE_FAILURE_STREAK' });
  expect(await repo.recordCompletion({ attemptToken: second, coordinatorEpoch: s.epoch, outcome: ok(5) })).toBe('fenced');
  expect(await row(s.sessionId)).toMatchObject({ status: 'failed', failure_code: 'CANDIDATE_FAILURE_STREAK', evaluated_count: '0', failed_count: '1' });
  expect(await count("SELECT 1 FROM search_candidates WHERE session_id = $1 AND state = 'discarded'", s.sessionId)).toBe(1);
  expect(await count('SELECT 1 FROM search_notifications WHERE session_id = $1', s.sessionId)).toBe(1);
  expect(await count("SELECT 1 FROM search_dispatch WHERE session_id = $1 AND kind = 'notify'", s.sessionId)).toBe(1);
});
it('resets the infrastructure retry count after an accepted success', async () => {
  const s = await leased();
  await pool.query('UPDATE search_sessions SET infra_retry_count = 2 WHERE id = $1', [s.sessionId]);
  await repo.recordCompletion({ attemptToken: await admit(s, 1), coordinatorEpoch: s.epoch, outcome: ok(1) });
  await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: s.epoch });
  expect((await row(s.sessionId)).infra_retry_count).toBe('0');
});
it('publishes the input one time with the current epoch', async () => {
  const s = await leased(undefined, 'loading');
  const snapshot = encodeCandleSnapshot([0, 1, 2].map((i) => ({ openTime: 1767225600000 + i * 3_600_000, open: 100, high: 101, low: 99, close: 100, volume: 1, isClosed: true })));
  expect(await repo.publishInput({ sessionId: s.sessionId, coordinatorEpoch: s.epoch + 5n, snapshot, warmupCount: 1 })).toBe('fenced');
  expect(await repo.publishInput({ sessionId: s.sessionId, coordinatorEpoch: s.epoch, snapshot, warmupCount: 1 })).toBe('published');
  expect(await repo.publishInput({ sessionId: s.sessionId, coordinatorEpoch: s.epoch, snapshot, warmupCount: 1 })).toBe('fenced');
  expect(await count('SELECT 1 FROM search_candle_chunks WHERE snapshot_id = $1', s.snapshotId)).toBe(1);
  expect((await row(s.sessionId)).activity).toBeNull();
});
```

- [ ] **Step 2: Run the tests and make sure that they fail**

Run `pnpm db:up`, then `pnpm --filter @crypto-force/worker exec vitest run test/search/worker-search-repository.test.ts` and `pnpm --filter @crypto-force/engine test -- test/search-candidate-labels.test.ts`.
Expected: FAIL on the missing modules.

- [ ] **Step 3: Implement the label function and the repository**

Map SQL counters to `number` for `SearchLoopState`. Write numeric metrics with `String(value)`.

- [ ] **Step 4: Run the checks**

Run the two Step 2 commands. Expected: exit code 0.
Run `pnpm --filter @crypto-force/worker typecheck`, then the same for `engine`. Expected: exit code 0.
Run `pnpm exec eslint` and `pnpm exec prettier --check` on the changed TypeScript files. Expected: exit code 0.
Run `pnpm check:exports`. Expected: the accepted baseline, plus only new repository exports that Tasks 24 to 28 import. Record each one. The Task 19 exception closes.
Run `graphify update .`. Expected: exit 0.

- [ ] **Step 5: Display that the tests can fail**

Mutate one item at a time. Run the repository test, record the failure, then restore. Mutations: (1) delete the `accepted_sequence + 1` filter. (2) delete the epoch check in `recordCompletion`. (3) delete the `UPDATE search_candidates` statement from the SQL function. Run the test after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-20-worker-ledger-repository.md`.
