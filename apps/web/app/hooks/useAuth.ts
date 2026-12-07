import type { BacktestRun, SignInInput, SignUpInput } from '@crypto-force/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import {
  getSession,
  requestPasswordReset,
  resendVerificationEmail,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
  signOut,
  signUpWithEmail,
} from '~/api/auth';
import { clearLandingIdea } from '~/utils/landing-idea';

export { AuthRequestError } from '~/api/auth';

export function useSignIn() {
  return useMutation({
    mutationFn: ({ input, callbackURL }: { input: SignInInput; callbackURL: string }) =>
      signInWithEmail(input, callbackURL),
  });
}

export function useSignUp() {
  return useMutation({
    mutationFn: ({ input, callbackURL }: { input: SignUpInput; callbackURL: string }) =>
      signUpWithEmail(input, callbackURL),
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: ({ email, callbackURL }: { email: string; callbackURL: string }) =>
      resendVerificationEmail(email, callbackURL),
  });
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: ({ email, redirectTo }: { email: string; redirectTo: string }) =>
      requestPasswordReset(email, redirectTo),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: ({ token, newPassword }: { token: string; newPassword: string }) =>
      resetPassword(token, newPassword),
  });
}

export function useGoogleSignIn() {
  return useMutation({
    mutationFn: ({
      callbackURL,
      errorCallbackURL,
    }: {
      callbackURL: string;
      errorCallbackURL: string;
    }) => signInWithGoogle(callbackURL, errorCallbackURL),
  });
}

/**
 * Signs out, drops account data cached in the browser and opens Landing (docs/UCs/authentication.md, SS-01).
 * When the request fails the session may still be valid, so the user stays where they are.
 */
export function useSignOut(ownerId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      queryClient.clear();

      try {
        await navigate('/');
      } finally {
        try {
          window.localStorage.removeItem(`cf.draftStrategy:${ownerId}`);
          window.localStorage.removeItem(`cf.draftComposite:${ownerId}`);
          window.localStorage.removeItem('cf.draftStrategy');
          clearLandingIdea(window.localStorage);
        } catch {
          toast.error('Signed out, but browser draft storage could not be cleared.');
        }
      }
    },
    onError: () => {
      toast.error('Couldn’t sign out. Check your connection and try again.');
    },
  });

  return {
    ...mutation,
    requiresConfirmation: (run: BacktestRun | null) => run?.status === 'running',
  };
}

/**
 * Whether the browser has a session, for public pages that change their calls to action.
 * Not cached across pages, so signing in or out elsewhere shows up on the next visit.
 * While loading, or when the check fails, the page renders as signed out.
 */
export function useIsSignedIn() {
  const { data } = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  return data != null;
}

/** Reads the current session on demand, e.g. after the user confirmed their email elsewhere. */
export function useSessionCheck() {
  return useMutation({ mutationFn: () => getSession() });
}
