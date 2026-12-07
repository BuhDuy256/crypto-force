# Task 37: Crash, Race, and Convergence Tests

Read this file to learn the steps of Task 37, which tests terminal fencing and measures Search recovery and visible-tab convergence.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/quality-attributes.md` (Search workload, freshness, recovery, and convergence scenarios)
- `docs/architecture/20-state-machine.md` (Search recovery and fencing)
- `docs/architecture/22-api-endpoints.md` (the heading `Freshness và hội tụ Search`)
- `docs/conventions/testware.md`, `docs/testing/test-strategy.md` (fault injection and performance evidence)
- `apps/worker/src/search/search-coordinator-manager.ts`, `apps/worker/src/search/process-liveness.ts`
- `apps/worker/src/repositories/worker-search.repository.ts`, `apps/worker/src/repositories/worker-search-recovery.repository.ts`
- `apps/worker/test/support/search-database.ts`, `apps/web/e2e/environment.ts`, `apps/web/e2e/server.ts` (process start and local candle source)
- `apps/web/app/lib/search-sync.ts` (bundle ordering)
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/test-technique-performance-workload/SKILL.md`, `.agents/skills/playwright-cli/SKILL.md`

**Files:**

- Test: `apps/worker/test/search/search-terminal-race.test.ts`
- Create: `apps/web/e2e/discovery/system-harness.ts`, `apps/web/e2e/discovery/convergence-runner.ts`, `apps/web/e2e/discovery/measurement.ts`
- Test: `apps/web/test/utils/search-measurement.test.ts`
- Change: `apps/web/e2e/server.ts` (extract reusable start and shutdown), `apps/web/e2e/environment.ts` (isolated Discovery server configuration)
- Evidence: `docs/testing/evidence/discovery/phase-5-convergence/manifest.json`, `samples.jsonl`, `summary.json`
- Change: `docs/testing/evidence/README.md` (link evidence)

**Interfaces:**

```ts
// Test-only system harness; no production endpoints or exports
export interface SearchSystemHarness {
  accounts: Array<{ userId: string; cookie: string; sessionId: string; pages: import('@playwright/test').Page[] }>;
  startWorkload(): Promise<void>;
  sampleAcceptance(count: number): Promise<Array<{ sessionId: string; eventRevision: string; upperBoundMs: number; rollback: boolean }>>;
  sampleControlRaces(count: number): Promise<Array<{ sessionId: string; eventRevision: string; upperBoundMs: number; terminalChanged: boolean }>>;
  crashAndRecover(): Promise<{ killedPid: number; replacementPid: number; recoveryMs: number; beforeAccepted: number[]; afterAccepted: number[]; duplicateCount: number; snapshotBefore: string; snapshotAfter: string }>;
  describe(): Record<string, unknown>;
  close(): Promise<void>;
}
export function createSearchSystemHarness(): Promise<SearchSystemHarness>;
```

**Workload and measurement decisions:**

