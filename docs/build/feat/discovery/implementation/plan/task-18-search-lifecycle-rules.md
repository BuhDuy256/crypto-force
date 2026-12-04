# Task 18: Search Lifecycle Rules

Read this file to learn the steps of Task 18. The task implements the pure stop, admission, round, drain, retry, and clock rules of a Search session.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/architecture/20-state-machine.md` (the headings `Admission, vòng logic và chấp nhận kết quả` and `Đồng hồ, retry và phân phối tài nguyên`)
- `docs/UCs/discovery.md` (the rules DI-63, DI-70, DI-71, DI-73, DI-77, DI-78, DI-83, DI-89, DI-95, DI-100, DI-111, DI-112, DI-113)
- `packages/engine/src/index.ts`, `packages/shared/src/schemas/search.schema.ts` (the type `SearchConfiguration`)
- `docs/conventions/code.md`, `docs/conventions/testware.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `packages/engine/src/search/lifecycle-rules.ts`
- Change: `packages/engine/src/index.ts` (export every value and type below)
- Test: `packages/engine/test/search-lifecycle-rules.test.ts`

**Interfaces:**

```ts
export const SEARCH_ROUND_SIZE = 25;
export const SEARCH_SAFETY_CAP = 100_000;
export const SEARCH_FAILURE_STREAK_LIMIT = 10;
export const SEARCH_CANDIDATE_TIMEOUT_MS = 600_000;
export const SEARCH_PAUSED_TTL_MS = 604_800_000;
export const SEARCH_RETENTION_MS = 2_592_000_000;
export type SearchStopReason =
  'candidates' | 'time' | 'stagnant_rounds' | 'domain_exhausted' | 'safety_cap';
export interface SearchLoopState {
  readonly emitted: number;
  readonly acceptedSequence: number;
  readonly evaluated: number;
  readonly failed: number;
  readonly reserved: number;
  readonly roundNumber: number;
  readonly roundAdmitted: number;
  readonly roundApplied: number;
  readonly roundBestScore: number | null;
  readonly bestScore: number | null;
  readonly stagnantRounds: number;
  readonly failureStreak: number;
  readonly activeMsAtNow: number;
}
export interface SearchLoopContext {
  readonly stopConditions: SearchConfiguration['stopConditions'];
  readonly domainSize: bigint;
}
export type SearchAdmissionDecision =
  | {
      readonly admit: true;
      readonly sequence: number;
      readonly roundNumber: number;
      readonly state: SearchLoopState;
    }
  | {
      readonly admit: false;
      readonly reason: 'stopped' | 'domain_exhausted' | 'budget' | 'safety_cap' | 'round_full';
    };
export type SearchAcceptanceOutcome =
  | { readonly kind: 'success'; readonly score: number; readonly totalTrades: number }
  | { readonly kind: 'failure' };
export type SearchLoopTransition =
  | { readonly kind: 'continue' }
  | { readonly kind: 'completed'; readonly reasons: readonly SearchStopReason[] }
  | { readonly kind: 'failed'; readonly code: 'CANDIDATE_FAILURE_STREAK' };
export function collectStopReasons(
  state: SearchLoopState,
  context: SearchLoopContext,
): SearchStopReason[];
export function decideAdmission(
  state: SearchLoopState,
  context: SearchLoopContext,
): SearchAdmissionDecision;
export function applyAcceptance(
  state: SearchLoopState,
  outcome: SearchAcceptanceOutcome,
  context: SearchLoopContext,
): {
  applied: boolean;
  state: SearchLoopState;
  roundClosed: boolean;
  transition: SearchLoopTransition;
};
export function decideDrain(
  state: SearchLoopState,
  context: SearchLoopContext,
  work: { inputLoading: boolean; unfinished: number },
): { kind: 'wait' } | { kind: 'paused' } | { kind: 'completed'; reasons: SearchStopReason[] };
export function decideCandidateRetry(
  attemptNo: number,
  failure: 'transient' | 'deterministic' | 'timeout' | 'permission',
): { retry: true; delayMs: number } | { retry: false };
export function decideInfrastructureRetry(
  previousRecoveries: number,
): { retry: true; delayMs: number } | { retry: false };
export function searchActiveMs(input: {
  activeMs: number;
  activeSince: Date | null;
  now: Date;
}): number;
```

