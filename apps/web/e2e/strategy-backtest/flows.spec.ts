import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Checks the Strategy Engine, Strategy Library, and Backtest screens through the development MSW
// worker, the same way apps/web/e2e/market-data/msw-smoke.spec.ts does. Only the auth session uses
// an HTTP double. Run with `playwright.strategy-backtest.config.ts` (`msw` project, port 5186).
// Expected values come from the Phase 1 task files in
// docs/build/feat/strategy-backtest/implementation/plan/.
// The suggested name, the run title and meta, the finish toast, and the trade pages
// (1–10 of 178, page 18) come from the prototype screens in docs/design/prototype/screens/.
// The number in the suggested name follows the Duplicate naming rule in Library.dc.html; the
// plan README records this as an agent decision.
// The assertions read the preview row headers, the library list and drawer, and the Backtest form,
// run card, results, and run detail that those handlers drive.
// Mutants run on 2026-11-28 made these tests fail: a preview that leaves the Name field empty
// (test 1), an App Header without the finish notice (test 3), and page buttons that show only the
// current page (test 3).
// The composite lifecycle cases come from the Task 12 file in the same plan folder. Eleven of them
// failed before the save, edit, and draft code. The edit-context case already passed because Task
// 11 built the vote controls. Doubles in these cases have their own evidence: test 1 expects the
// write counter to show one POST and then one PATCH; a wrong path in the save-failure stub makes
// that case fail; the list-load stub in the stored-draft case must show its 500 message; and a full
// page load resets the MSW library, so the second-name case moves with pushState and popstate in
// the same document. The full-load version failed with the first name again.
// The Task 13 handoff cases capture the create-backtest payload because the MSW worker answers the
// request. A mutant that shortened the majority rule text made the current-settings case fail on
// that captured payload, so the capture can see a wrong request body.
// Draft isolation also follows Discovery.dc.html constructor and componentDidUpdate. The unchanged
// context case failed when draft sync removed another edit context. The Duplicate action follows
// Library.dc.html and the copy-drawer rule in docs/UCs/strategy-engine.md (SL-21). A gate holds
// navigation at the auth boundary. It exposed the original Edit href under the copy name.
// Saving another context follows the proposed draft-preservation rule in docs/UCs/strategy-engine.md
// (SE-91). The first-selection weight follows the plan's Phase 1b Decisions. Before the fixes,
// saving the new default removed the edit draft, and MA first selected in Edit had weight 0.40.

async function stubSession(context: BrowserContext): Promise<void> {
  await context.route('**/api/auth/get-session', (route) =>
    route.fulfill({
      json: {
        session: {
          id: 'strategy-session',
          userId: 'strategy-user',
          expiresAt: '2099-01-01T00:00:00Z',
          token: 'test',
        },
        user: {
          id: 'strategy-user',
          name: 'Strategy Reader',
          email: 'strategy@example.test',
          emailVerified: true,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      },
    }),
  );
}

async function openMocked(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function reloadMocked(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Moves to another path in the same document, so the mock worker keeps its library state. */
async function navigateMocked(page: Page, path: string): Promise<void> {
  await page.evaluate((nextPath) => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

/** Counts composite writes from the page, because the MSW worker answers those requests. */
async function countCompositeWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('compositeWrites', '0');
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;

      if (path.startsWith('/api/composites') && method !== 'GET') {
        const count = Number(sessionStorage.getItem('compositeWrites') ?? '0');

        sessionStorage.setItem('compositeWrites', String(count + 1));
      }

      return originalFetch(input, init);
    };
  });
}

/** Records each create-backtest payload from the page, because the MSW worker answers the request. */
async function captureBacktestRequests(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('backtestRequests', '[]');
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;

      if (path === '/api/backtests' && method === 'POST') {
        const requests = JSON.parse(
          sessionStorage.getItem('backtestRequests') ?? '[]',
        ) as unknown[];

        requests.push(typeof init?.body === 'string' ? JSON.parse(init.body) : null);
        sessionStorage.setItem('backtestRequests', JSON.stringify(requests));
      }

      return originalFetch(input, init);
    };
  });
}

async function readBacktestRequests(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () => JSON.parse(sessionStorage.getItem('backtestRequests') ?? '[]') as unknown[],
  );
}

/**
 * The dev worker advances a running backtest by 35 points on every read of the run list, the
 * active run, and any run detail. Three reads finish a run before a person can see it. This gate
 * holds the watched-run detail and the later list and active polls, so the test can check the
 * running card and the AppHeader chip, and the conflict dialog can stay open until the cancel
 * request. The cancel response releases the held reads.
 */
async function holdNextRunDetail(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let armed = false;
    let newRunId: string | null = null;
    let holdPolls = false;
    let passReads = 0;
    let gate: Promise<void> | null = null;
    let releaseGate: (() => void) | null = null;
    const originalFetch = window.fetch.bind(window);

    function openGate(): void {
      gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
    }

    function release(): void {
      releaseGate?.();
      releaseGate = null;
      gate = null;
      holdPolls = false;
    }

    window.addEventListener('arm-run-detail-gate', () => {
      armed = true;
    });
    window.addEventListener('hold-run-polls', () => {
      if (gate === null) {
        holdPolls = true;
        openGate();
      }
    });
    window.addEventListener('release-run-detail-gate', release);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;
      const readsDetail = method === 'GET' && /^\/api\/backtests\/R-\d+$/.test(path);
      const readsList = method === 'GET' && path === '/api/backtests';
      const readsActive = method === 'GET' && path === '/api/backtests/active';
      const holdsDetail = readsDetail && newRunId !== null && path === `/api/backtests/${newRunId}`;
      const holdsPoll = holdPolls && (readsList || readsActive);

      if (gate !== null && (holdsDetail || holdsPoll)) {
        await gate;
      }

      const response = await originalFetch(input, init);

      if (passReads > 0 && (readsList || readsActive)) {
        passReads -= 1;

        if (passReads === 0) holdPolls = true;
      }

      if (armed && method === 'POST' && path === '/api/backtests' && response.ok) {
        const body: unknown = await response.clone().json();

        if (
          typeof body === 'object' &&
          body !== null &&
          'id' in body &&
          typeof body.id === 'string'
        ) {
          newRunId = body.id;
          armed = false;
          passReads = 2;
          openGate();
        }
      }

      if (method === 'POST' && path.endsWith('/cancel') && response.ok) release();

      return response;
    };
  });
}

