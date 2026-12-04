// @vitest-environment happy-dom
// Checks Strategy Engine AI preview rendering, Not converted visibility, conditional (assumed)
// labels, SHORT rule removal and Undo, save blocking, and 503 preview errors through the real
// StrategyEnginePage, QueryClient, React Router, and Sonner Toaster.
// A fetch stub replaces the HTTP boundary so tests run offline in happy-dom.
// Run: pnpm --filter @crypto-force/web test -- test/pages/StrategyEngine/StrategyEnginePage.ai-preview.test.tsx
// Expected results: docs/UCs/strategy-engine.md (SE-04 to SE-06, SE-14, SE-39, SE-42, SE-43,
// SE-99) and Task 39.
// Faults verified to fail this suite:
// - Pre-implementation run: all 5 tests failed on missing "Analyze strategy" button.
// - Always rendering (assumed) on Timeframe: test 1 failed (expected "4h", got "4h (assumed)").
// - Keeping entryShort/exitShort when removing SHORT: tests 2 and 4 failed.
// - Removing isSaveBlocked from Save button disabled: tests 3 and 4 failed.
// - Returning HTTP 500 from both makeAiPreview() stub responses: tests 1, 2, and 5 failed.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  CreateStrategyInput,
  RuleSetStrategyDefinition,
  StrategyLibraryItem,
  StrategyPreviewResponse,
} from '@crypto-force/shared';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '~/components/ui/sonner';
import { StrategyEnginePage } from '~/pages/StrategyEngine/StrategyEnginePage';

const RULE_SET_WITH_SHORT_AND_EXIT: RuleSetStrategyDefinition = {
  kind: 'rule_set',
  entryLong: {
    op: 'and',
    conditions: [
      { kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 30 },
      {
        kind: 'bollinger_band',
        period: 20,
        stdDevMultiplier: 2,
        band: 'lower',
        operator: 'below_or_equal',
      },
    ],
  },
  entryShort: {
    op: 'and',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 70 }],
  },
  exitLong: {
    op: 'and',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'cross_above', threshold: 50 }],
  },
  exitShort: {
    op: 'and',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'cross_below', threshold: 50 }],
  },
  allowShort: true,
  stopLossPercent: 2,
  takeProfitPercent: 4,
};

const RULE_SET_OPPOSITE_EXIT_ONLY: RuleSetStrategyDefinition = {
  kind: 'rule_set',
  entryLong: {
    op: 'and',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'lt', threshold: 30 }],
  },
  entryShort: {
    op: 'and',
    conditions: [{ kind: 'rsi_threshold', period: 14, operator: 'gt', threshold: 70 }],
  },
  exitLong: null,
  exitShort: null,
  allowShort: true,
  stopLossPercent: null,
  takeProfitPercent: null,
};

function makeAiPreview(overrides: Partial<StrategyPreviewResponse> = {}): StrategyPreviewResponse {
  return {
    inputMode: 'prompt',
    source: 'Written by you',
    rules: [
      'LONG when RSI(14) < 30',
      'LONG when close <= lower Bollinger Band (20, 2)',
      'SHORT when RSI(14) > 70',
      'Exit LONG when RSI(14) crosses above 50',
    ],
    longRules: ['LONG when RSI(14) < 30', 'LONG when close <= lower Bollinger Band (20, 2)'],
    hasShortExample: true,
    shortRuleText: 'SHORT when RSI(14) > 70',
    exitSummary: 'Exit LONG when RSI(14) crosses above 50',
    riskSummary: 'Stop loss 2% · take profit 4%',
    assumedTimeframe: '4h',
    timeframeAssumed: false,
    assumedPairs: 'All USDT pairs, spot',
    pairsAssumed: true,
    assumptions: ['No pairs specified. Defaulted to all USDT spot pairs.'],
    notConverted: ['Only trade when 24h volume is above $10M'],
    canSave: true,
    definitionJson: JSON.stringify(RULE_SET_WITH_SHORT_AND_EXIT, null, 2),
    checks: [
      { title: 'Entry rule', detail: 'Entry rule found.', passed: true },
      { title: 'Exit rule', detail: 'Exit rule, stop loss, or take profit found.', passed: true },
      {
        title: 'Indicators',
        detail:
          'Rules use only supported indicators. 1 unsupported item(s) moved to Not converted.',
        passed: true,
      },
    ],
    suggestedName: 'RSI_BB_4H_RuleSet',
    suggestedTags: ['RSI', 'Bollinger'],
    ...overrides,
  };
}