**Rules:**

| Function | Rule |
| --- | --- |
| `collectStopReasons` | Add each reason in this order when it holds: `candidates` (limit not null and `evaluated >= limit`), `time` (limit not null and `activeMsAtNow >= timeMinutes * 60_000`), `stagnant_rounds` (limit not null and `stagnantRounds >= limit`), `domain_exhausted` (`BigInt(emitted) >= domainSize` and `acceptedSequence === emitted`), `safety_cap` (`evaluated + failed >= SEARCH_SAFETY_CAP`) |
| `decideAdmission` | Check in this order: any stop reason gives `stopped`. `BigInt(emitted) >= domainSize` gives `domain_exhausted`. Candidates limit not null and `evaluated + reserved >= limit` gives `budget`. `evaluated + failed + reserved >= SEARCH_SAFETY_CAP` gives `safety_cap`. `roundAdmitted >= SEARCH_ROUND_SIZE` gives `round_full`. Else admit `sequence = emitted + 1` in round `roundNumber + 1`, with `emitted`, `reserved`, and `roundAdmitted` each plus one |
| `applyAcceptance` | (1) When `collectStopReasons` of the input state is not empty, return `applied: false`, the same state, and `completed`. (2) Add one to `acceptedSequence` and `roundApplied`, subtract one from `reserved`. Success adds one to `evaluated`, sets `failureStreak` to 0, and sets `roundBestScore` when `totalTrades > 0` and the score is higher. Failure adds one to `failed` and `failureStreak`. (3) Close the round when `roundApplied === roundAdmitted` and one of these holds for the new state: `roundAdmitted === SEARCH_ROUND_SIZE`, `BigInt(emitted) >= domainSize`, candidates limit not null and `evaluated + reserved >= limit`, or `evaluated + failed + reserved >= SEARCH_SAFETY_CAP`. Closure: when `roundBestScore` is higher than `bestScore` (or `bestScore` is null and `roundBestScore` is not), set `bestScore` and `stagnantRounds = 0`, else add one to `stagnantRounds`. Add one to `roundNumber`. Reset `roundAdmitted`, `roundApplied`, and `roundBestScore`. (4) Stop reasons of the new state give `completed`. Else `failureStreak >= SEARCH_FAILURE_STREAK_LIMIT` gives `failed`. Else `continue` |
| `decideDrain` | Stop reasons give `completed`. Else `inputLoading` or `unfinished > 0` gives `wait`. Else `paused`. The function does not close a partial round |
| `decideCandidateRetry` | Only `transient` retries: attempt 1 waits 1,000 ms, attempt 2 waits 4,000 ms. Other cases do not retry |
| `decideInfrastructureRetry` | 0 waits 5,000 ms, 1 waits 15,000 ms, 2 waits 30,000 ms. 3 or more does not retry |
| `activeMsAtNow` | The caller sets it to the `searchActiveMs` result at the decision time. The stored `active_ms` column alone misses the open active period |
| `searchActiveMs` | `activeMs + max(0, now - activeSince)`. A null `activeSince` returns `activeMs` |

**STOP when:** Task protocol only.

**Forbidden:** I/O, `Date.now()`, or `Math.random()` in `lifecycle-rules.ts`. Change the generator modules.

- [ ] **Step 1: Write the failing test**

Create `packages/engine/test/search-lifecycle-rules.test.ts`. Add a Testware header with the behavior, the run command of Step 2, and the sources `20-state-machine.md` and the DI rules above. Then add this code:

```ts
import { describe, expect, it } from 'vitest';
import {
  applyAcceptance,
  collectStopReasons,
  decideAdmission,
  decideCandidateRetry,
  decideDrain,
  decideInfrastructureRetry,
  searchActiveMs,
  SEARCH_ROUND_SIZE,
  SEARCH_SAFETY_CAP,
  type SearchLoopState,
} from '../src/index';

const base: SearchLoopState = {
  emitted: 0,
  acceptedSequence: 0,
  evaluated: 0,
  failed: 0,
  reserved: 0,
  roundNumber: 0,
  roundAdmitted: 0,
  roundApplied: 0,
  roundBestScore: null,
  bestScore: null,
  stagnantRounds: 0,
  failureStreak: 0,
  activeMsAtNow: 0,
};
const state = (overrides: Partial<SearchLoopState>): SearchLoopState => ({ ...base, ...overrides });
const context = {
  stopConditions: { candidates: 100, timeMinutes: 60, stagnantRounds: 3 },
  domainSize: 1000n,
};
const unlimited = {
  stopConditions: { candidates: null, timeMinutes: null, stagnantRounds: null },
  domainSize: 1_000_000n,
};
const closingRound = {
  emitted: 25,
  acceptedSequence: 24,
  evaluated: 24,
  reserved: 1,
  roundAdmitted: 25,
  roundApplied: 24,
};

describe('Search lifecycle rules', () => {
  it('lists every reached stop condition in banner order', () => {
    expect(
      collectStopReasons(
        state({
          emitted: 1000,
          acceptedSequence: 1000,
          evaluated: 100,
          failed: 900,
          activeMsAtNow: 3_600_000,
          stagnantRounds: 3,
        }),
        context,
      ),
    ).toEqual(['candidates', 'time', 'stagnant_rounds', 'domain_exhausted']);
    expect(
      collectStopReasons(
        state({ emitted: 100_000, acceptedSequence: 100_000, evaluated: 60_000, failed: 40_000 }),
        unlimited,
      ),
    ).toEqual(['safety_cap']);
    expect(
      collectStopReasons(
        state({ emitted: 1000, acceptedSequence: 999, evaluated: 99, failed: 900, reserved: 1 }),
        context,
      ),
    ).toEqual([]);
  });
  it('admits the next sequence of the open round and holds a budget place', () => {
    expect(decideAdmission(base, context)).toEqual({
      admit: true,
      sequence: 1,
      roundNumber: 1,
      state: state({ emitted: 1, reserved: 1, roundAdmitted: 1 }),
    });
    expect(
      decideAdmission(
        state({ emitted: 120, acceptedSequence: 118, evaluated: 98, failed: 20, reserved: 2 }),
        context,
      ),
    ).toEqual({ admit: false, reason: 'budget' });
    expect(
      decideAdmission(
        state({
          emitted: 149,
          acceptedSequence: 148,
          evaluated: 98,
          failed: 50,
          reserved: 1,
          roundAdmitted: 24,
        }),
        context,
      ).admit,
    ).toBe(true);
    expect(
      decideAdmission(
        state({ emitted: 25, reserved: 25, roundAdmitted: SEARCH_ROUND_SIZE }),
        context,
      ),
    ).toEqual({ admit: false, reason: 'round_full' });
    expect(
      decideAdmission(
        state({ emitted: 1000, acceptedSequence: 990, evaluated: 90, failed: 900, reserved: 10 }),
        context,
      ),
    ).toEqual({ admit: false, reason: 'domain_exhausted' });
    expect(
      decideAdmission(
        state({
          emitted: SEARCH_SAFETY_CAP,
          acceptedSequence: 99_999,
          evaluated: 50_000,
          failed: 49_999,
          reserved: 1,
        }),
        unlimited,
      ),
    ).toEqual({ admit: false, reason: 'safety_cap' });
  });
  it('closes a full round and counts a higher Score as an improvement', () => {
    const result = applyAcceptance(
      state({ ...closingRound, roundBestScore: 40, bestScore: 50, stagnantRounds: 2 }),
      { kind: 'success', score: 60, totalTrades: 5 },
      context,
    );
    expect(result).toEqual({
      applied: true,
      roundClosed: true,
      transition: { kind: 'continue' },
      state: state({
        emitted: 25,
        acceptedSequence: 25,
        evaluated: 25,
        roundNumber: 1,
        bestScore: 60,
      }),
    });
  });
  it('treats an equal Score as no improvement and completes at the stagnant limit', () => {
    const result = applyAcceptance(
      state({ ...closingRound, bestScore: 60, stagnantRounds: 2 }),
      { kind: 'success', score: 60, totalTrades: 5 },
      context,
    );
    expect(result.state.stagnantRounds).toBe(3);
    expect(result.transition).toEqual({ kind: 'completed', reasons: ['stagnant_rounds'] });
  });
  it('counts a zero-trade success as evaluated without a ranking Score', () => {
    const result = applyAcceptance(
      state(closingRound),
      { kind: 'success', score: 99, totalTrades: 0 },
      context,
    );
    expect(result.state).toMatchObject({
      evaluated: 25,
      bestScore: null,
      stagnantRounds: 1,
      failureStreak: 0,
    });
  });
  it('fails the session at ten consecutive final failures and resets the streak on success', () => {
    const streak = state({
      emitted: 12,
      acceptedSequence: 11,
      evaluated: 2,
      failed: 9,
      reserved: 1,
      roundAdmitted: 12,
      roundApplied: 11,
      failureStreak: 9,
    });
    expect(applyAcceptance(streak, { kind: 'failure' }, context).transition).toEqual({
      kind: 'failed',
      code: 'CANDIDATE_FAILURE_STREAK',
    });
    expect(
      applyAcceptance(streak, { kind: 'success', score: 1, totalTrades: 1 }, context).state
        .failureStreak,
    ).toBe(0);
  });
  it('completes instead of failing when a stop condition and the failure streak arrive together', () => {
    const result = applyAcceptance(
      state({
        emitted: SEARCH_SAFETY_CAP,
        acceptedSequence: 99_999,
        evaluated: 50_000,
        failed: 49_999,
        reserved: 1,
        roundAdmitted: 25,
        roundApplied: 24,
        failureStreak: 9,
      }),
      { kind: 'failure' },
      unlimited,
    );
    expect(result.roundClosed).toBe(true);
    expect(result.transition).toEqual({ kind: 'completed', reasons: ['safety_cap'] });
  });
  it('rejects an acceptance after the time limit', () => {
    const reached = state({ ...closingRound, activeMsAtNow: 3_600_000 });
    expect(
      applyAcceptance(reached, { kind: 'success', score: 70, totalTrades: 3 }, context),
    ).toEqual({
      applied: false,
      roundClosed: false,
      state: reached,
      transition: { kind: 'completed', reasons: ['time'] },
    });
  });
  it('closes a short final round when the domain ends and keeps a partial round open otherwise', () => {
    const final = applyAcceptance(
      state({
        emitted: 3,
        acceptedSequence: 2,
        evaluated: 2,
        reserved: 1,
        roundAdmitted: 3,
        roundApplied: 2,
      }),
      { kind: 'success', score: 10, totalTrades: 2 },
      { ...context, domainSize: 3n },
    );
    expect(final.roundClosed).toBe(true);
    expect(final.transition).toEqual({ kind: 'completed', reasons: ['domain_exhausted'] });
    expect(
      applyAcceptance(
        state({
          emitted: 10,
          acceptedSequence: 9,
          evaluated: 9,
          reserved: 1,
          roundAdmitted: 10,
          roundApplied: 9,
        }),
        { kind: 'failure' },
        context,
      ).roundClosed,
    ).toBe(false);
  });
  it('pauses only after the admitted work and the input load finish', () => {
    const partial = state({
      emitted: 10,
      acceptedSequence: 10,
      evaluated: 10,
      roundAdmitted: 10,
      roundApplied: 10,
    });
    expect(decideDrain(partial, context, { inputLoading: false, unfinished: 0 })).toEqual({
      kind: 'paused',
    });
    expect(decideDrain(partial, context, { inputLoading: false, unfinished: 1 })).toEqual({
      kind: 'wait',
    });
    expect(decideDrain(partial, context, { inputLoading: true, unfinished: 0 })).toEqual({
      kind: 'wait',
    });
    expect(
      decideDrain(state({ ...partial, activeMsAtNow: 3_600_000 }), context, {
        inputLoading: false,
        unfinished: 1,
      }),
    ).toEqual({ kind: 'completed', reasons: ['time'] });
  });
  it('retries only transient candidate failures, two times', () => {
    expect([1, 2, 3].map((attemptNo) => decideCandidateRetry(attemptNo, 'transient'))).toEqual([
      { retry: true, delayMs: 1000 },
      { retry: true, delayMs: 4000 },
      { retry: false },
    ]);
    expect(
      (['deterministic', 'timeout', 'permission'] as const).map((failure) =>
        decideCandidateRetry(1, failure),
      ),
    ).toEqual([{ retry: false }, { retry: false }, { retry: false }]);
  });
  it('retries infrastructure recovery three times', () => {
    expect([0, 1, 2, 3].map(decideInfrastructureRetry)).toEqual([
      { retry: true, delayMs: 5000 },
      { retry: true, delayMs: 15000 },
      { retry: true, delayMs: 30000 },
      { retry: false },
    ]);
  });
  it('adds the open active period to the closed active time', () => {
    const activeSince = new Date('2026-12-04T10:00:00.000Z');
    expect(
      searchActiveMs({ activeMs: 500, activeSince, now: new Date('2026-12-04T10:00:01.500Z') }),
    ).toBe(2000);
    expect(
      searchActiveMs({
        activeMs: 500,
        activeSince: null,
        now: new Date('2026-12-04T10:00:01.500Z'),
      }),
    ).toBe(500);
    expect(
      searchActiveMs({ activeMs: 500, activeSince, now: new Date('2026-12-04T09:59:59.000Z') }),
    ).toBe(500);
  });
});
```