test('restores a draft, previews rules, and hands a saved strategy to Backtest', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/strategy');

  const prompt = page.getByLabel('Describe your trading strategy');

  await prompt.fill(
    'LONG when RSI(14) is below 30 and price closes under the lower Bollinger Band.',
  );

  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByText(/Restored your unsaved changes from/)).toBeVisible();
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.getByText(/Restored your unsaved changes from/)).toHaveCount(0);

  await prompt.fill(
    'LONG when RSI(14) is below 30 and price closes under the lower Bollinger Band.',
  );
  await page.getByRole('button', { name: 'Analyze strategy' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Short', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Remove short rule' }).click();
  await expect(page.getByRole('rowheader', { name: 'Short', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('rowheader', { name: 'Short', exact: true })).toBeVisible();

  // The preview suggests the prototype name; the library already has it, so a number is added.
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('RSI_BB_LB_LONG_SL2_TP4 2');
  await expect(page.getByRole('button', { name: 'Remove tag Mean Reversion' })).toBeVisible();
  await expect(page.getByText(/This preview includes a SHORT rule\./)).toHaveCount(1);
  await page.getByLabel('Name', { exact: true }).fill('E2E_RSI_Trend');
  await page.getByRole('button', { name: 'Save strategy' }).click();
  await page.getByRole('button', { name: 'Backtest it' }).click();

  await expect(page).toHaveURL(/\/backtest\?strategy=/);
  await expect(page.getByText(/Loaded E2E_RSI_Trend from Strategy Engine/)).toBeVisible();
});

test('filters, searches, renames, duplicates, deletes, and undoes a library item', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/library');

  const nav = page.getByRole('navigation', { name: 'Main' });

  await expect(nav.getByRole('link', { name: 'Strategy Engine' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.getByRole('button', { name: /^Composites/ }).click();
  await expect(page.getByRole('button', { name: 'MA + RSI + S/R', exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'RSI_BB_LB_LONG_SL2_TP4', exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByLabel('Search the library').fill('MACD');
  await expect(
    page.getByRole('button', { name: 'MACD_Cross_TrendFollow', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Details for MACD_Cross_TrendFollow' }).click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Name', { exact: true }).fill('MACD_Cross_V2');
  await page.getByLabel('Name', { exact: true }).press('Enter');
  await expect(drawer.getByRole('heading', { name: 'MACD_Cross_V2' })).toBeVisible();
  await expect(drawer.getByText('1.2.1', { exact: true })).toBeVisible();

  await drawer.getByRole('button', { name: 'Duplicate' }).click();
  await expect(drawer.getByRole('textbox')).toHaveValue('MACD_Cross_V2 (copy)');
  await expect(drawer.getByText('1.0.0', { exact: true })).toBeVisible();

  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete strategy?' });

  await expect(confirm.getByText('MACD_Cross_V2 (copy)', { exact: true })).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Deleted MACD_Cross_V2 (copy).')).toBeVisible();
  await expect(page.getByRole('button', { name: 'MACD_Cross_V2 (copy)', exact: true })).toHaveCount(
    0,
  );

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(
    page.getByRole('button', { name: 'MACD_Cross_V2 (copy)', exact: true }),
  ).toBeVisible();
});

test('validates, handles an active-run conflict, pages trades, fails a short history, and shows drift', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await holdNextRunDetail(page);
  await openMocked(page, '/backtest');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Backtest', exact: true }),
  ).toBeVisible();

  await page.getByLabel('To', { exact: true }).fill('2025-04-01');
  await page.getByLabel('Capital (USD)').fill('0');
  await page.getByRole('button', { name: 'Run backtest' }).click();
  await expect(page.getByText('Fix 2 field(s) above to run the backtest.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run backtest' })).toBeDisabled();

  await page.getByLabel('To', { exact: true }).fill('2025-05-15');
  await page.getByLabel('Capital (USD)').fill('100');
  await expect(page.getByRole('button', { name: 'Run backtest' })).toBeEnabled();

  await page.evaluate(() => {
    window.dispatchEvent(new Event('arm-run-detail-gate'));
  });
  await page.getByRole('button', { name: 'Run backtest' }).click();

  await expect(page.getByText('Running', { exact: true })).toBeVisible();
  const runningChip = page.getByRole('link', { name: /Open running backtest/ });

  await expect(runningChip).toContainText('Backtest');

  await page.evaluate(() => {
    window.dispatchEvent(new Event('release-run-detail-gate'));
  });
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();

  // A run started from the form is finished by the reads that follow it, so this test starts the
  // run that the conflict dialog reports through the same API the form uses.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('hold-run-polls'));
  });
  const hiddenStatus = await page.evaluate(async () => {
    const response = await fetch('/api/backtests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pair: 'BTCUSDT',
        timeframe: '5m',
        from: '2025-05-01',
        to: '2025-05-15',
        capitalUsd: 100,
        strategyName: 'MA Crossover',
        strategyId: null,
        feePercent: 0.08,
        slippageBps: 5,
      }),
    });

    return response.status;
  });

  expect(hiddenStatus).toBe(201);

  await page.getByRole('button', { name: 'Run backtest' }).click();
  await expect(page.getByRole('dialog', { name: 'A backtest is already running' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel it and run the new one' }).click();

  await expect(page.getByText(/Backtest R-\d+ started/)).toBeVisible();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await expect(page.getByText(/Backtest R-\d+ finished: \+8\.42%/)).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'MA Crossover · BTCUSDT 5m · 01 May 2025 – 15 May 2025' }),
  ).toBeVisible();
  await expect(page.getByText(/Latest completed run R-\d+ · Capital 100 USD/)).toBeVisible();

  await expect(page.locator('.tv-lightweight-charts').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /TradingView/ }).first()).toBeVisible();
  await expect(page.getByText('1–10 of 178')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Page 18' })).toBeVisible();
  await page.getByLabel('Rows per page').selectOption('25');
  await expect(page.getByText('1–25 of 178')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  await page.getByRole('button', { name: 'Page 8' }).click();
  await expect(page.getByText('176–178 of 178')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  await page.getByRole('tab', { name: /^Runs/ }).click();
  const runs = page.getByRole('region', { name: 'Runs' });

  await expect(
    runs.getByRole('listitem').filter({ hasText: 'MA Crossover' }).filter({ hasText: 'Cancelled' }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Set up & run' }).click();

  await page.getByLabel('Pair', { exact: true }).selectOption('SOLUSDT');
  await page.getByLabel('From', { exact: true }).fill('2019-06-01');
  await page.getByRole('button', { name: 'Run backtest' }).click();
  await expect(page.getByText('Failed', { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByText(/11 Aug 2020/)).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Strategy Engine' })
    .click();
  await page.getByRole('link', { name: /Strategy library/ }).click();
  await page.getByRole('button', { name: 'Details for RSI_BB_LB_LONG_SL2_TP4' }).click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete strategy?' });

  await expect(confirm.getByText('RSI_BB_LB_LONG_SL2_TP4', { exact: true })).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'RSI_BB_LB_LONG_SL2_TP4' })).toHaveCount(0);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Backtest' })
    .click();
  await page.getByRole('tab', { name: /^Runs/ }).click();
  const failedRun = page
    .getByRole('region', { name: 'Runs' })
    .getByRole('listitem')
    .filter({ hasText: 'RSI_BB_LB_LONG_SL2_TP4' })
    .filter({ hasText: 'Failed' });

  await failedRun.getByRole('button', { name: /^Open run/ }).click();

  await expect(page).toHaveURL(/[?&]run=/);
  await expect(page.getByText(/is no longer in your library/)).toBeVisible();
  await expect(
    page.getByText(
      'LONG when RSI(14) is below 30 and the close is under the lower Bollinger Band (20, 2)',
    ),
  ).toBeVisible();
});

test('composite saves the default selection twice and updates the same item', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await countCompositeWrites(page);
  await openMocked(page, '/composite');

  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI + S/R 2 saved to your library.')).toBeVisible();
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    1,
  );

  const editBanner = page.getByRole('status').filter({ hasText: 'Editing MA + RSI + S/R 2' });

  await expect(editBanner).toContainText('v1.0.0');

  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R 2 (v1.0.1).')).toBeVisible();
  await expect(editBanner).toContainText('v1.0.1');
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    2,
  );

  await page.getByRole('link', { name: 'Strategy library' }).click();
  await page.getByRole('button', { name: /^Composites/ }).click();
  await expect(page.getByRole('button', { name: 'MA + RSI + S/R 2', exact: true })).toBeVisible();
});

