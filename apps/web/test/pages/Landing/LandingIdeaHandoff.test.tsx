// @vitest-environment happy-dom
// Checks the Landing idea handoff across IdeaForm, Auth NextNote, and StrategyEnginePage.
// A fetch stub replaces HTTP session, library, and preview endpoints so tests run offline in happy-dom.
// Run: pnpm --filter @crypto-force/web test -- test/pages/Landing/LandingIdeaHandoff.test.tsx
// Expected results: docs/design/prototype/docs/requirements/public-pages.md,
// authentication post-login redirect rules, and Strategy Engine draft precedence rules.
// Faults verified to fail this suite:
// - Removing the editId === null guard in StrategyEnginePage.tsx failed test 4 (landing idea overwrote edit prompt).
// - Returning null from the session fetch double failed test 3 (CTA stayed /sign-up?next=%2Fstrategy).
// - Returning an invalid library item from the /api/strategies fetch double failed test 4 (edit prompt stayed empty).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useSearchParams } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StrategyLibraryItem, StrategyPreviewResponse } from '@crypto-force/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextNote as NextNoteComponent } from '~/pages/Auth/components/NextNote';
import type { IdeaForm as IdeaFormComponent } from '~/pages/Landing/components/IdeaForm';
import type { StrategyEnginePage as StrategyEnginePageComponent } from '~/pages/StrategyEngine/StrategyEnginePage';
import { writeLandingIdea } from '~/utils/landing-idea';
import { writeStrategyDraft } from '~/utils/strategy-draft';

const TEST_USER = { id: 'user-1', name: 'Test User', email: 'test@example.com' };

const SAVED_ITEM: StrategyLibraryItem = {
  id: 'strat-1',
  kind: 'strategy',
  name: 'Saved MA',
  version: '1.0.0',
  revision: 1,
  source: 'Written by you',
  inputMode: 'prompt',
  prompt: 'Saved prompt from library',
  url: null,
  tags: ['MA'],
  rules: ['LONG when MA(20) crosses above MA(50)', 'Stop loss 2% · take profit 4%'],
  blocks: null,
  voteMethod: null,
  weights: null,
  lastRunSummary: null,
  executableDefinition: {
    kind: 'ma_crossover',
    maType: 'sma',
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'crossover',
    allowShort: false,
    stopLossPercent: 2,
    takeProfitPercent: 4,
  },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const PREVIEW_RESPONSE: StrategyPreviewResponse = {
  inputMode: 'prompt',
  source: 'Written by you',
  rules: ['LONG when MA(20) crosses above MA(50)', 'Stop loss 2% · take profit 4%'],
  longRules: ['LONG when MA(20) crosses above MA(50)'],
  hasShortExample: false,
  shortRuleText: '',
  exitSummary: null,
  riskSummary: 'Stop loss 2% · take profit 4%',
  assumedTimeframe: '1h',
  timeframeAssumed: true,
  assumedPairs: 'All USDT pairs, spot',
  pairsAssumed: true,
  assumptions: ['Defaulted stop loss to 2% and take profit to 4%.'],
  notConverted: [],
  canSave: true,
  definitionJson: JSON.stringify(SAVED_ITEM.executableDefinition, null, 2),
  checks: [
    { title: 'Entry rule', detail: 'Entry rule found.', passed: true },
    { title: 'Exit rule', detail: 'Stop loss and take profit found.', passed: true },
    { title: 'Indicators', detail: 'Rules use only supported indicators.', passed: true },
  ],
  suggestedName: 'MA20_MA50_Cross',
  suggestedTags: ['MA'],
};

let IdeaForm: typeof IdeaFormComponent;
let NextNote: typeof NextNoteComponent;
let StrategyEnginePage: typeof StrategyEnginePageComponent;
let signedIn = false;
let host: HTMLDivElement;
let root: Root | undefined;
let queryClient: QueryClient;

function SignUpStub() {
  const [params] = useSearchParams();

  return <NextNote next={params.get('next')} />;
}

async function renderApp(initialEntries: string[]) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const router = createMemoryRouter(
    [
      { path: '/', element: <IdeaForm /> },
      { path: '/sign-up', element: <SignUpStub /> },
      {
        id: 'routes/workspace-layout',
        loader: () => ({ user: TEST_USER }),
        children: [{ path: '/strategy', element: <StrategyEnginePage /> }],
      },
    ],
    { initialEntries },
  );

  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });

  return router;
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');

  descriptor?.set?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeAll(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.includes('/api/auth/get-session')) {
        return Promise.resolve(
          Response.json(signedIn ? { user: TEST_USER, session: { id: 'sess-1' } } : null),
        );
      }

      if (url.includes('/api/strategies/preview')) {
        return Promise.resolve(Response.json(PREVIEW_RESPONSE));
      }

      if (url.includes('/api/strategies')) {
        return Promise.resolve(Response.json({ items: [SAVED_ITEM], totalCount: 1 }));
      }

      return Promise.reject(new Error(`Unexpected request: ${url}`));
    }),
  );
  ({ IdeaForm } = await import('~/pages/Landing/components/IdeaForm'));
  ({ NextNote } = await import('~/pages/Auth/components/NextNote'));
  ({ StrategyEnginePage } = await import('~/pages/StrategyEngine/StrategyEnginePage'));
});

