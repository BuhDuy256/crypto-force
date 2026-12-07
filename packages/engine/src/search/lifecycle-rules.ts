import type { SearchConfiguration } from '@crypto-force/shared';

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
): SearchStopReason[] {
  const reasons: SearchStopReason[] = [];
  const limits = context.stopConditions;

  if (limits.candidates !== null && state.evaluated >= limits.candidates)
    reasons.push('candidates');

  if (limits.timeMinutes !== null && state.activeMsAtNow >= limits.timeMinutes * 60_000)
    reasons.push('time');

  if (limits.stagnantRounds !== null && state.stagnantRounds >= limits.stagnantRounds)
    reasons.push('stagnant_rounds');

  if (BigInt(state.emitted) >= context.domainSize && state.acceptedSequence === state.emitted)
    reasons.push('domain_exhausted');

  if (state.evaluated + state.failed >= SEARCH_SAFETY_CAP) reasons.push('safety_cap');

  return reasons;
}

export function decideAdmission(
  state: SearchLoopState,
  context: SearchLoopContext,
): SearchAdmissionDecision {
  if (collectStopReasons(state, context).length > 0) return { admit: false, reason: 'stopped' };

  if (BigInt(state.emitted) >= context.domainSize)
    return { admit: false, reason: 'domain_exhausted' };

  if (
    context.stopConditions.candidates !== null &&
    state.evaluated + state.reserved >= context.stopConditions.candidates
  )
    return { admit: false, reason: 'budget' };

  if (state.evaluated + state.failed + state.reserved >= SEARCH_SAFETY_CAP)
    return { admit: false, reason: 'safety_cap' };

  if (state.roundAdmitted >= SEARCH_ROUND_SIZE) return { admit: false, reason: 'round_full' };

  return {
    admit: true,
    sequence: state.emitted + 1,
    roundNumber: state.roundNumber + 1,
    state: {
      ...state,
      emitted: state.emitted + 1,
      reserved: state.reserved + 1,
      roundAdmitted: state.roundAdmitted + 1,
    },
  };
}

export function applyAcceptance(
  state: SearchLoopState,
  outcome: SearchAcceptanceOutcome,
  context: SearchLoopContext,
): {
  applied: boolean;
  state: SearchLoopState;
  roundClosed: boolean;
  transition: SearchLoopTransition;
} {
  const before = collectStopReasons(state, context);

  if (before.length > 0)
    return {
      applied: false,
      state,
      roundClosed: false,
      transition: { kind: 'completed', reasons: before },
    };
  let next: SearchLoopState = {
    ...state,
    acceptedSequence: state.acceptedSequence + 1,
    roundApplied: state.roundApplied + 1,
    reserved: state.reserved - 1,
    ...(outcome.kind === 'success'
      ? {
          evaluated: state.evaluated + 1,
          failureStreak: 0,
          roundBestScore:
            outcome.totalTrades > 0 &&
            (state.roundBestScore === null || outcome.score > state.roundBestScore)
              ? outcome.score
              : state.roundBestScore,
        }
      : { failed: state.failed + 1, failureStreak: state.failureStreak + 1 }),
  };
  const roundClosed =
    next.roundApplied === next.roundAdmitted &&
    (next.roundAdmitted === SEARCH_ROUND_SIZE ||
      BigInt(next.emitted) >= context.domainSize ||
      (context.stopConditions.candidates !== null &&
        next.evaluated + next.reserved >= context.stopConditions.candidates) ||
      next.evaluated + next.failed + next.reserved >= SEARCH_SAFETY_CAP);

  if (roundClosed) {
    const improved =
      next.roundBestScore !== null &&
      (next.bestScore === null || next.roundBestScore > next.bestScore);

    next = {
      ...next,
      bestScore: improved ? next.roundBestScore : next.bestScore,
      stagnantRounds: improved ? 0 : next.stagnantRounds + 1,
      roundNumber: next.roundNumber + 1,
      roundAdmitted: 0,
      roundApplied: 0,
      roundBestScore: null,
    };
  }
  const reasons = collectStopReasons(next, context);
  const transition: SearchLoopTransition =
    reasons.length > 0
      ? { kind: 'completed', reasons }
      : next.failureStreak >= SEARCH_FAILURE_STREAK_LIMIT
        ? { kind: 'failed', code: 'CANDIDATE_FAILURE_STREAK' }
        : { kind: 'continue' };

  return { applied: true, state: next, roundClosed, transition };
}

export function decideDrain(
  state: SearchLoopState,
  context: SearchLoopContext,
  work: { inputLoading: boolean; unfinished: number },
): { kind: 'wait' } | { kind: 'paused' } | { kind: 'completed'; reasons: SearchStopReason[] } {
  const reasons = collectStopReasons(state, context);

  if (reasons.length > 0) return { kind: 'completed', reasons };

  if (work.inputLoading || work.unfinished > 0) return { kind: 'wait' };

  return { kind: 'paused' };
}

export function decideCandidateRetry(
  attemptNo: number,
  failure: 'transient' | 'deterministic' | 'timeout' | 'permission',
): { retry: true; delayMs: number } | { retry: false } {
  if (failure !== 'transient') return { retry: false };

  if (attemptNo === 1) return { retry: true, delayMs: 1000 };

  if (attemptNo === 2) return { retry: true, delayMs: 4000 };

  return { retry: false };
}

export function decideInfrastructureRetry(
  previousRecoveries: number,
): { retry: true; delayMs: number } | { retry: false } {
  if (previousRecoveries === 0) return { retry: true, delayMs: 5000 };

  if (previousRecoveries === 1) return { retry: true, delayMs: 15000 };

  if (previousRecoveries === 2) return { retry: true, delayMs: 30000 };

  return { retry: false };
}

export function searchActiveMs(input: {
  activeMs: number;
  activeSince: Date | null;
  now: Date;
}): number {
  return (
    input.activeMs +
    (input.activeSince === null
      ? 0
      : Math.max(0, input.now.getTime() - input.activeSince.getTime()))
  );
}