test('composite adds a number to a second new name', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/composite');

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI saved to your library.')).toBeVisible();

  await navigateMocked(page, '/composite');
  await expect(page.getByRole('button', { name: 'Save composite', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI 2 saved to your library.')).toBeVisible();
});

test('composite edit keeps its id and name and increments the patch version', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  const editBanner = page.getByRole('status').filter({ hasText: 'Editing MA + RSI + S/R' });

  await expect(editBanner).toContainText('v1.0.0');
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Weighted', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();

  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.1).')).toBeVisible();
  await expect(page).toHaveURL(/[?&]edit=cp-ma-rsi-sr/);
  await expect(editBanner).toContainText('v1.0.1');
});

test('composite dirty stop edit keeps the values when editing continues', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Stop editing', exact: true }).click();

  const dialog = page.getByRole('alertdialog', {
    name: 'Discard changes to MA + RSI + S/R?',
  });

  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^MA/ })).toBeChecked();

  await page.getByRole('button', { name: 'Stop editing', exact: true }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();
});

test('composite discard changes opens the library and keeps the saved item', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Stop editing', exact: true }).click();

  const dialog = page.getByRole('alertdialog', {
    name: 'Discard changes to MA + RSI + S/R?',
  });

  await dialog.getByRole('button', { name: 'Discard changes', exact: true }).click();

  await expect(page).toHaveURL(/\/library$/);
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R' }).click();
  const drawer = page.getByRole('dialog');

  await expect(drawer.getByText('Support / Resistance', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('heading', { name: /Building blocks/ })).toContainText(
    'Weighted vote',
  );
});

test('composite recovers a changed method and keeps it after a reload', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite');

  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await reloadMocked(page);

  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('composite discards a recovered draft and restores the saved baseline', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('checkbox', { name: /^Support/ }).uncheck();
  await reloadMocked(page);

  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();

  await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
  await expect(page.getByText('Draft discarded.')).toBeVisible();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();

  await reloadMocked(page);
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
});

test('composite rejects a weighted zero total and sends no write', async ({ page, context }) => {
  await stubSession(context);
  await countCompositeWrites(page);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: /^Adjust weights/ }).click();

  for (const block of ['MA', 'RSI', 'Support / Resistance']) {
    const slider = page.getByRole('slider', { name: `Weight for ${block}`, exact: true });

    await slider.focus();
    await slider.press('Home');
    await expect(slider).toHaveValue('0');
  }

  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Weighted vote needs a weight above zero.')).toBeVisible();
  await expect(page.getByText('Editing MA + RSI + S/R')).toBeVisible();
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    0,
  );
});