beforeEach(() => {
  signedIn = false;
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
});

describe('Landing idea handoff', () => {
  it('routes a signed-out visitor with an idea to sign-up and shows the idea-specific notice', async () => {
    const router = await renderApp(['/']);

    const textarea = host.querySelector<HTMLTextAreaElement>('#idea');

    if (textarea === null) throw new Error('Expected #idea textarea to render.');
    await act(async () => {
      setTextareaValue(textarea, 'Buy when MA20 crosses above MA50 with 2% stop loss');
      await Promise.resolve();
    });

    const cta = host.querySelector<HTMLAnchorElement>('a');

    expect(cta?.getAttribute('href')).toBe('/sign-up?next=%2Fstrategy');
    await act(async () => {
      cta?.click();
      await Promise.resolve();
    });

    expect(router.state.location.pathname).toBe('/sign-up');
    expect(router.state.location.search).toBe('?next=%2Fstrategy');
    expect(localStorage.getItem('cf.landingIdea')).toBe(
      'Buy when MA20 crosses above MA50 with 2% stop loss',
    );
    expect(host.textContent).toContain(
      'Once you’re signed in, we’ll open Strategy Engine with the idea you wrote',
    );
  });

  it('clears any stale idea when submitting blank text and shows the generic Auth notice', async () => {
    writeLandingIdea(localStorage, 'Stale idea');
    await renderApp(['/']);

    const cta = host.querySelector<HTMLAnchorElement>('a');

    await act(async () => {
      cta?.click();
      await Promise.resolve();
    });

    expect(localStorage.getItem('cf.landingIdea')).toBeNull();
    expect(host.textContent).toContain('Sign in to continue to Strategy Engine.');
  });

  it('opens Strategy Engine directly for a signed-in user, overrides an existing draft, and clears the idea after preview', async () => {
    signedIn = true;
    writeStrategyDraft(
      localStorage,
      {
        editId: null,
        inputMode: 'prompt',
        prompt: 'Old unsaved draft',
        url: '',
        tags: [],
        saveName: '',
        hasShort: false,
        savedAt: '10:00',
      },
      TEST_USER.id,
    );

    const router = await renderApp(['/']);

    await vi.waitFor(() => {
      expect(host.querySelector('a')?.getAttribute('href')).toBe('/strategy');
    });

    const exampleBtn = Array.from(host.querySelectorAll('button')).find((btn) =>
      btn.textContent.includes('MA20 crosses above MA50'),
    );

    expect(exampleBtn).toBeDefined();
    await act(async () => {
      exampleBtn?.click();
      await Promise.resolve();
    });

    await act(async () => {
      host.querySelector<HTMLAnchorElement>('a')?.click();
      await Promise.resolve();
    });

    expect(router.state.location.pathname).toBe('/strategy');
    const promptTextarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

    expect(promptTextarea?.value).toBe('MA20 crosses above MA50');
    expect(host.textContent).toContain('We kept the idea you wrote on the home page.');
    expect(host.textContent).not.toContain('Restored your unsaved changes');

    const previewButton = Array.from(host.querySelectorAll('button')).find((btn) =>
      btn.textContent.includes('Analyze strategy'),
    );

    expect(previewButton).toBeDefined();
    await act(async () => {
      previewButton?.click();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(localStorage.getItem('cf.landingIdea')).toBeNull();
    });
    expect(host.textContent).not.toContain('We kept the idea you wrote on the home page.');
  });

  it('ignores a stored landing idea when opening Strategy Engine in edit mode', async () => {
    signedIn = true;
    writeLandingIdea(localStorage, 'Landing idea should not override edit');

    await renderApp(['/strategy?edit=strat-1']);

    await vi.waitFor(() => {
      const promptTextarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

      expect(promptTextarea?.value).toBe('Saved prompt from library');
    });
    expect(host.textContent).not.toContain('We kept the idea you wrote on the home page.');
  });
});