- [ ] **Step 2: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/engine test -- test/search-lifecycle-rules.test.ts`
Expected: FAIL. Exit code 1. The failure names a missing export. Record the first failure line.

- [ ] **Step 3: Implement `lifecycle-rules.ts`**

Implement the `Interfaces` with the `Rules` table. Return new objects. Do not change an input state.

- [ ] **Step 4: Run the checks**

Run: `pnpm --filter @crypto-force/engine test -- test/search-lifecycle-rules.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/engine typecheck`
Expected: exit code 0.

Run: `pnpm exec eslint packages/engine/src/search/lifecycle-rules.ts packages/engine/src/index.ts packages/engine/test/search-lifecycle-rules.test.ts`
Expected: exit code 0.

Run: `pnpm exec prettier --check packages/engine/src/search/lifecycle-rules.ts packages/engine/src/index.ts packages/engine/test/search-lifecycle-rules.test.ts`
Expected: exit code 0.

Run: `pnpm check:exports`
Expected: the accepted baseline in Global Constraints. No line names a file in `packages/engine/src/`.

Run: `graphify update .`
Expected: exit code 0.

- [ ] **Step 5: Show that the test can fail**

Make three changes, one at a time. Run the Step 4 test command after each change, record the failed test name, and restore the code:

1. Use `>=` in place of `>` for the round improvement. Expected failure: `treats an equal Score as no improvement and completes at the stagnant limit`.
2. Check the failure streak before the stop reasons. Expected failure: `completes instead of failing when a stop condition and the failure streak arrive together`.
3. Count `failed` in the candidates budget. Expected failure: `admits the next sequence of the open round and holds a budget place`.

Run the Step 4 test command after the last restore. Expected: exit code 0.

- [ ] **Step 6: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol with `reports/task-18-search-lifecycle-rules.md`. State that pure rules do not prove locking, fencing, or ordered acceptance in PostgreSQL.