- Use a separate `<POSTGRES_DB>_e2e_discovery` database, API 3012, Web 5188, local candle source 3112. Fail on occupied ports. Reuse the E2E server's migration and email-console path. Pass a complete deterministic environment. read only database connection and auth secret from `.env`. Never print secret values.
- Extract a callable `startE2eServer` from `e2e/server.ts` without changing the existing CLI behavior. It returns process handles and cleanup. The Discovery harness owns the worker handle and can kill/restart it with the same environment. `main` and `withoutGoogle` behavior remains unchanged. Do not add control routes to the API.
- Start real API, Worker, artifact, PostgreSQL, Vite, and Chromium. Disable MSW and external network. The existing local candle HTTP fixture supplies 100,000 closed candles per session, four strategy blocks, 10,000 candidate stop budget, four accounts, seed 7. Use a 1m interval and UTC range long enough for all candles plus warm-up. Set the exact dates in the manifest. Assert published candle_count is 100000. warm-up is included in that count. A count mismatch is a STOP.
- Open two visible pages per account in separate browser contexts with the same account cookies. Each page runs the real WS, REST fallback, and rate limiter. Keep one foreground Chromium window per visible page or use the existing visibility control fixture. assert `document.visibilityState === 'visible'` at each sample. Do not disable rate limits or change worker concurrency.
- Collect 100 acceptance samples across all accounts and 40 control-race samples, including both tabs for each sample. These sample counts are agent test-design decisions for repeatable p95, not product limits. Publish raw samples even on failure. Nearest-rank p95 is sorted sample at `ceil(0.95 * n) - 1`.
- In the test database only, install an AFTER UPDATE trigger on `search_sessions` that sends session ID, revisions, and `clock_timestamp()` through a diagnostic channel. Delivery occurs after commit. The trigger timestamp precedes commit, so timestamp-to-render is a conservative upper bound for commit-to-render. Do not use receipt time as the start. Retain the timestamp, receipt time, and observation time in raw samples.
- Calibrate DB-to-runner and browser-to-runner clock offsets before and after each sample batch with request/response intervals. Preserve offset bounds and uncertainty. Compute the upper bound with the most conservative endpoints. Use browser animation-frame observation of the activity region's session/revision/status and the matching Leaderboard DOM, not HTTP completion. Record the full clock method in the manifest. A negative duration or unbounded uncertainty invalidates the run.
- Watch rendered revisions from page load. Record any revision decrease for the same session. A new session ID starts a separate sequence. Replay duplicate/old WS frames through a test proxy after collecting a real frame. do not mutate database revisions to simulate a late event.
- Control races send Pause, Resume, Stop from both tabs with checked revisions while evaluations finish. Conflicts are valid responses. only successful committed transitions start a convergence sample. Each connected visible tab must display the final committed revision and status. Compare accepted ledger and counters before and after terminal plus a completion-barrier query. use no sleep as a correctness proof.
- Crash test waits for a real running attempt with a held permit, records accepted sequences and snapshot ID, then force-kills the Worker process tree. Wait for the exit event. Start a new process. use its ready event as infrastructure-ready time. Recovery includes the 30-second heartbeat proof and coordinator takeover. No SQL backdating and no forced lease expiry in the official recovery measurement.
- Require a new PID and incarnation. Keep the snapshot and each accepted sequence exactly once. Require no post-terminal result and recovery within 60,000 ms. Database outage time is excluded only when explicitly bounded in the raw record. A same-process restart is not evidence.
- Passing targets: freshness upper-bound p95 < 2,000 ms. control-convergence upper-bound p95 < 2,000 ms. zero rollbacks. zero terminal ledger changes. recovery <= 60,000 ms. zero lost or duplicate accepted results. Do not call an invalid or reduced-load run a pass. Throughput and queue comparison remain Phase 6.

**STOP when:** The host cannot sustain the specified workload or the measurement clocks cannot bound latency. Keep raw evidence and report the target as unverified or failed.

**Forbidden:** Replace real Search work with canned completions. Kill unrelated Node processes. Change product code while collecting an official measurement.

- [x] **Step 1: Write the terminal-fence test**

Use a Testware header and this code:

```ts
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createWorkerSearchRepository } from '../../src/repositories/worker-search.repository';
import { createSearchTestDatabase, insertSearchSession } from '../support/search-database';
let pool: pg.Pool;
beforeAll(async () => { pool = await createSearchTestDatabase(); }, 60000);
afterAll(async () => { await pool.end(); });
it('keeps the terminal ledger unchanged after a late completion', async () => {
  const s = await insertSearchSession(pool); const repo = createWorkerSearchRepository(pool);
  const lease = await repo.acquireLease({ sessionId: s.sessionId, coordinatorId: 'race-owner' });
  if (lease.kind !== 'acquired') throw new Error('The lease was not acquired.');
  const admitted = await repo.admitCandidate({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch, candidate: { sequence: 1, identity: 'rsi-14', definition: { kind: 'rsi', period: 14, oversold: 30, overbought: 70, allowShort: true, stopLossPercent: null, takeProfitPercent: null } } });
  if (admitted.kind !== 'admitted') throw new Error('The candidate was not admitted.');
  const read = () => pool.query('SELECT evaluated_count,failed_count,accepted_sequence,reserved_count,event_revision FROM search_sessions WHERE id=$1', [s.sessionId]);
  const client = await pool.connect(); await client.query('BEGIN');
  await client.query('SELECT id FROM search_sessions WHERE id=$1 FOR UPDATE', [s.sessionId]);
  await client.query("SELECT search_finish_session($1,'stopped','[]'::jsonb,NULL)", [s.sessionId]);
  await client.query('COMMIT'); client.release(); const terminal = (await read()).rows;
  expect(await repo.recordCompletion({ attemptToken: admitted.attemptToken, coordinatorEpoch: lease.coordinatorEpoch, outcome: { kind: 'success', metrics: { score: 1, netReturnPercent: 1, maxDrawdownPercent: -1, winRatePercent: 50, totalTrades: 60, profitFactor: 2, sharpeRatio: 1 } } })).toBe('fenced');
  await repo.applyAcceptedPrefix({ sessionId: s.sessionId, coordinatorEpoch: lease.coordinatorEpoch });
  expect((await read()).rows).toEqual(terminal);
  expect((await pool.query('SELECT state FROM search_candidates WHERE id=$1', [admitted.candidateId])).rows[0].state).toBe('discarded');
  expect((await pool.query('SELECT count(*)::int AS n FROM search_notifications WHERE session_id=$1', [s.sessionId])).rows[0].n).toBe(1);
});
```