test('composite keeps the selection and draft when the save fails', async ({ page, context }) => {
  await stubSession(context);
  await page.addInitScript(() => {
    let failed = false;
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;

      if (!failed && method === 'PATCH' && path === '/api/composites/cp-ma-rsi-sr') {
        failed = true;

        return new Response(
          JSON.stringify({
            error: { code: 'INTERNAL_ERROR', message: 'The composite could not be saved.' },
          }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        );
      }

      return originalFetch(input, init);
    };
  });
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();

  await expect(page.getByText('The composite could not be saved.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();
  await expect(page.getByText('Editing MA + RSI + S/R')).toBeVisible();

  await reloadMocked(page);
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).not.toBeChecked();
});

test('composite keeps a stored draft when the edit target fails to load', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.addInitScript(() => {
    localStorage.setItem(
      'cf.draftComposite:strategy-user',
      JSON.stringify({
        editId: 'cp-ma-rsi-sr',
        blocks: ['MA', 'RSI'],
        voteMethod: 'majority',
        weights: [0.4, 0.3],
        savedAt: '10:42',
      }),
    );
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;

      if (
        method === 'GET' &&
        path === '/api/strategies' &&
        sessionStorage.getItem('allowStrategies') === null
      ) {
        return new Response(
          JSON.stringify({
            error: { code: 'INTERNAL_ERROR', message: 'The library could not be loaded.' },
          }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        );
      }

      return originalFetch(input, init);
    };
  });
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await expect(page.getByText('The library could not be loaded.')).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem('cf.draftComposite:strategy-user') !== null),
  ).toBe(true);

  await page.evaluate(() => {
    sessionStorage.setItem('allowStrategies', '1');
  });
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('composite shows an error for an unknown edit id and sends no write', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await countCompositeWrites(page);
  await openMocked(page, '/composite?edit=missing-composite');

  await expect(page.getByText('That composite is no longer in your library.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save composite', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    0,
  );
});

test('composite rejects an edit id that is not a composite', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=st-macd');

  await expect(page.getByText('That library item is not a composite.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save composite', exact: true })).toBeDisabled();
});

test('composite draft from another edit context is ignored', async ({ page, context }) => {
  await stubSession(context);
  await page.addInitScript(() => {
    localStorage.setItem(
      'cf.draftComposite:strategy-user',
      JSON.stringify({
        editId: 'cp-other',
        blocks: ['MA', 'RSI'],
        voteMethod: 'majority',
        weights: [0.4, 0.3],
        savedAt: '10:42',
      }),
    );
  });
  await openMocked(page, '/composite');
  await expect(page.getByRole('button', { name: 'Weighted', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Discard draft', exact: true })).toHaveCount(0);
});

test('composite creation is reachable from Library', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/library');
  await page.getByRole('link', { name: 'New composite', exact: true }).click();
  await expect(page).toHaveURL(/\/composite$/);
  await expect(page.getByRole('heading', { name: 'Composite builder', exact: true })).toBeVisible();
});

test('composite keeps an edit draft while another context stays unchanged', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('link', { name: 'New composite', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Weighted', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page
    .getByRole('listitem')
    .filter({ hasText: 'MA + RSI + S/R' })
    .getByRole('link', { name: 'Edit', exact: true })
    .click();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('composite save keeps a draft from another edit context', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('link', { name: 'New composite', exact: true }).click();
  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI + S/R 2 saved to your library.')).toBeVisible();
  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  await page.getByRole('link', { name: 'Edit in Composite builder', exact: true }).click();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('composite first MA selection in an edit context starts at 0.30', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');
  await page.getByRole('button', { name: 'RSI + Bollinger', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.1).')).toBeVisible();
  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  await page.getByRole('link', { name: 'Edit in Composite builder', exact: true }).click();
  await page.getByRole('checkbox', { name: /^MA/ }).check();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  await expect(page.getByRole('slider', { name: 'Weight for MA', exact: true })).toHaveValue('0.3');
});

test('composite duplicate actions target the copy during navigation', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/library');
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  let releaseNavigation: () => void = () => undefined;
  const navigationGate = new Promise<void>((resolve) => {
    releaseNavigation = resolve;
  });

  await page.route('**/api/auth/get-session', async (route) => {
    await navigationGate;
    await route.fallback();
  });

  try {
    const drawer = page.getByRole('dialog');

    await drawer.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(drawer.getByRole('textbox')).toHaveValue('MA + RSI + S/R (copy)');
    expect(
      await drawer
        .getByRole('link', { name: 'Edit in Composite builder', exact: true })
        .getAttribute('href'),
    ).toMatch(/^\/composite\?edit=cp-mock-\d+$/);
    expect(
      await drawer.getByRole('link', { name: 'Backtest', exact: true }).getAttribute('href'),
    ).toMatch(/^\/backtest\?strategy=cp-mock-\d+$/);
  } finally {
    releaseNavigation();
  }
});

test('composite row edit opens the builder with the saved values', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  const ma = page.getByRole('slider', { name: 'Weight for MA', exact: true });

  await ma.focus();
  await ma.press('Home');

  for (let step = 0; step < 10; step += 1) await ma.press('ArrowRight');
  await expect(ma).toHaveValue('0.5');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.1).')).toBeVisible();
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.2).')).toBeVisible();

  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('button', { name: /^Composites/ }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'MA + RSI + S/R' });

  await row.getByRole('link', { name: 'Edit', exact: true }).click();

  await expect(page).toHaveURL(/\/composite\?edit=cp-ma-rsi-sr$/);
  await expect(
    page.getByRole('status').filter({ hasText: 'Editing MA + RSI + S/R' }),
  ).toContainText('v1.0.2');
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Weighted', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Adjust weights/ })).toHaveText(
    'Adjust weights (0.45 / 0.27 / 0.27)',
  );
});

