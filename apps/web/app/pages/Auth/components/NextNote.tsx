import { destinationLabel, getSafeNext } from '~/utils/auth-redirect';
import { readLandingIdea } from '~/utils/landing-idea';
import { FormAlert } from './FormAlert';

/** Tells the user where they will land, when Auth was opened from a pending action. */
export function NextNote({ next }: { next: string | null }) {
  if (!next) return null;
  const safeNext = getSafeNext(next);
  const label = destinationLabel(safeNext);
  const hasLandingIdea =
    safeNext === '/strategy' &&
    typeof window !== 'undefined' &&
    readLandingIdea(window.localStorage) !== null;

  return (
    <FormAlert tone="info" role="status">
      {hasLandingIdea
        ? 'Once you’re signed in, we’ll open Strategy Engine with the idea you wrote, so you can review its rules before backtesting.'
        : `Sign in to continue to ${label}. We’ll take you back to where you were.`}
    </FormAlert>
  );
}

export function AuthHeading({ children }: { children: string }) {
  return (
    <h1
      id="auth-title"
      className="m-0 text-[clamp(26px,7vw,32px)] leading-[1.1] font-semibold tracking-[-0.03em]"
    >
      {children}
    </h1>
  );
}
