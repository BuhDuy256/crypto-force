// Full-stack E2E tests for Strategy Engine, Composite Builder, Strategy Library, Backtest,
// WebSocket progress, snapshot drift, and Sign-out guards.
// Environment: real Web + API + Worker + PostgreSQL (`_e2e` database via `e2e/server.ts`),
// `VITE_API_MOCKING=false`, and a deterministic local Binance kline HTTP stub on
// `http://127.0.0.1:3100` so Backtest worker runs never call live Binance.
// Real-time bounds owned by production code: `apps/worker` uses a 10 s kline fetch timeout while
// held kline requests pause a run, and the Library delete Undo toast closes after 8 s.
// Run: `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts`.
// Expected behavior comes from `docs/UCs/strategy-engine.md`, `docs/UCs/backtest.md`, and
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-34-phase5-e2e-and-exit-verification.md`.
// Pre-implementation failure evidence: before `e2e/server.ts` wired the Worker and local candle
// stub, all 6 tests failed with `connect ECONNREFUSED 127.0.0.1:3100`.
// Candle-stub fault evidence: making `GET /api/v3/klines` return HTTP 503 made Test 2 fail
// waiting for `Completed`; `/__e2e/candles/fail` exposes error injection for tests.
// Product mutant evidence (all 6 failed on the targeted assertion, then passed after restore):
// 1) skipping `restoreMutation.mutate` on Undo failed Test 1 restoring the deleted copy;
// 2) returning unnormalized composite weights failed Test 2 (`MAweight 1.00` vs `weight 0.63`);
// 3) dropping `progress` frames in `backtest.ws.ts` failed Test 3 on `backtest_progress`;
// 4) skipping `setConflict` on 409 failed Test 4 on the active-run conflict dialog;
// 5) hiding `deletedFromLibrary` notice failed Test 5 on the deletion drift banner;
// 6) skipping `cf.draftStrategy:<ownerId>` removal failed Test 6 after Sign out.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { query } from './environment';
import { resetRateLimits, signInNewUser, submitSignIn } from './support';

const CANDLE_STUB_ORIGIN = 'http://127.0.0.1:3100';

interface CandleStubState {
  requests: number;
  heldCount: number;
  unexpectedHosts: string[];
}

async function resetCandleStub(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${CANDLE_STUB_ORIGIN}/__e2e/candles/reset`);
  expect(response.status(), 'candle stub reset failed').toBe(200);
}

async function holdCandleStub(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${CANDLE_STUB_ORIGIN}/__e2e/candles/hold`);
  expect(response.status(), 'candle stub hold failed').toBe(200);
}

async function releaseCandleStub(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${CANDLE_STUB_ORIGIN}/__e2e/candles/release`);
  expect(response.status(), 'candle stub release failed').toBe(200);
}

async function readCandleStubState(request: APIRequestContext): Promise<CandleStubState> {
  const response = await request.get(`${CANDLE_STUB_ORIGIN}/__e2e/candles/state`);
  expect(response.status(), 'candle stub state failed').toBe(200);
  return (await response.json()) as CandleStubState;
}

async function currentUserId(page: Page): Promise<string> {
  const response = await page.request.get('/api/auth/get-session');
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { user?: { id?: string } } | null;
  const id = body?.user?.id;
  if (!id) throw new Error('Expected an active signed-in session.');
  return id;
}

