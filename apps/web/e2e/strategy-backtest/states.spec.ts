import { expect, test, type BrowserContext } from '@playwright/test';

// Checks the loading, empty, error, and retry states of the Strategy Engine, Strategy Library, and
// Backtest screens through controlled HTTP responses. It also checks the Composite Builder's
// initial blocks and weights, disabled unsupported rows, quick picks, vote-method switch, static
// snapshot, and signed-out gate. These tests run without a backend and without the MSW worker (`ui`
// project, port 5185, service workers blocked), so each request the screen needs is answered here.
// Run with `playwright.strategy-backtest.config.ts`.
// Expected text comes from the Phase 1 task files in
// docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/.
// The delayed list responses produce the skeleton states; the 500 responses produce the alerts.
// The preview double returns a suggested name, and the preview test checks that the Name field
// shows it. A mutant run on 2026-11-28 that leaves the Name field empty made that test fail.

function requestGate() {
  let release: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    promise,
    resolve() {
      if (!release) throw new Error('The request gate is not ready.');
      release();
    },
  };
}

const serverError = {
  status: 500,
  json: { error: { code: 'INTERNAL_ERROR', message: 'The service is unavailable.' } },
};

const strategyItem = {
  id: 'st-e2e-contrast',
  kind: 'strategy',
  name: 'E2E_Contrast',
  source: 'Written by you',
  inputMode: 'prompt',
  prompt: 'Buy when RSI(14) is below 30.',
  url: null,
  tags: ['RSI'],
  version: '1.0.0',
  createdAt: '2025-05-20T10:42:00.000Z',
  updatedAt: '2025-05-20T10:42:00.000Z',
  rules: ['LONG when RSI(14) is below 30'],
  blocks: null,
  voteMethod: null,
  weights: null,
  lastRunSummary: null,
};

const completedRun = {
  id: 'e2e-run-2001',
  status: 'completed',
  progressPercent: 100,
  strategyId: null,
  strategyName: 'MA Crossover',
  strategyVersion: 'built-in',
  strategyKind: 'builtin',
  rules: ['LONG when MA(20) crosses above MA(50)'],
  pair: 'BTCUSDT',
  timeframe: '5m',
  from: '2025-05-01',
  to: '2025-05-15',
  capitalUsd: 100,
  feePercent: 0.08,
  slippageBps: 5,
  startedAt: '2025-05-20T10:42:00.000Z',
  endedAt: '2025-05-20T10:42:12.000Z',
  resultLabel: '+8.42% · max DD −3.03%',
  failureReason: null,
};

const preview = {
  inputMode: 'prompt',
  source: 'Written by you',
  rules: ['LONG when RSI(14) is below 30', 'Stop loss 2% below entry'],
  longRules: ['LONG when RSI(14) is below 30'],
  hasShortExample: false,
  shortRuleText: '',
  exitSummary: null,
  riskSummary: 'Stop loss 2%',
  assumedTimeframe: '1h',
  timeframeAssumed: true,
  assumedPairs: 'All USDT pairs, spot',
  pairsAssumed: true,
  assumptions: ['No timeframe given, so we used 1h.'],
  notConverted: [],
  canSave: true,
  definitionJson: JSON.stringify({
    kind: 'rsi',
    period: 14,
    oversold: 30,
    overbought: 70,
    allowShort: false,
    stopLossPercent: 2,
    takeProfitPercent: null,
  }),
  checks: [
    { title: 'Entry rule', detail: 'Entry rule found.', passed: true },
    { title: 'Exit rule', detail: 'Exit rule, stop loss, or take profit found.', passed: true },
    { title: 'Indicators', detail: 'Rules use only supported indicators.', passed: true },
  ],
  suggestedName: 'E2E_Contrast',
  suggestedTags: ['RSI'],
};

async function stubSession(context: BrowserContext): Promise<void> {
  await context.route('**/api/auth/get-session', (route) =>
    route.fulfill({
      json: {
        session: {
          id: 'states-session',
          userId: 'states-user',
          expiresAt: '2099-01-01T00:00:00Z',
          token: 'test',
        },
        user: {
          id: 'states-user',
          name: 'States Reader',
          email: 'states@example.test',
          emailVerified: true,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      },
    }),
  );
}

test('shows the library loading, empty, error, and retry states', async ({ page, context }) => {
  await stubSession(context);
  await page.route('**/api/backtests/active', (route) => route.fulfill({ json: { run: null } }));
  let mode: 'gate' | 'empty' | 'error' | 'ok' = 'gate';
  const gate = requestGate();
  await page.route('**/api/strategies', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    if (mode === 'gate') await gate.promise;
    if (mode === 'error') return route.fulfill(serverError);
    if (mode === 'ok') return route.fulfill({ json: { items: [strategyItem], totalCount: 1 } });
    return route.fulfill({ json: { items: [], totalCount: 0 } });
  });

  await page.goto('/library');
  await expect(page.locator('[aria-busy="true"]')).toBeVisible();
  mode = 'empty';
  gate.resolve();
  await expect(page.getByText('Your library is empty')).toBeVisible();

  mode = 'error';
  await page.reload();
  await expect(page.getByText('Could not load your library')).toBeVisible();
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  mode = 'ok';
  await retry.click();
  await expect(page.getByRole('button', { name: 'E2E_Contrast', exact: true })).toBeVisible();
});