test('composite drawer edit opens the same builder route', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/library');

  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('link', { name: 'Edit in Composite builder', exact: true }).click();

  await expect(page).toHaveURL(/\/composite\?edit=cp-ma-rsi-sr$/);
  await expect(
    page.getByRole('status').filter({ hasText: 'Editing MA + RSI + S/R' }),
  ).toBeVisible();
});

test('composite new settings hand off to Backtest without creating an item', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await countCompositeWrites(page);
  await openMocked(page, '/composite');

  await page.getByRole('button', { name: 'MA + RSI', exact: true }).click();
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('button', { name: 'Backtest now', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest$/);
  await expect(
    page.getByText('Loaded MA + RSI from the Composite builder (current settings).'),
  ).toBeVisible();
  const strategy = page.getByLabel('Strategy', { exact: true });

  await expect(strategy).toHaveValue('unsaved');
  await expect(strategy.locator('option:checked')).toHaveText('MA + RSI (unsaved)');
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    0,
  );
});

test('composite current settings send no strategy id and the majority rules', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await captureBacktestRequests(page);
  await countCompositeWrites(page);
  await openMocked(page, '/library');

  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Edited composite');
  await page.getByLabel('Name', { exact: true }).press('Enter');
  await expect(drawer.getByRole('heading', { name: 'Edited composite' })).toBeVisible();
  await drawer.getByRole('link', { name: 'Edit in Composite builder', exact: true }).click();

  await expect(page).toHaveURL(/\/composite\?edit=cp-ma-rsi-sr$/);
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('button', { name: 'Backtest now', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest$/);
  await expect(
    page.getByText('Loaded Edited composite from the Composite builder (current settings).'),
  ).toBeVisible();
  const strategy = page.getByLabel('Strategy', { exact: true });

  await expect(strategy).toHaveValue('unsaved');
  await expect(strategy.locator('option:checked')).toHaveText('Edited composite (unsaved)');
  expect(await page.evaluate(() => Number(sessionStorage.getItem('compositeWrites') ?? '0'))).toBe(
    0,
  );

  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect(page.getByText(/Backtest R-\d+ started/)).toBeVisible();

  const requests = await readBacktestRequests(page);

  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    strategyId: null,
    strategyName: 'Edited composite',
    unsavedRules: [
      'MA, RSI and Support / Resistance each vote BUY, SELL or HOLD on every candle',
      'Majority vote decides the signal; ties hold',
    ],
  });

  await page.goBack();
  await expect(page.getByText(/Restored your unsaved composite changes from/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('composite weighted current settings normalize the handoff rules', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await captureBacktestRequests(page);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  const ma = page.getByRole('slider', { name: 'Weight for MA', exact: true });

  await ma.focus();
  await ma.press('End');
  const rsi = page.getByRole('slider', { name: 'Weight for RSI', exact: true });

  await rsi.focus();
  await rsi.press('End');
  const support = page.getByRole('slider', {
    name: 'Weight for Support / Resistance',
    exact: true,
  });

  await support.focus();
  await support.press('Home');

  for (let step = 0; step < 10; step += 1) await support.press('ArrowRight');
  await expect(ma).toHaveValue('1');
  await expect(rsi).toHaveValue('1');
  await expect(support).toHaveValue('0.5');

  await page.getByRole('button', { name: 'Backtest now', exact: true }).click();
  await expect(page).toHaveURL(/\/backtest$/);
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect(page.getByText(/Backtest R-\d+ started/)).toBeVisible();

  const requests = await readBacktestRequests(page);

  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    strategyId: null,
    strategyName: 'MA + RSI + S/R',
    unsavedRules: [
      'MA, RSI and Support / Resistance each vote BUY, SELL or HOLD on every candle',
      'Weighted vote (0.40 / 0.40 / 0.20) decides the signal',
    ],
  });
});

test('composite saved toast hands the returned item id to Backtest', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/composite');

  await page.getByRole('button', { name: 'Save composite', exact: true }).click();
  await expect(page.getByText('Composite MA + RSI + S/R 2 saved to your library.')).toBeVisible();
  await page.getByRole('button', { name: 'Backtest it', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest\?strategy=cp-mock-\d+$/);
  const routeState = await page.evaluate(
    () => (window.history.state as { usr?: { from?: string } } | null)?.usr ?? null,
  );

  expect(routeState).toMatchObject({ from: 'your library' });
  await expect(page.getByText('Loaded MA + RSI + S/R 2 from your library.')).toBeVisible();
  await expect(page.getByLabel('Strategy', { exact: true }).locator('option:checked')).toHaveText(
    'MA + RSI + S/R 2 · composite',
  );
});