let previewHandler: () => Response;
let savedPayloads: CreateStrategyInput[];
let previewRequests: number;
let client: QueryClient;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  savedPayloads = [];
  previewRequests = 0;
  previewHandler = () => Response.json(makeAiPreview());
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/api/strategies/preview') && method === 'POST') {
      previewRequests += 1;

      return Promise.resolve(previewHandler());
    }

    if (url.endsWith('/api/strategies') && method === 'POST') {
      if (typeof init?.body !== 'string') throw new Error('Expected JSON request body.');
      const payload = JSON.parse(init.body) as CreateStrategyInput;

      savedPayloads.push(payload);
      const saved: StrategyLibraryItem = {
        id: `st-saved-${savedPayloads.length}`,
        kind: 'strategy',
        name: payload.name,
        source: 'Written by you',
        inputMode: payload.inputMode,
        prompt: payload.prompt,
        url: payload.url,
        tags: payload.tags,
        version: '1.0.0',
        revision: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        rules: payload.rules,
        blocks: null,
        voteMethod: null,
        weights: null,
        lastRunSummary: null,
        executableDefinition: payload.executableDefinition ?? null,
      };

      return Promise.resolve(Response.json(saved, { status: 201 }));
    }

    if (url.includes('/api/strategies') && method === 'GET') {
      return Promise.resolve(Response.json({ items: [], totalCount: 0 }));
    }

    return Promise.reject(new Error(`Unexpected request: ${method} ${url}`));
  });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  toast.dismiss();
  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
});

async function renderPage(): Promise<void> {
  const router = createMemoryRouter(
    [
      {
        id: 'routes/workspace-layout',
        path: '/',
        HydrateFallback: () => null,
        loader: () => ({ user: { id: 'user-1', name: 'Trader', email: 'trader@example.test' } }),
        children: [{ path: 'strategy', element: <StrategyEnginePage /> }],
      },
    ],
    { initialEntries: ['/strategy'] },
  );

  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
}