test('shows the backtest runs loading, empty, error, and retry states', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.route('**/api/strategies', (route) =>
    route.fulfill({ json: { items: [], totalCount: 0 } }),
  );
  await page.route('**/api/backtests/active', (route) => route.fulfill({ json: { run: null } }));
  let mode: 'gate' | 'empty' | 'error' | 'ok' = 'gate';
  const gate = requestGate();
  await page.route('**/api/backtests', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    if (mode === 'gate') await gate.promise;
    if (mode === 'error') return route.fulfill(serverError);
    if (mode === 'ok') return route.fulfill({ json: { runs: [completedRun] } });
    return route.fulfill({ json: { runs: [] } });
  });

  await page.goto('/backtest');
  await page.getByRole('tab', { name: /^Runs/ }).click();
  await expect(page.locator('[aria-busy="true"]')).toBeVisible();
  mode = 'empty';
  gate.resolve();
  await expect(page.getByText('No runs yet')).toBeVisible();

  mode = 'error';
  await page.reload();
  await page.getByRole('tab', { name: /^Runs/ }).click();
  await expect(page.getByText('Could not load your backtest runs')).toBeVisible();
  mode = 'ok';
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('button', { name: 'Open run e2e-run-2001' })).toBeVisible();
});

test('shows a preview error and retries the preview', async ({ page, context }) => {
  await stubSession(context);
  await page.route('**/api/strategies', (route) =>
    route.fulfill({ json: { items: [], totalCount: 0 } }),
  );
  await page.route('**/api/backtests/active', (route) => route.fulfill({ json: { run: null } }));
  let mode: 'error' | 'ok' = 'error';
  await page.route('**/api/strategies/preview', (route) => {
    if (mode === 'error') return route.fulfill(serverError);
    return route.fulfill({ json: preview });
  });

  await page.goto('/strategy');
  await page.getByLabel('Describe your trading strategy').fill('LONG when RSI(14) is below 30.');
  await page.getByRole('button', { name: 'Analyze strategy' }).click();
  await expect(page.getByText('Preview failed')).toBeVisible();

  mode = 'ok';
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('E2E_Contrast');
});

test('Composite Builder retains prototype controls', async ({ page, context }) => {
  await stubSession(context);
  await page.route('**/api/backtests/active', (route) => route.fulfill({ json: { run: null } }));
  await page.route('**/api/strategies', (route) =>
    route.fulfill({ json: { items: [], totalCount: 0 } }),
  );
  await page.goto('/composite');
  await expect(page.getByRole('heading', { name: 'Composite builder', exact: true })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Strategy Engine' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Unsupported', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Save composite', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Backtest now', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^SMC/ })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /^Wyckoff/ })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'RSI + Bollinger', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'MA + RSI + S/R', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  await expect(page.getByRole('slider', { name: 'Weight for MA', exact: true })).toHaveValue('0.4');
  await expect(page.getByRole('slider', { name: 'Weight for RSI', exact: true })).toHaveValue(
    '0.3',
  );
  await expect(
    page.getByRole('slider', { name: 'Weight for Support / Resistance', exact: true }),
  ).toHaveValue('0.3');
  await page.getByRole('button', { name: 'Hide weights', exact: true }).click();
  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /^MA/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^RSI/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  await expect(page.getByRole('slider', { name: 'Weight for MA' })).toBeVisible();
  const ma = page.getByRole('slider', { name: 'Weight for MA', exact: true });
  await ma.focus();
  await ma.press('End');
  await expect(ma).toHaveValue('1');
  await page.getByRole('checkbox', { name: /^MA/ }).uncheck();
  await expect(page.getByRole('slider', { name: 'Weight for RSI', exact: true })).toHaveValue(
    '0.3',
  );
  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await expect(ma).toHaveValue('1');
  await expect(page.getByRole('slider', { name: 'Weight for RSI', exact: true })).toHaveValue(
    '0.3',
  );
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await expect(page.getByRole('slider')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Illustrative signal snapshot' })).toBeVisible();
  await expect(page.getByText('+0.62', { exact: true })).toBeVisible();
  await expect(page.getByText('LONG', { exact: true })).toBeVisible();
  await expect(page.getByText('Example · BTCUSDT 15m', { exact: true })).toBeVisible();
  await expect(page.getByText('−1 Short', { exact: true })).toBeVisible();
  await expect(page.getByText('Hold', { exact: true })).toBeVisible();
  await expect(page.getByText('Long +1', { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      'Illustrative score only. Changing selections in this HTML demo does not recalculate this signal.',
      { exact: true },
    ),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer.getByRole('link', { name: 'Strategy Engine' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('Composite Builder sign-in gate names the screen', async ({ page }) => {
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
  await page.goto('/composite');
  await expect(
    page.getByRole('heading', { name: 'Sign in to open Composite builder' }),
  ).toBeVisible();
});