test('composite Backtest now rejects one block and a zero weighted total', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('checkbox', { name: /^RSI/ }).uncheck();
  await page.getByRole('checkbox', { name: /^Support/ }).uncheck();
  await page.getByRole('button', { name: 'Backtest now', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText(/building blocks/i);
  await expect(page).toHaveURL(/\/composite\?edit=cp-ma-rsi-sr$/);

  await page.getByRole('button', { name: 'MA + RSI + S/R', exact: true }).click();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();

  for (const block of ['MA', 'RSI', 'Support / Resistance']) {
    const slider = page.getByRole('slider', { name: `Weight for ${block}`, exact: true });

    await slider.focus();
    await slider.press('Home');
    await expect(slider).toHaveValue('0');
  }
  await page.getByRole('button', { name: 'Backtest now', exact: true }).click();

  await expect(page.getByText('Weighted vote needs a weight above zero.')).toBeVisible();
  await expect(page).toHaveURL(/\/composite\?edit=cp-ma-rsi-sr$/);
});

test('composite duplicate edit changes the copy and keeps the original', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite?edit=cp-ma-rsi-sr');

  await page.getByRole('button', { name: /^Adjust weights/ }).click();
  const ma = page.getByRole('slider', { name: 'Weight for MA', exact: true });

  await ma.focus();
  await ma.press('Home');

  for (let step = 0; step < 10; step += 1) await ma.press('ArrowRight');
  await expect(ma).toHaveValue('0.5');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.1).')).toBeVisible();
  await page.getByRole('button', { name: 'Majority vote', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (v1.0.2).')).toBeVisible();

  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(drawer.getByRole('textbox')).toHaveValue('MA + RSI + S/R (copy)');
  const editCopy = drawer.getByRole('link', { name: 'Edit in Composite builder', exact: true });

  await expect(editCopy).toHaveAttribute('href', /^\/composite\?edit=cp-mock-\d+$/);
  await editCopy.click();

  await expect(page).toHaveURL(/\/composite\?edit=cp-mock-\d+$/);
  await expect(
    page.getByRole('status').filter({ hasText: 'Editing MA + RSI + S/R (copy)' }),
  ).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Support/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Majority vote', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Weighted', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Adjust weights/ })).toHaveText(
    'Adjust weights (0.45 / 0.27 / 0.27)',
  );

  await page.getByRole('checkbox', { name: /^Support/ }).uncheck();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Saved changes to MA + RSI + S/R (copy) (v1.0.1).')).toBeVisible();

  await page.getByRole('link', { name: 'Strategy library', exact: true }).click();
  await page.getByRole('button', { name: 'Details for MA + RSI + S/R', exact: true }).click();
  const originalDrawer = page.getByRole('dialog');

  await expect(originalDrawer.getByText('Support / Resistance', { exact: true })).toBeVisible();
  await expect(originalDrawer.getByRole('heading', { name: /Building blocks/ })).toContainText(
    'Majority vote',
  );
});

test('strategy engine switches input tabs with arrow keys', async ({ page, context }) => {
  await stubSession(context);
  await openMocked(page, '/strategy');

  const describeTab = page.getByRole('tab', { name: 'Describe it', exact: true });
  const linkTab = page.getByRole('tab', { name: 'Import from a link', exact: true });

  await describeTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(linkTab).toHaveAttribute('aria-selected', 'true');
  await expect(linkTab).toBeFocused();
  await expect(page.getByLabel('Link to a strategy write-up')).toBeVisible();

  await page.keyboard.press('ArrowLeft');
  await expect(describeTab).toHaveAttribute('aria-selected', 'true');
  await expect(describeTab).toBeFocused();
  await expect(page.getByLabel('Describe your trading strategy')).toBeVisible();
});

test('strategy engine groups review and save on desktop and prevents mobile JSON overflow', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMocked(page, '/strategy');

  const inputCard = page
    .getByRole('heading', { name: 'Strategy input' })
    .locator('..')
    .locator('..')
    .locator('..');
  const previewCard = page
    .getByRole('heading', { name: 'Strategy preview' })
    .locator('..')
    .locator('..')
    .locator('..');
  const saveCard = page
    .getByRole('heading', { name: 'Validation & actions' })
    .locator('..')
    .locator('..')
    .locator('..');

  const inputBox = await inputCard.boundingBox();
  const previewBox = await previewCard.boundingBox();
  const saveBox = await saveCard.boundingBox();

  expect(inputBox).not.toBeNull();
  expect(previewBox).not.toBeNull();
  expect(saveBox).not.toBeNull();
  expect(Math.abs((inputBox?.y ?? 0) - (previewBox?.y ?? 0))).toBeLessThanOrEqual(2);
  expect(Math.abs((previewBox?.x ?? 0) - (saveBox?.x ?? 0))).toBeLessThanOrEqual(2);
  expect(saveBox?.y ?? 0).toBeGreaterThan(previewBox?.y ?? 0);

  await page.setViewportSize({ width: 390, height: 844 });
  const longPrompt = 'Buy when RSI is below 30. Exit when RSI exceeds 70. Stop loss 2%. '.repeat(
    15,
  );

  await page.getByLabel('Describe your trading strategy').fill(longPrompt);
  await page.getByRole('button', { name: 'Analyze strategy' }).click();
  await expect(page.getByRole('rowheader', { name: 'Go long' })).toBeVisible();

  await page.getByRole('button', { name: 'Show checks', exact: true }).click();
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.locator('pre')).toBeVisible();

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

  const saveButtonBox = await page.getByRole('button', { name: 'Save strategy' }).boundingBox();

  expect(saveButtonBox).not.toBeNull();
  expect((saveButtonBox?.x ?? 0) + (saveButtonBox?.width ?? 0)).toBeLessThanOrEqual(390);
});

test('library drawer Escape restores focus and delete dialog wraps long names', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMocked(page, '/library');

  const itemButton = page.getByRole('button', { name: 'RSI_BB_LB_LONG_SL2_TP4', exact: true });

  await itemButton.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog');

  await expect(drawer).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(itemButton).toBeFocused();

  await page.keyboard.press('Tab');
  const nextFocusedText = await page.evaluate(
    () => document.activeElement?.textContent.trim() ?? '',
  );

  expect(nextFocusedText).not.toBe('Skip to main content');

  await itemButton.click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Rename', exact: true }).click();
  const longName = 'RSI_Bollinger_Bands_Long_Strategy_With_A_Detailed_Trading_Na';

  await page.getByLabel('Name', { exact: true }).fill(longName);
  await page.getByLabel('Name', { exact: true }).press('Enter');
  await expect(drawer.getByRole('heading', { name: longName })).toBeVisible();

  await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete strategy?' });
  const targetName = confirm.getByText(longName, { exact: true });

  await expect(targetName).toBeVisible();

  const dialogBox = await confirm.boundingBox();
  const nameBox = await targetName.boundingBox();
  const deleteBtnBox = await confirm
    .getByRole('button', { name: 'Delete', exact: true })
    .boundingBox();

  expect(dialogBox).not.toBeNull();
  expect(nameBox).not.toBeNull();
  expect(deleteBtnBox).not.toBeNull();
  expect((dialogBox?.x ?? 0) + (dialogBox?.width ?? 0)).toBeLessThanOrEqual(390);
  expect((nameBox?.x ?? 0) + (nameBox?.width ?? 0)).toBeLessThanOrEqual(
    (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0),
  );
  expect((deleteBtnBox?.x ?? 0) + (deleteBtnBox?.width ?? 0)).toBeLessThanOrEqual(
    (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0),
  );
});

