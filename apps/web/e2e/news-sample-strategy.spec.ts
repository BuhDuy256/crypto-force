// Fault check: excluding rule_set news loading failed the nonzero-trade assertion.
// Tests the News sample through Analyze, Save, and Backtest with the real API and Worker.
// Uses the isolated News E2E database, local candle HTTP stub, and local River HTTP stub.
// RIVER_LIVE_TEST=true uses River AI. It requires a valid API key.
// Run with NEWS_BACKTEST_E2E=true: pnpm --filter @crypto-force/web exec playwright test e2e/news-sample-strategy.spec.ts --workers=1
// Expected behavior: preserve the sample's sentiment entry, MA filter, negative exit, and 2% stop loss.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E_SERVERS, query } from './environment';
import { signInNewUser } from './support';

const stub = `http://127.0.0.1:${String(E2E_SERVERS.main.apiPort + 100)}`;
const articleIds: string[] = [];
let sourceId: string;
let sourceEnabled: boolean;
let userId: string;

async function seedArticle(asset: string, publishedAt: string, score: number) {
  const id = randomUUID();

  articleIds.push(id);
  await query(
    `INSERT INTO news_articles
    (id,source_id,canonical_url,content_hash,asset,title,summary,content,published_at)
    VALUES ($1,$2,$3,$4,$5,$6,'Fixture summary','Fixture content',$7)`,
    [
      id,
      sourceId,
      `https://example.test/news/${id}`,
      id,
      asset,
      `Sentiment ${asset} ${id}`,
      publishedAt,
    ],
  );
  await query(
    `INSERT INTO news_sentiments
    (news_id,sentiment,score,confidence,event_type,summary,model,prompt_version)
    VALUES ($1,$2,$3,0.9,'market_trend','Fixture sentiment','fixture','v1')`,
    [id, score > 0 ? 'positive' : 'negative', score],
  );

  return { id, title: `Sentiment ${asset} ${id}`, url: `https://example.test/news/${id}` };
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  await signInNewUser(page);
  const session = await page.request.get('/api/auth/get-session');

  expect(session.status()).toBe(200);
  userId = ((await session.json()) as { user: { id: string } }).user.id;
  const sources = await page.request.get('/api/news/sources');

  expect(sources.status()).toBe(200);
  const rows = await query<{ id: string; enabled: boolean }>(
    "SELECT id,enabled FROM news_sources WHERE source_key='coindesk-rss'",
  );

  if (!rows[0]) throw new Error('The fixture news source is absent.');
  sourceId = rows[0].id;
  sourceEnabled = rows[0].enabled;
  await query('UPDATE news_sources SET enabled=true WHERE id=$1', [sourceId]);
});

test.afterEach(async () => {
  await query('DELETE FROM news_articles WHERE id = ANY($1::uuid[])', [articleIds.splice(0)]);

  if (sourceId)
    await query('UPDATE news_sources SET enabled=$2 WHERE id=$1', [sourceId, sourceEnabled]);

  if (userId) await query('DELETE FROM "user" WHERE id=$1', [userId]);
});

test('News sample is analyzed, saved, and backtested with sentiment and MA rules', async ({
  page,
  request,
}) => {
  const failures: string[] = [];

  page.on('response', (response) => {
    if (response.status() >= 500) failures.push(response.url());
  });
  await seedArticle('BTC', '2026-01-01T00:00:00Z', 0.9);
  await seedArticle('BTC', '2026-01-02T12:00:00Z', -0.9);
  await seedArticle('BTC', '2026-01-04T00:00:00Z', 0.9);
  const reset = await request.post(`${stub}/__e2e/candles/reset`);

  expect(reset.status()).toBe(200);
  await page.goto('/news');
  await page.getByRole('link', { name: 'Start BTC sample strategy', exact: true }).click();
  const previewResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/strategies/preview'),
  );

  await page.getByRole('button', { name: 'Analyze strategy', exact: true }).click();
  const preview = await previewResponse;

  expect(preview.status()).toBe(200);
  const result = (await preview.json()) as {
    notConverted: string[];
  };

  expect(result.notConverted).toEqual([]);
  await page.getByLabel('Name', { exact: true }).fill('News sentiment E2E');
  const saveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/strategies',
  );

  await page.getByRole('button', { name: 'Save strategy', exact: true }).click();
  const save = await saveResponse;

  expect(save.status()).toBe(201);
  const strategy = (await save.json()) as { id: string };
  const definitions = await query<{ executable_definition_json: unknown }>(
    'SELECT executable_definition_json FROM strategy_versions WHERE strategy_id=$1 ORDER BY version DESC LIMIT 1',
    [strategy.id],
  );

  expect(definitions[0]?.executable_definition_json).toMatchObject({
    kind: 'rule_set',
    entryLong: {
      op: 'and',
      conditions: [
        { kind: 'news_sentiment', lookbackHours: 24, operator: 'gt', threshold: 0 },
        { kind: 'price_ma', maType: 'sma', period: 50, operator: 'above' },
      ],
    },
    exitLong: { conditions: [{ kind: 'news_sentiment', operator: 'lt', threshold: 0 }] },
    stopLossPercent: 2,
  });

  await page.goto('/backtest');
  await page.getByRole('combobox', { name: 'Strategy', exact: true }).click();
  await page.getByRole('option', { name: 'News sentiment E2E', exact: true }).click();
  await page.getByRole('combobox', { name: 'Pair', exact: true }).click();
  await page.getByRole('option', { name: 'BTCUSDT', exact: true }).click();
  await page.getByRole('combobox', { name: 'Timeframe', exact: true }).click();
  await page.getByRole('option', { name: '1h', exact: true }).click();
  await page.getByLabel('From', { exact: true }).fill('2026-01-01');
  await page.getByLabel('To', { exact: true }).fill('2026-01-05');
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/backtests',
  );

  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  const response = await created;

  expect(response.status()).toBe(201);
  const run = (await response.json()) as { id: string };

  await expect(page.getByText('Completed', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(
    page.getByRole('region', { name: 'Trades', exact: true }).locator('tbody tr').first(),
  ).toBeVisible();
  const persisted = await query<{
    status: string;
    total_trades: number;
    net_pnl_usd: string;
    strategy_id: string;
  }>('SELECT status,total_trades,net_pnl_usd,strategy_id FROM backtest_runs WHERE id=$1', [run.id]);

  expect(persisted[0]).toMatchObject({ status: 'completed', strategy_id: strategy.id });
  expect(persisted[0]?.total_trades).toBeGreaterThan(0);
  expect(Number.isFinite(Number(persisted[0]?.net_pnl_usd))).toBe(true);
  const state = await request.get(`${stub}/__e2e/candles/state`);

  expect(state.status()).toBe(200);
  const body = (await state.json()) as { requests: number; unexpectedHosts: string[] };

  expect(body.requests).toBeGreaterThan(0);
  expect(body.unexpectedHosts).toEqual([]);
  expect(failures).toEqual([]);
});
