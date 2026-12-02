// Live full-stack Playwright E2E tests against the real River AI HTTP endpoint
// (`https://api.river.ai/v1`), real PostgreSQL (`_e2e`), real API, real Worker, and the local
// deterministic Binance kline stub on `http://127.0.0.1:3100`.
// Environment: skipped unless `RIVER_LIVE_TEST=true`. When `RIVER_API_KEY` is unset or blank,
// `e2e/server.ts` loads root `.env`, then passes `RIVER_API_KEY`, `RIVER_BASE_URL`, and
// `RIVER_MODEL` to `apps/api` without printing secrets.
// Run: `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-river-live.spec.ts`.
// Expected behavior comes from `docs/UCs/strategy-engine.md` (`SE-04`, `SE-13`, `SE-37`, `SE-39`;
// `SE-40` sets the 65 s assertion wait budget) and
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-40-phase5b-e2e-and-exit-verification.md`.
// Product mutant evidence (both failed on the targeted assertion, then passed after restore):
// 1) hiding `notConverted` in `StrategyPreviewCard.tsx` failed Test 1 on heading `Not converted`;
// 2) mapping `PREVIEW_NO_STRATEGY` to HTTP 500 in `strategy.service.ts` failed Test 2
//    (`Expected: 422, Received: 500`).
// Candle-stub fault evidence lives in `e2e/strategy-backtest-e2e.spec.ts` (HTTP 503 on
// `GET /api/v3/klines` fails backtest completion).
import { expect, test, type APIRequestContext } from '@playwright/test';
import { signInNewUser } from './support';

const CANDLE_STUB_ORIGIN = 'http://127.0.0.1:3100';
const LIVE_PREVIEW_TIMEOUT_MS = 65_000;

interface CandleStubState {
  requests: number;
  heldCount: number;
  unexpectedHosts: string[];
}

async function resetCandleStub(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${CANDLE_STUB_ORIGIN}/__e2e/candles/reset`);
  expect(response.status(), 'candle stub reset failed').toBe(200);
}

async function readCandleStubState(request: APIRequestContext): Promise<CandleStubState> {
  const response = await request.get(`${CANDLE_STUB_ORIGIN}/__e2e/candles/state`);
  expect(response.status(), 'candle stub state failed').toBe(200);
  return (await response.json()) as CandleStubState;
}

test.describe('Live River AI full-stack E2E', () => {
  test.skip(
    process.env.RIVER_LIVE_TEST !== 'true',
    'Live River AI E2E runs only when RIVER_LIVE_TEST=true.',
  );

  test.beforeEach(async ({ request }) => {
    await resetCandleStub(request);
  });

  test.afterEach(async ({ request }) => {
    const state = await readCandleStubState(request);
    expect(state.unexpectedHosts).toEqual([]);
    await resetCandleStub(request);
  });

  test('extracts a multi-condition RSI + Bollinger + MACD prompt with live River AI, saves it, and completes Worker backtest at engineVersion 1.1.0', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signInNewUser(page);
    await page.goto('/strategy');
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

    await page
      .getByLabel('Describe your trading strategy')
      .fill(
        'On 4h BTCUSDT, buy LONG when RSI(14) is below 30 AND close is at or below the lower Bollinger Band(20, 2) AND MACD histogram turns positive. Exit LONG when RSI(14) rises above 60. Use 2% stop loss and 4% take profit. Do not open short positions.',
      );

    const previewResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/strategies/preview',
      { timeout: LIVE_PREVIEW_TIMEOUT_MS },
    );
    await page.getByRole('button', { name: 'Analyze strategy', exact: true }).click();
    const previewResponse = await previewResponsePromise;
    expect(previewResponse.status()).toBe(200);
    const previewBody = (await previewResponse.json()) as {
      canSave?: boolean;
      notConverted?: string[];
    };
    expect(previewBody.canSave).toBe(true);

    await expect(page.getByRole('rowheader', { name: 'Go long', exact: true })).toBeVisible({
      timeout: LIVE_PREVIEW_TIMEOUT_MS,
    });
    const notConvertedHeading = page.getByRole('heading', { name: 'Not converted', exact: true });
    await expect(notConvertedHeading).toBeVisible({ timeout: LIVE_PREVIEW_TIMEOUT_MS });
    await expect(notConvertedHeading.locator('..')).toContainText(/macd/i, {
      timeout: LIVE_PREVIEW_TIMEOUT_MS,
    });

    await page.getByLabel('Name', { exact: true }).fill('Live_River_RSI_BB_Strategy');
    await page.getByRole('button', { name: 'Save strategy', exact: true }).click();
    await expect(page.getByText('Saved "Live_River_RSI_BB_Strategy".')).toBeVisible();
    await page.getByRole('button', { name: 'Backtest it', exact: true }).click();

    await expect(page).toHaveURL(/\/backtest\?strategy=/);
    const createRunPromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/backtests',
    );
    await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
    const createRunResponse = await createRunPromise;
    expect(createRunResponse.status()).toBe(201);
    const createdRun = (await createRunResponse.json()) as { id: string };

    await expect(page.getByText('Completed', { exact: true })).toBeVisible({
      timeout: LIVE_PREVIEW_TIMEOUT_MS,
    });

    const detailResponse = await page.request.get(`/api/backtests/${createdRun.id}`);
    expect(detailResponse.status()).toBe(200);
    const detail = (await detailResponse.json()) as {
      engineVersion?: string;
      executableDefinition?: { kind?: string } | null;
    };
    expect(detail.engineVersion).toBe('1.1.0');
    expect(detail.executableDefinition?.kind).toBe('rule_set');

    const stubState = await readCandleStubState(request);
    expect(stubState.requests).toBeGreaterThan(0);
  });

  test('rejects a non-strategy prompt with PREVIEW_NO_STRATEGY alert from live River AI', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signInNewUser(page);
    await page.goto('/strategy');

    const nonStrategyPrompt = 'How to bake sourdough bread at home';
    const promptInput = page.getByLabel('Describe your trading strategy');
    await promptInput.fill(nonStrategyPrompt);

    const previewResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/strategies/preview',
      { timeout: LIVE_PREVIEW_TIMEOUT_MS },
    );
    await page.getByRole('button', { name: 'Analyze strategy', exact: true }).click();
    const previewResponse = await previewResponsePromise;
    expect(previewResponse.status()).toBe(422);
    const body = (await previewResponse.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe('PREVIEW_NO_STRATEGY');

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Preview failed', { timeout: LIVE_PREVIEW_TIMEOUT_MS });
    await expect(alert).toContainText(
      'The input has no supported trading strategy. Check the link or revise the description.',
      { timeout: LIVE_PREVIEW_TIMEOUT_MS },
    );
    await expect(promptInput).toHaveValue(nonStrategyPrompt);
    await expect(page.getByRole('rowheader', { name: 'Go long', exact: true })).toHaveCount(0);
  });
});
