// @vitest-environment happy-dom
// Checks successful and failed sign-out through the real auth HTTP client and hook.
// A fetch double replaces HTTP. React renders in happy-dom with a real QueryClient and router.
// An HTTP 500 fault made the successful sign-out test fail.
// Draft removal mutations made both sign-out tests fail.
// Run: pnpm --filter @crypto-force/web exec vitest run test/hooks/useAuth.signout-guards.test.tsx.
// Expected results: Task 33, authentication sign-out rules, and Strategy draft ownership rules.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { useSignOut as SignOutHook } from '~/hooks/useAuth';
let useSignOut: typeof SignOutHook;

let failing = false;
let requests = 0;

let root: Root | undefined;
let host: HTMLDivElement;
let queryClient: QueryClient;

beforeAll(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      requests += 1;
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (!url.endsWith('/api/auth/sign-out'))
        return Promise.reject(new Error('The test received an unexpected request.'));

      return Promise.resolve(
        Response.json(
          failing
            ? { code: 'INTERNAL_SERVER_ERROR', message: 'The request failed.' }
            : { success: true },
          { status: failing ? 500 : 200 },
        ),
      );
    }),
  );
  ({ useSignOut } = await import('~/hooks/useAuth'));
});
beforeEach(() => {
  failing = false;
  requests = 0;
  localStorage.clear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(async () => {
  await act(async () => {
    root?.unmount();
    await Promise.resolve();
  });
  host.remove();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function Probe() {
  const signOut = useSignOut('user-A');

  return (
    <button
      type="button"
      onClick={() => {
        signOut.mutate();
      }}
    >
      Sign out
    </button>
  );
}

async function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(['private-data'], { secret: 'user-A cache' });
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Landing page</p> },
      { path: '/workspace', element: <Probe /> },
    ],
    { initialEntries: ['/workspace'] },
  );

  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
}

function drafts() {
  localStorage.setItem('cf.draftStrategy:user-A', 'strategy-A');
  localStorage.setItem('cf.draftComposite:user-A', 'composite-A');
  localStorage.setItem('cf.draftStrategy:user-B', 'strategy-B');
  localStorage.setItem('cf.draftComposite:user-B', 'composite-B');
  localStorage.setItem('cf.landingIdea', 'MA20 crosses above MA50');
  localStorage.setItem('unrelated', 'keep');
}

describe('Sign-out draft guards', () => {
  it('removes only the signed-out user drafts and clears cached data after success', async () => {
    drafts();
    await render();
    await act(async () => {
      host.querySelector('button')?.click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(host.textContent).toBe('Landing page');
    });
    expect(localStorage.getItem('cf.draftStrategy:user-A')).toBeNull();
    expect(localStorage.getItem('cf.draftComposite:user-A')).toBeNull();
    expect(localStorage.getItem('cf.landingIdea')).toBeNull();
    expect(localStorage.getItem('cf.draftStrategy:user-B')).toBe('strategy-B');
    expect(localStorage.getItem('cf.draftComposite:user-B')).toBe('composite-B');
    expect(localStorage.getItem('unrelated')).toBe('keep');
    expect(requests).toBe(1);
    expect(queryClient.getQueryData(['private-data'])).toBeUndefined();
  });

  it('keeps drafts, cached data, and the current page when sign-out fails', async () => {
    failing = true;
    drafts();
    await render();
    await act(async () => {
      host.querySelector('button')?.click();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    expect(localStorage.getItem('cf.draftStrategy:user-A')).toBe('strategy-A');
    expect(localStorage.getItem('cf.draftComposite:user-A')).toBe('composite-A');
    expect(localStorage.getItem('cf.landingIdea')).toBe('MA20 crosses above MA50');
    expect(queryClient.getQueryData(['private-data'])).toEqual({ secret: 'user-A cache' });
    expect(host.textContent).toBe('Sign out');
    expect(requests).toBe(1);
  });
});
