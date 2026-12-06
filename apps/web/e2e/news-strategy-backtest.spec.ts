// Tests the News feed, Strategy Engine handoff, and sentiment Backtest with the real API and Worker.
// Uses PostgreSQL `_e2e`, or `_e2e_news_backtest` when NEWS_BACKTEST_E2E=true.
// The server redirects candles and River AI to local HTTP stubs. No live providers are used.
// Run: pnpm --filter @crypto-force/web exec playwright test e2e/news-strategy-backtest.spec.ts --workers=1
// Fault evidence: lost source writes failed the switch-state assertion.
// Dropped browser handoff storage failed the strategy-input assertion.
// Candle HTTP 503 failed the completed-run assertion.
// Expected behavior: docs/build/feat/news/implementation/plan/task-12-news-backtest-worker-wiring-and-e2e.md.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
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

async function openSources(page: Page) {
  await page.getByRole('button', { name: 'Configure sources', exact: true }).click();

  return page.getByRole('dialog', { name: 'News sources' });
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

test('News feed filters, drawers, and source toggle work against live API', async ({ page }) => {
  const publishedAt = new Date().toISOString();
  const btc = await seedArticle('BTC', publishedAt, 0.9);
  const eth = await seedArticle('ETH', publishedAt, -0.9);
  const sol = await seedArticle('SOL', publishedAt, 0.9);

  await page.goto('/news');
  await expect(page.getByText(btc.title, { exact: true })).toBeVisible();
  await expect(page.getByText(eth.title, { exact: true })).toBeVisible();
  await expect(page.getByText(sol.title, { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Assets', exact: true }).selectOption('BTC');
  await expect(page.getByText(eth.title, { exact: true })).toHaveCount(0);
  await expect(page.getByText(sol.title, { exact: true })).toHaveCount(0);
  await page.getByText(btc.title, { exact: true }).click();
  const article = page.getByRole('dialog');

  await expect(article.getByRole('heading', { name: btc.title })).toBeVisible();
  await expect(article.getByText('Positive', { exact: true }).first()).toBeVisible();
  await expect(article.getByRole('link', { name: 'Read original article' })).toHaveAttribute(
    'href',
    btc.url,
  );
  await page.keyboard.press('Escape');
  await expect(article).toHaveCount(0);
  const sources = await openSources(page);
  const toggle = sources.getByRole('switch', { name: 'CoinDesk', exact: true });

  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  const persisted = (await openSources(page)).getByRole('switch', {
    name: 'CoinDesk',
    exact: true,
  });

  await expect(persisted).toHaveAttribute('aria-checked', 'false');
  await persisted.click();
  await expect(persisted).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(
    (await openSources(page)).getByRole('switch', { name: 'CoinDesk', exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
});

test('News strategy handoff prefills Strategy Engine draft', async ({ page }) => {
  await page.goto('/strategy');
  await page.getByLabel('Describe your trading strategy').fill('Go LONG when RSI is below 30.');
  await page.getByRole('link', { name: /^News/ }).first().click();
  await page.getByRole('combobox', { name: 'Condition asset', exact: true }).selectOption('BTC');
  await page.getByRole('link', { name: 'Add BTC sentiment condition', exact: true }).click();
  await expect(page).toHaveURL(/\/strategy$/);
  await expect(page.getByLabel('Describe your trading strategy')).toHaveValue(
    'Go LONG when RSI is below 30. Only enter when the 24-hour news sentiment for BTC is positive.',
  );
  expect(await page.evaluate(() => localStorage.getItem('cf.condition'))).toBeNull();
  await page.goto('/news');
  await page.getByRole('link', { name: /Start.*BTC.*sample/ }).click();
  await expect(page.getByLabel('Describe your trading strategy')).toHaveValue(
    'Go LONG BTC when the 24-hour news sentiment turns positive and the price closes above MA(50). Exit when sentiment turns negative. Stop loss 2%.',
  );
  expect(await page.evaluate(() => localStorage.getItem('cf.condition'))).toBeNull();
});

test('NewsSentimentStrategy runs end-to-end on Backtest with real Worker', async ({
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
  const save = await page.request.post('/api/strategies', {
    data: {
      name: 'News sentiment E2E',
      inputMode: 'prompt',
      prompt: 'Trade positive and negative news.',
      url: null,
      tags: [],
      includeShortExample: false,
      rules: ['Buy positive news. Sell negative news.'],
      executableDefinition: {
        kind: 'news_sentiment',
        lookbackHours: 24,
        buyThreshold: 0.2,
        sellThreshold: -0.2,
        minConfidence: 0.5,
        minArticles: 1,
        allowShort: true,
        stopLossPercent: null,
        takeProfitPercent: null,
      },
    },
  });

  expect(save.status()).toBe(201);
  const strategy = (await save.json()) as { id: string };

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