test('composite builder uses two desktop columns and keeps mobile weights and actions readable', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await openMocked(page, '/composite');

  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);

    const blocksFieldset = page.locator('fieldset', { hasText: 'Building blocks' });
    const quickPicks = page.getByText('Quick picks', { exact: true });
    const saveButton = page.getByRole('button', { name: 'Save composite', exact: true });
    const backtestButton = page.getByRole('button', { name: 'Backtest now', exact: true });

    const blocksBox = await blocksFieldset.boundingBox();
    const quickPicksBox = await quickPicks.boundingBox();
    const saveBox = await saveButton.boundingBox();
    const backtestBox = await backtestButton.boundingBox();

    expect(blocksBox).not.toBeNull();
    expect(quickPicksBox).not.toBeNull();
    expect(saveBox).not.toBeNull();
    expect(backtestBox).not.toBeNull();

    // Two-column layout: configuration sits to the right of Building blocks with aligned top edge.
    expect(quickPicksBox?.x ?? 0).toBeGreaterThan((blocksBox?.x ?? 0) + (blocksBox?.width ?? 0));
    expect(Math.abs((quickPicksBox?.y ?? 0) - (blocksBox?.y ?? 0))).toBeLessThanOrEqual(12);

    // Primary actions sit within the first viewport in default state.
    expect((saveBox?.y ?? 0) + (saveBox?.height ?? 0)).toBeLessThanOrEqual(viewport.height);
    expect((backtestBox?.y ?? 0) + (backtestBox?.height ?? 0)).toBeLessThanOrEqual(viewport.height);

    // All six block rows remain visible.
    await expect(blocksFieldset.locator('label')).toHaveCount(6);
  }

  await page.setViewportSize({ width: 390, height: 844 });

  const saveMobileBox = await page
    .getByRole('button', { name: 'Save composite', exact: true })
    .boundingBox();
  const backtestMobileBox = await page
    .getByRole('button', { name: 'Backtest now', exact: true })
    .boundingBox();

  expect(saveMobileBox).not.toBeNull();
  expect(backtestMobileBox).not.toBeNull();
  expect(saveMobileBox?.height ?? 0).toBeGreaterThanOrEqual(38);
  expect(backtestMobileBox?.height ?? 0).toBeGreaterThanOrEqual(38);
  expect((saveMobileBox?.x ?? 0) + (saveMobileBox?.width ?? 0)).toBeLessThanOrEqual(390);
  expect((backtestMobileBox?.x ?? 0) + (backtestMobileBox?.width ?? 0)).toBeLessThanOrEqual(390);

  // Select all four supported blocks and expand weights on mobile.
  await page.getByRole('checkbox', { name: /^Bollinger Bands/ }).check();
  await page.getByRole('button', { name: /^Adjust weights/ }).click();

  const weightsContainer = page.locator('#composite-weights');

  await expect(weightsContainer).toBeVisible();
  const weightRows = weightsContainer.locator('li');

  await expect(weightRows).toHaveCount(4);

  const mobileMetrics = await page.evaluate(() => {
    const weights = document.getElementById('composite-weights');

    return {
      docOverflow: document.documentElement.scrollWidth > window.innerWidth,
      weightsOverflow: weights !== null ? weights.scrollWidth > weights.clientWidth : true,
    };
  });

  expect(mobileMetrics.docOverflow).toBe(false);
  expect(mobileMetrics.weightsOverflow).toBe(false);

  for (const block of ['MA', 'RSI', 'Bollinger Bands', 'Support / Resistance']) {
    const slider = page.getByRole('slider', { name: `Weight for ${block}`, exact: true });
    const row = weightsContainer.locator('li').filter({ has: slider });
    const output = row.locator('output');
    const sliderBox = await slider.boundingBox();
    const outputBox = await output.boundingBox();

    expect(sliderBox).not.toBeNull();
    expect(outputBox).not.toBeNull();
    expect((sliderBox?.x ?? 0) + (sliderBox?.width ?? 0)).toBeLessThanOrEqual(390);
    expect((outputBox?.x ?? 0) + (outputBox?.width ?? 0)).toBeLessThanOrEqual(390);
  }
});

test('backtest keeps requested strategy context and shows retry on library 500', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(url, window.location.origin).pathname;

      if (
        method === 'GET' &&
        path === '/api/strategies' &&
        sessionStorage.getItem('allowStrategies') === null
      ) {
        return new Response(
          JSON.stringify({
            error: { code: 'INTERNAL_ERROR', message: 'The library could not be loaded.' },
          }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        );
      }

      return originalFetch(input, init);
    };
  });

  await openMocked(page, '/backtest?strategy=st-macd');

  await expect(page).toHaveURL(/\/backtest\?strategy=st-macd$/);
  await expect(page.getByText('Could not load your saved strategy')).toBeVisible();
  await expect(page.getByText('The library could not be loaded.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run backtest', exact: true })).toHaveCount(0);

  await page.evaluate(() => {
    sessionStorage.setItem('allowStrategies', '1');
  });
  await page.getByRole('button', { name: 'Retry', exact: true }).click();

  const strategySelect = page.getByLabel('Strategy', { exact: true });

  await expect(strategySelect).toHaveValue('library:st-macd');
  await expect(strategySelect.locator('option:checked')).toHaveText('MACD_Cross_TrendFollow');
  await expect(page.getByRole('button', { name: 'Run backtest', exact: true })).toBeEnabled();

  await page.evaluate(() => {
    sessionStorage.removeItem('allowStrategies');
  });
  await reloadMocked(page);
  await expect(page.getByText('Could not load your saved strategy')).toBeVisible();
  await page.getByRole('button', { name: 'Use another strategy', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest$/);
  await expect(page.getByLabel('Strategy', { exact: true })).toHaveValue('builtin');
  await expect(page.getByRole('button', { name: 'Run backtest', exact: true })).toBeEnabled();
});

