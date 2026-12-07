/**
 * Check pure Search admission, acceptance, rounds, drain, retries, and active time.
 * Run in Vitest without I/O, mocks, or real timers. Dates are explicit inputs.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-lifecycle-rules.test.ts
 * Sources: docs/architecture/20-state-machine.md, Search admission and clock sections.
 * Sources: docs/UCs/discovery.md, DI-63, DI-70, DI-71, DI-73, DI-77, DI-78,
 * DI-83, DI-89, DI-95, DI-100, DI-111, DI-112, DI-113.
 */
import { describe, expect, it } from 'vitest';
import {
  applyAcceptance,
  collectStopReasons,
  decideAdmission,
  decideCandidateRetry,
  decideDrain,
  decideInfrastructureRetry,
  searchActiveMs,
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
      decideAdmission(state({ emitted: 25, reserved: 25, roundAdmitted: 25 }), context),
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
          emitted: 100_000,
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
    expect(
      applyAcceptance(
        state({ ...closingRound, roundBestScore: 40, bestScore: 50, stagnantRounds: 2 }),
        { kind: 'success', score: 60, totalTrades: 5 },
        context,
      ),
    ).toEqual({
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
    expect(
      applyAcceptance(
        state({ ...closingRound, bestScore: 60, stagnantRounds: 2 }),
        { kind: 'success', score: 60, totalTrades: 5 },
        context,
      ).state.stagnantRounds,
    ).toBe(3);
    expect(
      applyAcceptance(
        state({ ...closingRound, bestScore: 60, stagnantRounds: 2 }),
        { kind: 'success', score: 60, totalTrades: 5 },
        context,
      ).transition,
    ).toEqual({ kind: 'completed', reasons: ['stagnant_rounds'] });
  });
  it('counts a zero-trade success as evaluated without a ranking Score', () => {
    expect(
      applyAcceptance(state(closingRound), { kind: 'success', score: 99, totalTrades: 0 }, context)
        .state,
    ).toMatchObject({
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
    expect(
      applyAcceptance(
        state({
          emitted: 100_000,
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
      ).roundClosed,
    ).toBe(true);
    expect(
      applyAcceptance(
        state({
          emitted: 100_000,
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
      ).transition,
    ).toEqual({ kind: 'completed', reasons: ['safety_cap'] });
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
    expect(
      applyAcceptance(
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
      ).roundClosed,
    ).toBe(true);
    expect(
      applyAcceptance(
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
      ).transition,
    ).toEqual({ kind: 'completed', reasons: ['domain_exhausted'] });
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