async function fillPrompt(text: string): Promise<void> {
  const textarea = host.querySelector<HTMLTextAreaElement>('#strategy-prompt');

  if (textarea === null) throw new Error('Prompt textarea is missing.');
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');

  await act(async () => {
    descriptor?.set?.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(
    (element) => element.textContent.trim() === label,
  );
}

async function clickButton(label: string): Promise<void> {
  const button = findButton(label);

  if (button === undefined) throw new Error(`Button "${label}" is missing.`);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

function findTableRowValue(headerLabel: string): string | null {
  const rows = [...host.querySelectorAll('table tr')];

  for (const row of rows) {
    const th = row.querySelector('th');

    if (th?.textContent.trim() === headerLabel) {
      return row.querySelector('td')?.textContent.trim() ?? null;
    }
  }

  return null;
}

describe('StrategyEnginePage AI preview and validation UI', () => {
  it('renders all longRules, Exit row, Not converted items, and conditional assumed badges after Analyze strategy', async () => {
    await renderPage();
    await fillPrompt('On 4h chart go LONG when RSI < 30 and close <= lower BB, exit RSI > 50.');
    await clickButton('Analyze strategy');

    await vi.waitFor(() => {
      expect(host.textContent).toContain('LONG when RSI(14) < 30');
    });

    const goLongText = findTableRowValue('Go long');

    expect(goLongText).toContain('LONG when RSI(14) < 30');
    expect(goLongText).toContain('LONG when close <= lower Bollinger Band (20, 2)');
    expect(findTableRowValue('Short')).toBe('SHORT when RSI(14) > 70');
    expect(findTableRowValue('Exit')).toBe('Exit LONG when RSI(14) crosses above 50');

    const timeframeText = findTableRowValue('Timeframe');

    expect(timeframeText).toBe('4h');
    expect(timeframeText).not.toContain('(assumed)');

    const pairsText = findTableRowValue('Pairs');

    expect(pairsText).toContain('All USDT pairs, spot');
    expect(pairsText).toContain('(assumed)');

    expect(host.textContent).toContain('Not converted');
    expect(host.textContent).toContain('Only trade when 24h volume is above $10M');
    expect(host.textContent).toContain('Ready');
    expect(host.textContent).toContain('Ready to save with warnings.');
    expect(findButton('Save strategy')?.disabled).toBe(false);
    expect(host.textContent).not.toContain('Illustrative example only');
  });

  it('removes SHORT from the saved rule_set payload and restores it on Undo', async () => {
    await renderPage();
    await fillPrompt('Go long on RSI < 30 and short on RSI > 70, exit at 50, SL 2%, TP 4%.');
    await clickButton('Analyze strategy');

    await vi.waitFor(() => {
      expect(findButton('Remove short rule')).toBeDefined();
    });

    await clickButton('Remove short rule');

    await vi.waitFor(() => {
      expect(findTableRowValue('Short')).toBeNull();
      expect(findButton('Undo')).toBeDefined();
    });

    await clickButton('Undo');

    await vi.waitFor(() => {
      expect(findTableRowValue('Short')).toBe('SHORT when RSI(14) > 70');
    });

    toast.dismiss();
    await clickButton('Remove short rule');

    await vi.waitFor(() => {
      expect(findTableRowValue('Short')).toBeNull();
    });

    await clickButton('Save strategy');

    await vi.waitFor(() => {
      expect(savedPayloads).toHaveLength(1);
    });
    expect(savedPayloads[0]?.includeShortExample).toBe(false);
    expect(savedPayloads[0]?.executableDefinition).toEqual({
      ...RULE_SET_WITH_SHORT_AND_EXIT,
      allowShort: false,
      entryShort: null,
      exitShort: null,
    });
  });

  it('shows the blocking validation banner, expands failed checks, and disables Save strategy when canSave is false', async () => {
    previewHandler = () =>
      Response.json(
        makeAiPreview({
          canSave: false,
          hasShortExample: false,
          shortRuleText: '',
          exitSummary: null,
          riskSummary: 'No stop loss or take profit specified',
          definitionJson: '{}',
          checks: [
            { title: 'Entry rule', detail: 'Entry rule found.', passed: true },
            {
              title: 'Exit rule',
              detail: 'Add an exit rule, stop loss, or take profit before saving.',
              passed: false,
            },
            { title: 'Indicators', detail: 'Rules use only supported indicators.', passed: true },
          ],
        }),
      );

    await renderPage();
    await fillPrompt('Buy when RSI(14) drops below 30.');
    await clickButton('Analyze strategy');

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Needs revision');
    });

    const alert = host.querySelector('[role="alert"]');

    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('Cannot save strategy yet.');
    expect(alert?.textContent).toContain(
      'Add an exit rule, stop loss, or take profit before saving.',
    );
    const saveButton = findButton('Save strategy');

    expect(saveButton).toBeDefined();
    expect(saveButton?.disabled).toBe(true);
    expect(host.textContent).not.toContain('Example validation checks');
  });

  it('disables Save strategy with an inline check when removing SHORT leaves a rule_set without an exit', async () => {
    previewHandler = () =>
      Response.json(
        makeAiPreview({
          rules: ['LONG when RSI(14) < 30', 'SHORT when RSI(14) > 70'],
          longRules: ['LONG when RSI(14) < 30'],
          shortRuleText: 'SHORT when RSI(14) > 70',
          exitSummary: null,
          riskSummary: 'No stop loss or take profit specified',
          notConverted: [],
          definitionJson: JSON.stringify(RULE_SET_OPPOSITE_EXIT_ONLY, null, 2),
        }),
      );

    await renderPage();
    await fillPrompt('Go long when RSI < 30, flip short when RSI > 70.');
    await clickButton('Analyze strategy');

    await vi.waitFor(() => {
      expect(findButton('Save strategy')?.disabled).toBe(false);
    });

    await clickButton('Remove short rule');

    await vi.waitFor(() => {
      expect(findButton('Save strategy')?.disabled).toBe(true);
    });
    expect(host.textContent).toContain(
      'Add an exit rule, an opposite entry rule, a stop loss, or a take profit for LONG trades.',
    );
  });

  it('shows the error alert with Retry on a 503 preview failure while keeping the prompt text', async () => {
    const promptText = 'Buy when EMA(20) crosses above EMA(50), stop loss 2%.';

    previewHandler = () =>
      Response.json(
        {
          error: {
            code: 'PREVIEW_PROVIDER_UNAVAILABLE',
            message: 'The strategy analysis service is unavailable. Try again later.',
          },
        },
        { status: 503 },
      );

    await renderPage();
    await fillPrompt(promptText);
    await clickButton('Analyze strategy');

    await vi.waitFor(() => {
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
    });

    const alert = host.querySelector('[role="alert"]');

    expect(alert?.textContent).toContain('Preview failed');
    expect(alert?.textContent).toContain(
      'The strategy analysis service is unavailable. Try again later.',
    );
    expect(alert?.querySelector('button')?.textContent.trim()).toBe('Retry');
    expect(host.querySelector<HTMLTextAreaElement>('#strategy-prompt')?.value).toBe(promptText);
    expect(previewRequests).toBe(1);

    previewHandler = () => Response.json(makeAiPreview());
    await clickButton('Retry');

    await vi.waitFor(() => {
      expect(previewRequests).toBe(2);
      expect(host.textContent).toContain('LONG when RSI(14) < 30');
    });
  });
});
