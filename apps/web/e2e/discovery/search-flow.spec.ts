// The real Discovery flow from Search to a manual Backtest.
// A Search session evaluates one pinned RSI candidate on the deterministic candle source.
// The candidate dialog hands its definition and evaluation to Backtest without creating a run.
// Saving the same candidate copies it into the Library.
// Running Re-test again matches that Library item.
//
// Environment: Playwright opens the isolated Discovery server on port 5188.
// `playwright.discovery.config.ts` starts that server.
// The server runs the real Web, API, Worker, and PostgreSQL.
// It also runs the deterministic local Binance kline stub from `e2e/server.ts`.
// These tests use no Page.route API double, no MSW, and no live Binance.
// `fixtures.ts` creates accounts through real Auth.
// It reads the verification link from the server console.
// Run with the command in `playwright.discovery.config.ts`.
// Do not run the default suite.
// Expected results come from `docs/UCs/discovery.md` (Re-test handoff, Library match, Save) and
// the task plan.
// `fixtures.ts` names the candle-stub fault that makes the stub boundary observable.
import {
  captureEvidence,
  createDiscoveryAccount,
  expect,
  openFirstCandidate,
  previewAndStart,
  searchSql,
  test,
  type BacktestRequestPayload,
  type SearchRetestSource,
  type SearchSaveResponse,
} from './fixtures';

test('evaluates, saves, and hands the pinned candidate to manual Backtest', async ({ page }) => {
  const account = await createDiscoveryAccount(page);
  const session = await previewAndStart(page, 10);
  const root = page.locator('[data-search-session]');

  await expect(root).toHaveAttribute('data-search-session', session.id);
  await expect(root).toHaveAttribute('data-search-status', 'completed', { timeout: 120_000 });
  await root.scrollIntoViewIfNeeded();
  await captureEvidence(page, 'search-activity');

  await openFirstCandidate(page);
  const dialog = page.getByRole('dialog');

  await captureEvidence(page, 'candidate-dialog');

  const retestResponse = page.waitForResponse(
    (response) => response.url().endsWith('/retest') && response.request().method() === 'POST',
  );

  await dialog.getByRole('button', { name: 'Re-test', exact: true }).click();
  const source = (await (await retestResponse).json()) as SearchRetestSource;

  await expect(page).toHaveURL(/\/backtest/);
  await expect(page.getByText('Search range overlap').first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Pair', exact: true })).toHaveText(
    source.evaluation.pair,
  );
  await expect(page.getByRole('combobox', { name: 'Timeframe', exact: true })).toHaveText(
    source.evaluation.timeframe,
  );
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(source.evaluation.from);
  await expect(page.getByLabel('To', { exact: true })).toHaveValue(source.evaluation.to);
  await expect(page.getByLabel('Capital (USD)', { exact: true })).toHaveValue(
    String(source.evaluation.capitalUsd),
  );
  await expect(page.getByLabel('Fee (%)', { exact: true })).toHaveValue(
    String(source.evaluation.feePercent),
  );
  await expect(page.getByLabel('Slippage (bps)', { exact: true })).toHaveValue(
    String(source.evaluation.slippageBps),
  );
  await expect(page.getByRole('link', { name: 'Source session and candidate' })).toHaveAttribute(
    'href',
    `/discovery?session=${session.id}&candidate=${source.sourceCandidateId}`,
  );
  expect(
    await searchSql('SELECT id FROM backtest_runs WHERE user_id = $1', [account.userId]),
  ).toEqual([]);
  await captureEvidence(page, 'backtest-handoff');

  await page.goto(`/discovery?session=${session.id}`);
  await expect(page.locator('[data-search-session]')).toHaveAttribute(
    'data-search-status',
    'completed',
  );
  await openFirstCandidate(page);

  const saveDialog = page.getByRole('dialog');

  await saveDialog.getByLabel('Strategy name', { exact: true }).fill(source.strategyName);

  const saveResponse = page.waitForResponse(
    (response) => response.url().endsWith('/save') && response.request().method() === 'POST',
  );

  await saveDialog.getByRole('button', { name: 'Save to Library', exact: true }).click();
  const saved = (await (await saveResponse).json()) as SearchSaveResponse;

  expect(saved.strategy.version).toMatch(/^\d+\.\d+\.\d+$/);
  await expect(saveDialog.getByText(/^Saved /)).toBeVisible();

  const matchResponse = page.waitForResponse(
    (response) => response.url().endsWith('/retest') && response.request().method() === 'POST',
  );

  await saveDialog.getByRole('button', { name: 'Re-test', exact: true }).click();
  const match = (await (await matchResponse).json()) as SearchRetestSource;

  expect(match.libraryMatch).toEqual({
    strategyId: saved.strategy.id,
    version: saved.strategy.version,
  });
  await expect(page).toHaveURL(/\/backtest/);

  const runRequest = page.waitForRequest(
    (request) => request.url().endsWith('/api/backtests') && request.method() === 'POST',
  );
  const runButton = page.getByRole('button', { name: 'Run backtest', exact: true });

  await expect(runButton).toBeEnabled();
  await runButton.click();
  const payload = (await runRequest).postDataJSON() as BacktestRequestPayload;

  expect(payload.pair).toBe(source.evaluation.pair);
  expect(payload.timeframe).toBe(source.evaluation.timeframe);
  expect(payload.from).toBe(source.evaluation.from);
  expect(payload.to).toBe(source.evaluation.to);
  expect(payload.capitalUsd).toBe(source.evaluation.capitalUsd);
  expect(payload.feePercent).toBe(source.evaluation.feePercent);
  expect(payload.slippageBps).toBe(source.evaluation.slippageBps);
  expect(payload.strategyId).toBeNull();
  expect(payload.unsavedDefinition).toEqual(source.definition);
  expect(payload.unsavedRules).toEqual(source.rules);
});