- [x] **Step 2: Write the measurement runner**

The runner calls `createSearchSystemHarness`, `startWorkload`, `sampleAcceptance(100)`, `sampleControlRaces(40)`, and `crashAndRecover` in that order, then closes in `finally`. Write manifest and raw samples before asserting targets. Exit 1 on an invalid run or failed target. Record Node, pnpm, OS, CPU, memory, git HEAD, dirty paths, artifact digest, database version, workload, clocks, and every process PID. Do not record secrets.
Use this measurement test code. Implement the two pure functions in `e2e/discovery/measurement.ts`. Offsets map each remote clock to runner time. Upper bound = latest possible render minus earliest possible start. Reject non-finite inputs, empty samples, and negative durations.

```ts
import { expect, it } from 'vitest';
import { p95, latencyUpperBound } from '../../e2e/discovery/measurement';
it('uses nearest-rank p95', () => { expect(p95([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20])).toBe(19); });
it('keeps the conservative clock endpoints', () => { expect(latencyUpperBound({ dbStartMs: 1000, browserEndMs: 1100, dbOffset: { low: -10, high: 10 }, browserOffset: { low: -20, high: 20 } })).toBe(130); });
it('rejects invalid samples', () => { expect(() => p95([])).toThrow(); expect(() => p95([NaN])).toThrow(); expect(() => latencyUpperBound({ dbStartMs: 1200, browserEndMs: 1000, dbOffset: {low:0,high:0}, browserOffset: {low:0,high:0} })).toThrow(); });
```

The runner asserts these exact predicates after it writes raw evidence:

```ts
assert.equal(acceptance.length, 100); assert.equal(controls.length, 40);
assert.ok(p95(acceptance.map(s => s.upperBoundMs)) < 2000);
assert.ok(p95(controls.map(s => s.upperBoundMs)) < 2000);
assert.ok(acceptance.every(s => !s.rollback));
assert.ok(controls.every(s => !s.terminalChanged));
assert.notEqual(recovery.killedPid, recovery.replacementPid);
assert.ok(recovery.recoveryMs <= 60000);
assert.deepEqual(recovery.afterAccepted.filter(s => recovery.beforeAccepted.includes(s)), recovery.beforeAccepted);
assert.equal(recovery.duplicateCount, 0);
assert.equal(recovery.snapshotBefore, recovery.snapshotAfter);
```

- [x] **Step 3: Check and collect evidence**

Run `pnpm --filter @crypto-force/worker test -- test/search/search-terminal-race.test.ts`.
Run `pnpm --filter @crypto-force/web test -- test/utils/search-measurement.test.ts`.
Expected: exit code 0 after recording red evidence for absent measurement helpers.
Run Worker and Web typecheck separately. run ESLint/Prettier on changed files. Expected: exit code 0.
Stop dev servers on the named ports, build the engine, and run `pnpm --filter @crypto-force/web exec tsx e2e/discovery/convergence-runner.ts`.
Expected: exit code 0 and all stated targets pass. An exit 1 keeps Phase 5 Active.

Result: exit 1. The run collected 72 of 100 acceptance samples (p95 1,902 ms) and then the Pause drain exceeded 180 s. The host STOP applies. See [the report](../reports/task-37-crash-race-and-convergence-tests.md).

- [x] **Step 4: Prove the measurements and fences**

Inject a 2,100 ms delay before applying each bundle in a separate excluded run. assert the freshness target fails. Kill/restart only a JS coordinator object in another excluded run. assert the PID/incarnation check rejects it. Delete the completion epoch fence for the worker test. assert failure, then restore. Keep official evidence separate from all mutations. Run the restored worker test and official runner again.

Result: the worker terminal and epoch fences, p95, clock-endpoint, and finite-value mutants failed their tests and passed after restore. The 2,100 ms delay and JS coordinator runs are unverified because the host STOP blocks a full run. See [the report](../reports/task-37-crash-race-and-convergence-tests.md).

- [x] **Step 5: Write the report file and stop**

Use `reports/task-37-crash-race-and-convergence-tests.md`. Include sample counts, p95 upper bounds, clock uncertainty, recovery time, fault evidence, and scope limits. Link all raw artifacts. A smoke run cannot close the quality gate.