test('backtest wraps long strategy names on mobile and places costs before charts and trades', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMocked(page, '/library');

  const longName = 'RSI_Bollinger_Bands_Long_Strategy_With_A_Detailed_Trading_Na';

  await page
    .getByRole('button', { name: 'Details for RSI_BB_LB_LONG_SL2_TP4', exact: true })
    .click();
  const drawer = page.getByRole('dialog');

  await drawer.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill(longName);
  await page.getByLabel('Name', { exact: true }).press('Enter');
  await expect(drawer.getByRole('heading', { name: longName })).toBeVisible();
  await drawer.getByRole('link', { name: 'Backtest', exact: true }).click();

  await expect(page).toHaveURL(/\/backtest\?strategy=st-rsi-bb$/);
  await expect(page.getByText(new RegExp(`Loaded ${longName}`))).toBeVisible();

  const assertNoOverflow = async (): Promise<void> => {
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  };

  await assertNoOverflow();

  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await assertNoOverflow();

  // Cost breakdown and assumptions sit between summary and charts/trades.
  const summaryBox = await page.locator('#backtest-summary-heading').boundingBox();
  const costsBox = await page.locator('#backtest-costs-heading').boundingBox();
  const assumptionsBox = await page.locator('#backtest-assumptions-heading').boundingBox();
  const equityBox = await page.locator('#backtest-equity-heading').boundingBox();
  const priceBox = await page.locator('#backtest-price-heading').boundingBox();
  const tradesBox = await page.locator('#backtest-trades-heading').boundingBox();

  expect(summaryBox).not.toBeNull();
  expect(costsBox).not.toBeNull();
  expect(assumptionsBox).not.toBeNull();
  expect(equityBox).not.toBeNull();
  expect(priceBox).not.toBeNull();
  expect(tradesBox).not.toBeNull();
  expect(summaryBox?.y ?? 0).toBeLessThan(costsBox?.y ?? 0);
  expect(costsBox?.y ?? 0).toBeLessThan(equityBox?.y ?? 0);
  expect(assumptionsBox?.y ?? 0).toBeLessThan(equityBox?.y ?? 0);
  expect(equityBox?.y ?? 0).toBeLessThan(priceBox?.y ?? 0);
  expect(priceBox?.y ?? 0).toBeLessThan(tradesBox?.y ?? 0);

  await page.getByRole('tab', { name: /^Runs/ }).click();
  const longRunRow = page.getByRole('region', { name: 'Runs' }).getByRole('listitem').filter({
    hasText: longName,
  });

  await expect(longRunRow.first()).toBeVisible();
  await assertNoOverflow();

  const openBtnBox = await longRunRow
    .first()
    .getByRole('button', { name: /^Open run/ })
    .boundingBox();

  expect(openBtnBox).not.toBeNull();
  expect((openBtnBox?.x ?? 0) + (openBtnBox?.width ?? 0)).toBeLessThanOrEqual(390);

  await longRunRow
    .first()
    .getByRole('button', { name: /^Open run/ })
    .click();
  await expect(page.locator('#backtest-run-heading')).toContainText(longName);
  await assertNoOverflow();
});

test('backtest charts refit after mobile-to-desktop resize and keep mobile entry labels inside plot', async ({
  page,
  context,
}) => {
  await stubSession(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await openMocked(page, '/backtest');

  const equityChart = page.getByRole('img', {
    name: 'Account value and buy-and-hold value over the backtest period',
  });
  const priceChart = page.getByRole('img', {
    name: /Candles for BTCUSDT 5m/,
  });

  await expect(equityChart.locator('canvas').first()).toBeVisible();
  await expect(priceChart.locator('canvas').first()).toBeVisible();

  await page.setViewportSize({ width: 1366, height: 768 });

  await expect
    .poll(async () =>
      equityChart.evaluate((container) => {
        const canvases = Array.from(container.querySelectorAll('canvas'));
        const mainCanvas = canvases.reduce<HTMLCanvasElement | null>(
          (widest, canvas) => (widest === null || canvas.width > widest.width ? canvas : widest),
          null,
        );

        if (mainCanvas === null || mainCanvas.width < 600) return false;
        const ctx = mainCanvas.getContext('2d');

        if (ctx === null) return false;
        const width = mainCanvas.width;
        const height = mainCanvas.height;
        const sample = ctx.getImageData(0, 0, Math.floor(width * 0.45), height).data;
        const bgR = sample[0] ?? 0;
        const bgG = sample[1] ?? 0;
        const bgB = sample[2] ?? 0;
        let nonBgPixels = 0;

        for (let i = 0; i < sample.length; i += 4) {
          const dr = Math.abs((sample[i] ?? 0) - bgR);
          const dg = Math.abs((sample[i + 1] ?? 0) - bgG);
          const db = Math.abs((sample[i + 2] ?? 0) - bgB);

          if (dr + dg + db > 60) nonBgPixels += 1;
        }

        return nonBgPixels > 100;
      }),
    )
    .toBe(true);

  const priceBox = await priceChart.boundingBox();

  expect(priceBox).not.toBeNull();
  expect(priceBox?.width ?? 0).toBeGreaterThan(900);
  await expect(page.getByRole('link', { name: /TradingView/ })).toHaveCount(3);
});