async function openAccountMenuAndClickSignOut(page: Page, email: string): Promise<void> {
  await page
    .getByRole('button', { name: new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
}

test.beforeEach(async ({ request }) => {
  await resetCandleStub(request);
});

test.afterEach(async ({ request }) => {
  const state = await readCandleStubState(request);
  expect(state.unexpectedHosts).toEqual([]);
  await resetCandleStub(request);
});

test('Strategy Engine & Library lifecycle: preview, save, edit, rename, duplicate, signal source, delete, and Undo restore', async ({
  page,
}) => {
  await signInNewUser(page);
  await page.goto('/strategy');
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  const prompt = page.getByLabel('Describe your trading strategy');
  await prompt.fill(
    'LONG when RSI(14) is below 30 and price closes under the lower Bollinger Band. Stop loss 2%, take profit 4%.',
  );
  await page.getByRole('button', { name: 'Preview example rules' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Short condition (example)' })).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('E2E_Alpha_Strategy');
  await page.getByRole('button', { name: 'Save strategy', exact: true }).click();

  const editBanner = page.getByRole('status').filter({ hasText: 'Editing E2E_Alpha_Strategy' });
  await expect(editBanner).toContainText('v1.0.0');
  await expect(page.getByText('Saved "E2E_Alpha_Strategy".')).toBeVisible();

  await prompt.fill('LONG when RSI(14) is below 30. Stop loss 3%, take profit 6%.');
  await page.getByRole('button', { name: 'Preview example rules' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(editBanner).toContainText('v1.0.1');

  await page.getByRole('link', { name: /^Strategy library/ }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: 'E2E_Alpha_Strategy' })
      .filter({ hasText: 'v1.0.1' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Details for E2E_Alpha_Strategy', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Rename', exact: true }).click();
  await drawer.getByLabel('Name', { exact: true }).fill('E2E_Alpha_Renamed');
  await drawer.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(drawer.getByRole('heading', { name: 'E2E_Alpha_Renamed' })).toBeVisible();
  await expect(drawer.getByText('1.0.1', { exact: true })).toBeVisible();

  await drawer.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(drawer.getByLabel('Name', { exact: true })).toHaveValue('E2E_Alpha_Renamed (copy)');
  await expect(drawer.getByText('1.0.0', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(drawer.getByRole('heading', { name: 'E2E_Alpha_Renamed (copy)' })).toBeVisible();

  await drawer.getByRole('button', { name: 'Use as signal source', exact: true }).click();
  await expect(
    page.getByText('E2E_Alpha_Renamed (copy) is now the Realtime signal source.'),
  ).toBeVisible();
  await expect(
    drawer.getByRole('button', { name: 'Current signal source', exact: true }),
  ).toBeDisabled();
  await expect(drawer.getByText('Realtime signal source', { exact: true })).toBeVisible();

  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirmDialog = page.getByRole('dialog', { name: 'Delete strategy?' });
  await expect(confirmDialog.getByText('E2E_Alpha_Renamed (copy)', { exact: true })).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByText('Deleted E2E_Alpha_Renamed (copy).')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'E2E_Alpha_Renamed (copy)', exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'E2E_Alpha_Renamed (copy)', exact: true }),
  ).toBeVisible();
});

test('Composite Builder lifecycle: create Weighted composite, verify normalized weights in Library, and run Backtest handoff', async ({
  page,
  request,
}) => {
  await signInNewUser(page);
  await page.goto('/composite');
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  await expect(page.getByRole('button', { name: 'Weighted', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  const maSlider = page.getByRole('slider', { name: 'Weight for MA', exact: true });
  await maSlider.focus();
  await maSlider.press('End');
  await expect(maSlider).toHaveValue('1');

  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI + S/R saved to your library.')).toBeVisible();

  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await page.getByRole('button', { name: /^Composites/ }).click();
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();

  const drawer = page.getByRole('dialog');
  const blocksRegion = drawer.getByRole('region', { name: /Building blocks · Weighted vote/ });
  await expect(blocksRegion).toBeVisible();
  await expect(blocksRegion.getByRole('listitem').filter({ hasText: /^MA/ })).toContainText(
    'weight 0.63',
  );
  await expect(blocksRegion.getByRole('listitem').filter({ hasText: /^RSI/ })).toContainText(
    'weight 0.19',
  );
  await expect(
    blocksRegion.getByRole('listitem').filter({ hasText: /^Support \/ Resistance/ }),
  ).toContainText('weight 0.19');

  await drawer.getByRole('link', { name: 'Backtest', exact: true }).click();
  await expect(page).toHaveURL(/\/backtest\?strategy=/);
  await expect(page.getByText(/Loaded MA \+ RSI \+ S\/R from your library\./)).toBeVisible();

  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  const stubState = await readCandleStubState(request);
  expect(stubState.requests).toBeGreaterThan(0);
});

test('Real Backtest execution: multi-tab WebSocket progress, mid-run reload persistence, completion toast, metrics, and paginated Trades', async ({
  page,
  context,
  request,
}) => {
  await signInNewUser(page);

  const tab2 = await context.newPage();
  const tab2WsTypes: string[] = [];
  let tab2WsOpened = false;
  tab2.on('websocket', (socket) => {
    if (!socket.url().endsWith('/api/backtests/ws')) return;
    tab2WsOpened = true;
    socket.on('framereceived', (frame) => {
      if (typeof frame.payload !== 'string') return;
      try {
        const parsed = JSON.parse(frame.payload) as { type?: unknown };
        if (typeof parsed.type === 'string') tab2WsTypes.push(parsed.type);
      } catch {
        // Ignore non-JSON frames.
      }
    });
  });

  await tab2.goto('/library');
  await expect(tab2.getByRole('heading', { name: 'Strategy library' })).toBeVisible();
  await expect.poll(() => tab2WsOpened).toBe(true);

  await page.goto('/backtest');
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  await holdCandleStub(request);
  const createRunPromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/backtests',
  );
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  const createRunResponse = await createRunPromise;
  expect(createRunResponse.status()).toBe(201);
  const createdRun = (await createRunResponse.json()) as { id: string };

  await expect.poll(async () => (await readCandleStubState(request)).heldCount).toBeGreaterThan(0);
  await expect(page.getByText('Running', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Backtest progress' })).toBeVisible();

  await expect.poll(() => tab2WsTypes.includes('backtest_progress')).toBe(true);
  await expect(tab2.getByRole('link', { name: /Open running backtest/ })).toBeVisible();

  await query(
    "UPDATE backtest_runs SET progress_percent = 42 WHERE id = $1 AND status = 'running'",
    [createdRun.id],
  );
  await page.reload();
  await expect(page.getByText('Running', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Backtest progress' })).toHaveAttribute(
    'aria-valuenow',
    '42',
  );
  await expect(page.getByRole('link', { name: /Open running backtest/ })).toContainText(
    'Backtest 42%',
  );
  await expect(page.getByRole('button', { name: 'Cancel run', exact: true })).toBeVisible();

  await releaseCandleStub(request);

  await expect.poll(() => tab2WsTypes.includes('backtest_completed')).toBe(true);
  await expect(tab2.getByText(/Backtest .* finished:/)).toBeVisible();
  await expect(tab2.getByRole('button', { name: 'View run', exact: true })).toBeVisible();

  const summaryRegion = page.getByRole('region', { name: /MA Crossover · BTCUSDT 5m/ });
  await expect(summaryRegion).toContainText(/Latest completed run .* · Capital 100 USD/);
  await expect(summaryRegion.getByRole('term').filter({ hasText: /^Net return/ })).toBeVisible();
  await expect(summaryRegion).toContainText(/[+−]?\d+\.\d{2}\s*USD · [+−]?\d+\.\d{2}%/);
  await expect(summaryRegion.getByRole('term').filter({ hasText: /^Max drawdown/ })).toBeVisible();
  await expect(summaryRegion.getByRole('term').filter({ hasText: /^Win rate/ })).toBeVisible();
  await expect(summaryRegion).toContainText(/\d+ of 180/);
  await expect(page.getByText(/4320 candles · 0 missing/)).toBeVisible();
  await expect(page.locator('.tv-lightweight-charts').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /TradingView/ }).first()).toBeVisible();

  const tradesSection = page.getByRole('region', { name: 'Trades' });
  await expect(tradesSection.getByText('1–10 of 180', { exact: true })).toBeVisible();
  await expect(tradesSection.locator('tbody tr')).toHaveCount(10);
  await expect(tradesSection.locator('tbody tr').first().locator('td').first()).toHaveText('1');
  await expect(tradesSection.locator('tbody tr').last().locator('td').first()).toHaveText('10');

  const page2Button = tradesSection.getByRole('button', { name: 'Page 2', exact: true });
  await expect(page2Button).toBeVisible();
  const page2ResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === 'GET' &&
      url.pathname === `/api/backtests/${createdRun.id}/trades` &&
      url.searchParams.get('page') === '2'
    );
  });
  await page2Button.click();
  const page2Response = await page2ResponsePromise;
  expect(page2Response.status()).toBe(200);
  await expect(tradesSection.getByText('11–20 of 180', { exact: true })).toBeVisible();
  await expect(tradesSection.locator('tbody tr')).toHaveCount(10);
  await expect(tradesSection.locator('tbody tr').first().locator('td').first()).toHaveText('11');
  await expect(tradesSection.locator('tbody tr').last().locator('td').first()).toHaveText('20');

  await tab2.close();
});

test('Active-run conflict shows conflict dialog and Cancel run stops the active run cleanly', async ({
  page,
  request,
}) => {
  await signInNewUser(page);
  await page.goto('/backtest');

  await holdCandleStub(request);
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect.poll(async () => (await readCandleStubState(request)).heldCount).toBeGreaterThan(0);
  await expect(page.getByText('Running', { exact: true })).toBeVisible();

  const conflictResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/backtests',
  );
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  const conflictResponse = await conflictResponsePromise;
  expect(conflictResponse.status()).toBe(409);
  const conflictBody = (await conflictResponse.json()) as { error?: { code?: string } };
  expect(conflictBody.error?.code).toBe('BACKTEST_ALREADY_RUNNING');

  const conflictDialog = page.getByRole('dialog', { name: 'A backtest is already running' });
  await expect(conflictDialog).toBeVisible();
  await conflictDialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(conflictDialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Cancel run', exact: true }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Cancelled before it finished. Nothing was kept from this run.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Open running backtest/ })).toHaveCount(0);

  const activeResponse = await page.request.get('/api/backtests/active');
  expect(activeResponse.status()).toBe(200);
  expect(await activeResponse.json()).toEqual({ run: null });
});

test('Immutable snapshot isolation: editing and deleting source strategy preserves original rules and shows Library drift notices', async ({
  page,
}) => {
  await signInNewUser(page);
  await page.goto('/strategy');

  await page
    .getByLabel('Describe your trading strategy')
    .fill('LONG when RSI(14) is below 30. Stop loss 2%, take profit 4%.');
  await page.getByRole('button', { name: 'Preview example rules' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('E2E_Snap_Strategy');
  await page.getByRole('button', { name: 'Save strategy', exact: true }).click();
  await page.getByRole('button', { name: 'Backtest it', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest\?strategy=/);
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View run details', exact: true }).click();
  await expect(page).toHaveURL(/[?&]run=/);
  const runDetailUrl = page.url();

  await expect(page.getByText('E2E_Snap_Strategy · v1.0.0')).toBeVisible();
  await expect(page.getByText('LONG when RSI(14) is below 30')).toBeVisible();

  await page.goto('/library');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'E2E_Snap_Strategy' })
    .getByRole('link', { name: 'Edit', exact: true })
    .click();
  await expect(page).toHaveURL(/\/strategy\?edit=/);
  await page
    .getByLabel('Describe your trading strategy')
    .fill('LONG when MA(20) crosses above MA(50). Stop loss 5%, take profit 10%.');
  await page.getByRole('button', { name: 'Preview example rules' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Editing E2E_Snap_Strategy' }),
  ).toContainText('v1.0.1');

  await page.goto(runDetailUrl);
  await expect(
    page.getByText('It is now at v1.0.1. This run used v1.0.0, shown below.'),
  ).toBeVisible();
  await expect(page.getByText('LONG when RSI(14) is below 30')).toBeVisible();
  await expect(page.getByText('LONG when MA(20) crosses above MA(50)')).toHaveCount(0);

  await page.goto('/library');
  await page.getByRole('button', { name: 'Details for E2E_Snap_Strategy', exact: true }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirmDialog = page.getByRole('dialog', { name: 'Delete strategy?' });
  await confirmDialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'E2E_Snap_Strategy', exact: true })).toHaveCount(0);

  await page.goto(runDetailUrl);
  await expect(
    page.getByText(
      'E2E_Snap_Strategy is no longer in your library. The settings and rules below are the copy this run used.',
    ),
  ).toBeVisible();
  await expect(page.getByText('E2E_Snap_Strategy · v1.0.0')).toBeVisible();
  await expect(page.getByText('LONG when RSI(14) is below 30')).toBeVisible();
});

test('Sign-out guards: isolate drafts per account, recover drafts after session expiry, warn on running backtest, and clear drafts on Sign out', async ({
  page,
  request,
}) => {
  const userA = await signInNewUser(page);
  const userAId = await currentUserId(page);
  const strategyDraftKey = `cf.draftStrategy:${userAId}`;
  const compositeDraftKey = `cf.draftComposite:${userAId}`;

  await page.goto('/strategy');
  await page
    .getByLabel('Describe your trading strategy')
    .fill('LONG when RSI(14) is below 25. Stop loss 2%.');
  await expect
    .poll(() => page.evaluate((key) => window.localStorage.getItem(key) !== null, strategyDraftKey))
    .toBe(true);

  await page.goto('/composite');
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate((key) => window.localStorage.getItem(key) !== null, compositeDraftKey),
    )
    .toBe(true);

  await query('DELETE FROM session WHERE user_id = $1', [userAId]);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Sign in to open Composite builder' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      ([sKey, cKey]) =>
        window.localStorage.getItem(sKey) !== null && window.localStorage.getItem(cKey) !== null,
      [strategyDraftKey, compositeDraftKey] as const,
    ),
  ).toBe(true);

  const userB = await signInNewUser(page);
  await page.goto('/strategy');
  await expect(page.getByText(/Restored your unsaved changes from/)).toHaveCount(0);
  await page.goto('/composite');
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toHaveCount(0);

  await openAccountMenuAndClickSignOut(page, userB.email);
  await expect(page).toHaveURL(/\/$/);
  expect(
    await page.evaluate(
      ([sKey, cKey]) =>
        window.localStorage.getItem(sKey) !== null && window.localStorage.getItem(cKey) !== null,
      [strategyDraftKey, compositeDraftKey] as const,
    ),
  ).toBe(true);

  await resetRateLimits();
  await page.goto('/sign-in');
  await submitSignIn(page, userA);
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.goto('/strategy');
  await expect(page.getByText(/Restored your unsaved changes from/)).toBeVisible();
  await page.goto('/composite');
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();

  await holdCandleStub(request);
  await page.goto('/backtest');
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect.poll(async () => (await readCandleStubState(request)).heldCount).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: /Open running backtest/ })).toBeVisible();

  await openAccountMenuAndClickSignOut(page, userA.email);
  const warningDialog = page.getByRole('dialog', { name: 'A backtest is still running' });
  await expect(warningDialog).toBeVisible();
  await warningDialog.getByRole('button', { name: 'Stay signed in', exact: true }).click();
  await expect(warningDialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/backtest/);

  await openAccountMenuAndClickSignOut(page, userA.email);
  await expect(warningDialog).toBeVisible();
  await warningDialog.getByRole('button', { name: 'Sign out anyway', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  expect(
    await page.evaluate(
      ([sKey, cKey]) => ({
        strategy: window.localStorage.getItem(sKey),
        composite: window.localStorage.getItem(cKey),
      }),
      [strategyDraftKey, compositeDraftKey] as const,
    ),
  ).toEqual({ strategy: null, composite: null });

  await releaseCandleStub(request);
  await expect
    .poll(async () => {
      const rows = await query<{ status: string }>(
        'SELECT status FROM backtest_runs WHERE user_id = $1 ORDER BY started_at DESC LIMIT 1',
        [userAId],
      );
      return rows[0]?.status ?? null;
    })
    .toBe('completed');

  await resetRateLimits();
  await page.goto('/sign-in');
  await submitSignIn(page, userA);
  await expect(page).not.toHaveURL(/\/sign-in/);
  await page.goto('/strategy');
  await expect(page.getByText(/Restored your unsaved changes from/)).toHaveCount(0);
  await page.goto('/composite');
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toHaveCount(0);
});
