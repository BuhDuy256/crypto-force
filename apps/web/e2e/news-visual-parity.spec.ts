// Visual parity, layout invariants, focus restoration, and WCAG 2.2 A/AA accessibility checks
// for `/news` compared against `docs/design/prototype/screens/News.dc.html`.
//
// Environment: Playwright Chromium against the real Web + API + Worker + PostgreSQL (`_e2e`
// database started by `e2e/server.ts`) with `VITE_API_MOCKING=false`, plus an in-process static
// HTTP server serving `docs/design/prototype/` so `News.dc.html` loads its fonts, styles, and
// header cleanly without `file://` CORS blocks. Realistic 24h and prior-24h parity articles and
// sentiments are seeded with unique per-run identifiers into the `_e2e` database via
// `e2e/environment.ts` and deleted in `afterAll`, which also restores the pre-existing
// `news_sources` health and enabled fields.
//
// Run: `pnpm --filter @crypto-force/web exec playwright test e2e/news-visual-parity.spec.ts --workers=1`
// after `pnpm infra:up`, with `pnpm dev` stopped (ports 5173, 3000, 5174, 3001 free).
//
// Expected behavior comes from `docs/design/prototype/screens/News.dc.html`,
// `docs/conventions/ui.md`, WCAG 2.2 A/AA, and `docs/UCs/news.md` (`NW-08`, `NW-39`).
import AxeBuilder from '@axe-core/playwright';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { query } from './environment';
import { signInNewUser } from './support';

const PROTOTYPE_ROOT = fileURLToPath(new URL('../../../docs/design/prototype', import.meta.url));
const SCREENSHOT_DIR = fileURLToPath(new URL('../test-results/news-parity', import.meta.url));

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '390x844', width: 390, height: 844 },
] as const;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const ISO_TIMESTAMP_PATTERN = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

interface PrototypeServer {
  server: Server;
  origin: string;
}

async function startPrototypeServer(): Promise<PrototypeServer> {
  const server = createServer((req, res) => {
    const rawPath = (req.url ?? '/').split('?')[0] ?? '/';
    const decodedPath = decodeURIComponent(rawPath);
    const relativePath = decodedPath.replace(/^\/+/, '');
    const targetPath = resolve(PROTOTYPE_ROOT, relativePath);

    if (!targetPath.startsWith(resolve(PROTOTYPE_ROOT))) {
      res.writeHead(403);
      res.end('Forbidden');

      return;
    }

    if (!existsSync(targetPath) || !statSync(targetPath).isFile()) {
      res.writeHead(404);
      res.end('Not found');

      return;
    }

    const contentType = MIME_TYPES[extname(targetPath).toLowerCase()] ?? 'application/octet-stream';

    res.writeHead(200, { 'content-type': contentType });
    res.end(readFileSync(targetPath));
  });

  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolveListen();
    });
  });

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('Could not resolve prototype server port.');
  }

  return { server, origin: `http://127.0.0.1:${String(address.port)}` };
}

interface SeedArticleInput {
  sourceKey: 'coindesk-rss' | 'cointelegraph-rss' | 'decrypt-rss' | 'cryptocurrency-cv-api';
  asset: 'BTC' | 'ETH' | 'SOL';
  title: string;
  summary: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  score: string;
  confidence: string;
  eventType: 'etf_fund_flow' | 'market_trend' | 'protocol_upgrade' | 'regulation' | 'partnership';
  minutesAgo: number;
}

const SEED_ARTICLES: readonly SeedArticleInput[] = [
  {
    sourceKey: 'coindesk-rss',
    asset: 'BTC',
    title: "BlackRock's Bitcoin ETF sees $200M inflows as BTC holds above $69K",
    summary: 'Inflows into US spot Bitcoin ETFs keep rising, led by BlackRock IBIT.',
    sentiment: 'positive',
    score: '0.7200',
    confidence: '0.8400',
    eventType: 'etf_fund_flow',
    minutesAgo: 25,
  },
  {
    sourceKey: 'cointelegraph-rss',
    asset: 'ETH',
    title: 'Ethereum Pectra testnet upgrade live, developers eye final launch',
    summary: 'Pectra has run stably on the Sepolia testnet; mainnet is targeted for late May.',
    sentiment: 'positive',
    score: '0.6400',
    confidence: '0.7900',
    eventType: 'protocol_upgrade',
    minutesAgo: 45,
  },
  {
    sourceKey: 'decrypt-rss',
    asset: 'SOL',
    title: 'Solana network fees drop 60% amid lower memecoin activity',
    summary: 'Transaction fees on Solana fell sharply as memecoin trading slowed.',
    sentiment: 'negative',
    score: '-0.5800',
    confidence: '0.7500',
    eventType: 'market_trend',
    minutesAgo: 65,
  },
  {
    sourceKey: 'cointelegraph-rss',
    asset: 'BTC',
    title: 'CME Bitcoin futures open interest hits new all-time high',
    summary:
      'Open interest in CME Bitcoin futures reached a record, pointing to strong institutional demand.',
    sentiment: 'positive',
    score: '0.6100',
    confidence: '0.8100',
    eventType: 'market_trend',
    minutesAgo: 95,
  },
  {
    sourceKey: 'cryptocurrency-cv-api',
    asset: 'ETH',
    title: 'Core researchers outline roadmap for Ethereum scaling post-Pectra',
    summary: 'Researchers shared where Ethereum blob scaling and execution limits go after Pectra.',
    sentiment: 'neutral',
    score: '0.0800',
    confidence: '0.7300',
    eventType: 'protocol_upgrade',
    minutesAgo: 125,
  },
  {
    sourceKey: 'coindesk-rss',
    asset: 'SOL',
    title: 'Solana ecosystem payment partners expand stablecoin settlement rails',
    summary: 'Payment processors added USDC settlement support across Solana retail channels.',
    sentiment: 'positive',
    score: '0.5500',
    confidence: '0.7700',
    eventType: 'partnership',
    minutesAgo: 160,
  },
  {
    sourceKey: 'decrypt-rss',
    asset: 'BTC',
    title: 'US lawmakers review spot crypto custody disclosure draft',
    summary:
      'Committee members published draft reporting standards for regulated crypto custodians.',
    sentiment: 'neutral',
    score: '0.0200',
    confidence: '0.7600',
    eventType: 'regulation',
    minutesAgo: 210,
  },
  // Previous 24h window articles so deltaVsPrevious24h renders realistic point changes.
  {
    sourceKey: 'coindesk-rss',
    asset: 'BTC',
    title: 'Spot Bitcoin ETF net flows turn mixed ahead of macro print',
    summary: 'Institutional desk allocations paused ahead of US inflation data.',
    sentiment: 'neutral',
    score: '0.0400',
    confidence: '0.7400',
    eventType: 'etf_fund_flow',
    minutesAgo: 1_560,
  },
  {
    sourceKey: 'cointelegraph-rss',
    asset: 'ETH',
    title: 'Ether staking queue lengthens as validator exits slow',
    summary: 'Staking deposits outpaced withdrawals across major liquid staking pools.',
    sentiment: 'positive',
    score: '0.4800',
    confidence: '0.7800',
    eventType: 'market_trend',
    minutesAgo: 1_620,
  },
  {
    sourceKey: 'decrypt-rss',
    asset: 'SOL',
    title: 'Solana DEX volumes cool after weekend memecoin surge',
    summary: 'Decentralized exchange activity eased from weekly highs.',
    sentiment: 'negative',
    score: '-0.4400',
    confidence: '0.7200',
    eventType: 'market_trend',
    minutesAgo: 1_740,
  },
];

interface NewsSourceSnapshot {
  id: string;
  enabled: boolean;
  health_status: string;
  consecutive_failures: number;
  last_success_at: Date | null;
  last_failure_at: Date | null;
  last_error_code: string | null;
}

const PARITY_RUN_TAG = randomUUID();
const seededArticleIds: string[] = [];
let initialSourceSnapshots: NewsSourceSnapshot[] | null = null;
let parityDataSeeded = false;

async function ensureSeededNewsData(page: Page): Promise<void> {
  if (parityDataSeeded) {
    return;
  }

  // Trigger default source seeding via the real API first.
  const sourcesResponse = await page.request.get('/api/news/sources');

  expect(sourcesResponse.status(), 'GET /api/news/sources failed during E2E seed').toBe(200);

  if (initialSourceSnapshots === null) {
    initialSourceSnapshots = await query<NewsSourceSnapshot>(
      `SELECT id, enabled, health_status, consecutive_failures, last_success_at, last_failure_at, last_error_code
       FROM news_sources`,
    );
  }

  const sourceRows = await query<{ id: string; source_key: string }>(
    'SELECT id, source_key FROM news_sources',
  );
  const sourceIdByKey = new Map(sourceRows.map((row) => [row.source_key, row.id]));

  // Mark healthy sources as recently succeeded and one source as degraded so coverage and
  // the warning message inside NewsSourcesDrawer are both exercised.
  await query(
    `UPDATE news_sources
     SET enabled = true, health_status = 'ok', consecutive_failures = 0, last_success_at = now(), last_failure_at = null, last_error_code = null
     WHERE source_key <> 'decrypt-rss'`,
  );
  await query(
    `UPDATE news_sources
     SET enabled = true, health_status = 'down', consecutive_failures = 2, last_failure_at = now(), last_error_code = 'PROVIDER_TIMEOUT'
     WHERE source_key = 'decrypt-rss'`,
  );

  const nowMs = Date.now();

  for (let index = 0; index < SEED_ARTICLES.length; index += 1) {
    const item = SEED_ARTICLES[index];

    if (!item) continue;
    const sourceId = sourceIdByKey.get(item.sourceKey);

    if (!sourceId) {
      throw new Error(`Missing default news source "${item.sourceKey}" in news_sources table.`);
    }

    const publishedAt = new Date(nowMs - item.minutesAgo * 60_000).toISOString();
    const canonicalUrl = `https://example.com/news/${item.sourceKey}/parity-${PARITY_RUN_TAG}-${String(index + 1)}`;
    const contentHash = createHash('sha256')
      .update(`${PARITY_RUN_TAG}:${item.title}:${item.summary}`)
      .digest('hex');
    const articleId = randomUUID();

    seededArticleIds.push(articleId);

    await query(
      `INSERT INTO news_articles (
         id, source_id, external_id, canonical_url, content_hash, asset, title, summary, content,
         published_at, fetched_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)`,
      [
        articleId,
        sourceId,
        `parity-${PARITY_RUN_TAG}-${String(index + 1)}`,
        canonicalUrl,
        contentHash,
        item.asset,
        item.title,
        item.summary,
        `${item.summary} Full seeded parity article body for visual and accessibility checks.`,
        publishedAt,
      ],
    );

    await query(
      `INSERT INTO news_sentiments (
         news_id, sentiment, score, confidence, event_type, summary, model, prompt_version, analyzed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        articleId,
        item.sentiment,
        item.score,
        item.confidence,
        item.eventType,
        item.summary,
        'deepseek-ai/DeepSeek-V4.1-Flash-1017',
        'news-sentiment-v1',
        publishedAt,
      ],
    );
  }

  parityDataSeeded = true;
}

async function cleanupSeededNewsData(): Promise<void> {
  if (seededArticleIds.length > 0) {
    await query('DELETE FROM news_articles WHERE id = ANY($1::uuid[])', [seededArticleIds]);
    seededArticleIds.length = 0;
  }

  if (initialSourceSnapshots !== null) {
    for (const source of initialSourceSnapshots) {
      await query(
        `UPDATE news_sources
         SET enabled = $2,
             health_status = $3,
             consecutive_failures = $4,
             last_success_at = $5,
             last_failure_at = $6,
             last_error_code = $7
         WHERE id = $1`,
        [
          source.id,
          source.enabled,
          source.health_status,
          source.consecutive_failures,
          source.last_success_at,
          source.last_failure_at,
          source.last_error_code,
        ],
      );
    }

    initialSourceSnapshots = null;
  }

  parityDataSeeded = false;
}

async function openLiveNews(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/news');
  await expect(page.getByRole('heading', { name: 'News', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Incoming news', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sentiment, last 24h', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ })).toBeVisible();
}

async function expectDrawerSettled(page: Page, viewportWidth: number): Promise<void> {
  const dialog = page.getByRole('dialog');

  await expect(dialog).toBeVisible();
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();

      if (box === null) return Number.POSITIVE_INFINITY;

      return Math.abs(box.x + box.width - viewportWidth);
    })
    .toBeLessThanOrEqual(2);
}

async function expectNoRawIsoOrUuid(page: Page, label: string): Promise<void> {
  const visibleText = await page.evaluate(() => {
    const parts: string[] = [];
    const main = document.querySelector('main');

    if (main instanceof HTMLElement) parts.push(main.innerText);

    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (dialog instanceof HTMLElement) parts.push(dialog.innerText);
    }

    return parts.join('\n');
  });

  expect(visibleText.length, `${label}: expected visible News text`).toBeGreaterThan(0);
  expect(visibleText, `${label}: raw ISO timestamp leaked in visible text`).not.toMatch(
    ISO_TIMESTAMP_PATTERN,
  );
  expect(visibleText, `${label}: raw UUID leaked in visible text`).not.toMatch(UUID_PATTERN);
}

interface AxeViolationSummary {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: number;
}

async function runAxeWcag22(page: Page): Promise<AxeViolationSummary[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();

  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.length,
  }));
}

function seriousOrCriticalViolations(violations: readonly AxeViolationSummary[]): string[] {
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id} (${violation.impact ?? 'unknown'}, ${String(violation.nodes)} nodes): ${violation.help}`,
    );
}

let prototypeServer: PrototypeServer | null = null;

test.describe('News visual parity gate and accessibility audit', () => {
  test.beforeAll(async () => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    prototypeServer = await startPrototypeServer();
  });

  test.afterAll(async () => {
    try {
      await cleanupSeededNewsData();
    } finally {
      if (prototypeServer !== null) {
        prototypeServer.server.closeAllConnections();
        prototypeServer.server.close();
        prototypeServer = null;
      }
    }
  });

  test('captures side-by-side reference and live screenshots for all key states', async ({
    page,
  }) => {
    expect(prototypeServer).not.toBeNull();
    const protoUrl = `${prototypeServer?.origin ?? ''}/screens/News.dc.html`;

    // 1. Capture prototype baseline screenshots across all three viewports.
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(protoUrl);
      await expect(page.getByRole('heading', { name: 'Incoming news', level: 2 })).toBeVisible();
      await expect(page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ })).toBeVisible();

      await page.screenshot({
        path: join(SCREENSHOT_DIR, `prototype-${viewport.name}-default.png`),
        fullPage: true,
      });

      if (viewport.name === '1440x900') {
        await page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.screenshot({
          path: join(SCREENSHOT_DIR, `prototype-${viewport.name}-article-drawer.png`),
        });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        await page.getByRole('button', { name: 'Configure sources' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.screenshot({
          path: join(SCREENSHOT_DIR, `prototype-${viewport.name}-sources-drawer.png`),
        });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        await page.getByRole('button', { name: 'Show details' }).click();
        await expect(
          page.getByRole('heading', { name: 'How articles are extracted' }),
        ).toBeVisible();
        await page.screenshot({
          path: join(SCREENSHOT_DIR, `prototype-${viewport.name}-extraction-expanded.png`),
          fullPage: true,
        });
      }
    }

    // 2. Sign in, seed live E2E database if empty, and capture live /news states at all viewports.
    await signInNewUser(page);
    await ensureSeededNewsData(page);

    for (const viewport of VIEWPORTS) {
      await openLiveNews(page, viewport.width, viewport.height);

      // Default loaded view.
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `live-${viewport.name}-default.png`),
        fullPage: true,
      });

      // Filtered sentiment view (Positive).
      const filterGroup = page.getByRole('group', { name: 'Filter by sentiment' });
      const positiveChip = filterGroup.getByRole('button', { name: /^Positive\b/ });

      await positiveChip.click();
      await expect(positiveChip).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: /Solana network fees drop/ })).toBeHidden();
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `live-${viewport.name}-filtered.png`),
        fullPage: true,
      });

      // Reset to All before opening article drawer.
      const allChip = filterGroup.getByRole('button', { name: /^All\b/ });

      await allChip.click();
      await expect(allChip).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ })).toBeVisible();

      // ArticleDetailDrawer open.
      await page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ }).click();
      await expectDrawerSettled(page, viewport.width);
      await expect(page.getByRole('heading', { name: 'Extracted summary' })).toBeVisible();
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `live-${viewport.name}-article-drawer.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // NewsSourcesDrawer open.
      await page.getByRole('button', { name: 'Configure sources' }).click();
      await expectDrawerSettled(page, viewport.width);
      await expect(page.getByRole('dialog', { name: 'News sources' })).toBeVisible();
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `live-${viewport.name}-sources-drawer.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'News sources' })).toBeHidden();

      // SourcesExtractionPanel expanded.
      const toggleDetails = page.getByRole('button', { name: 'Show details' });

      await toggleDetails.click();
      await expect(page.getByRole('heading', { name: 'How articles are extracted' })).toBeVisible();
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `live-${viewport.name}-extraction-expanded.png`),
        fullPage: true,
        animations: 'disabled',
      });
    }

    // Also capture light-mode screenshot at 1440x900 for contrast inspection.
    await openLiveNews(page, 1440, 900);
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
    });
    await page.screenshot({
      path: join(SCREENSHOT_DIR, 'live-1440x900-light.png'),
      fullPage: true,
      animations: 'disabled',
    });
  });

  test('verifies zero console errors, zero page errors, and zero horizontal overflow', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await signInNewUser(page);
    await ensureSeededNewsData(page);

    for (const viewport of VIEWPORTS) {
      await openLiveNews(page, viewport.width, viewport.height);

      const defaultOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));

      expect(
        defaultOverflow.scrollWidth,
        `${viewport.name} default horizontal overflow (${String(defaultOverflow.scrollWidth)} > ${String(defaultOverflow.clientWidth)})`,
      ).toBeLessThanOrEqual(defaultOverflow.clientWidth);

      // Expand extraction panel and verify no overflow either.
      await page.getByRole('button', { name: 'Show details' }).click();
      await expect(page.getByRole('heading', { name: 'How articles are extracted' })).toBeVisible();

      const expandedOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));

      expect(
        expandedOverflow.scrollWidth,
        `${viewport.name} expanded horizontal overflow (${String(expandedOverflow.scrollWidth)} > ${String(expandedOverflow.clientWidth)})`,
      ).toBeLessThanOrEqual(expandedOverflow.clientWidth);
    }

    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('verifies ui.md structural invariants', async ({ page }) => {
    await signInNewUser(page);
    await ensureSeededNewsData(page);

    // Desktop (1440x900): control heights, sticky right rail, Escape focus return, no raw ISO/UUID.
    await openLiveNews(page, 1440, 900);

    const crawlForm = page.getByRole('form', { name: 'Crawl settings' });
    const sourceGroup = crawlForm.getByRole('group', { name: 'Source type' });
    const assetsSelect = crawlForm.getByLabel('Assets', { exact: true });
    const refreshGroup = crawlForm.getByRole('group', { name: 'Refresh every' });
    const configureSourcesButton = crawlForm.getByRole('button', { name: 'Configure sources' });
    const startCrawlButton = crawlForm.getByRole('button', { name: /Start crawl|Stop crawl/ });

    const controlLocators = [
      { label: 'Source type group', locator: sourceGroup },
      { label: 'Assets select', locator: assetsSelect },
      { label: 'Refresh every group', locator: refreshGroup },
      { label: 'Configure sources button', locator: configureSourcesButton },
      { label: 'Start crawl button', locator: startCrawlButton },
    ];

    for (const control of controlLocators) {
      const box = await control.locator.boundingBox();

      expect(box, `Missing bounding box for ${control.label}`).not.toBeNull();
      expect(
        Math.abs((box?.height ?? 0) - 36),
        `${control.label} height ${String(box?.height)}px differs from 36px (h-9) by more than 1px`,
      ).toBeLessThanOrEqual(1);
    }

    // Sticky right rail beside the feed at 1440x900.
    const feedSection = page.locator('section[aria-labelledby="news-feed-heading"]');
    const sentimentSection = page.locator('section[aria-labelledby="news-sentiment-heading"]');
    const rightRailAside = sentimentSection.locator('xpath=ancestor::aside[1]');

    const asidePosition = await rightRailAside.evaluate(
      (element) => window.getComputedStyle(element).position,
    );

    expect(asidePosition).toBe('sticky');

    const feedBoxDesktop = await feedSection.boundingBox();
    const asideBoxDesktop = await rightRailAside.boundingBox();

    expect(feedBoxDesktop).not.toBeNull();
    expect(asideBoxDesktop).not.toBeNull();
    expect(asideBoxDesktop?.x ?? 0).toBeGreaterThan((feedBoxDesktop?.x ?? 0) + 100);

    // No raw ISO timestamps or UUIDs in default view.
    await expectNoRawIsoOrUuid(page, '1440x900 default');

    // Focus return on Escape for ArticleDetailDrawer (NW-39).
    const firstArticleButton = page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ });

    await firstArticleButton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoRawIsoOrUuid(page, '1440x900 ArticleDetailDrawer');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(firstArticleButton).toBeFocused();

    // Focus return on Escape for NewsSourcesDrawer (NW-39).
    await configureSourcesButton.click();
    await expect(page.getByRole('dialog', { name: 'News sources' })).toBeVisible();
    await expectNoRawIsoOrUuid(page, '1440x900 NewsSourcesDrawer');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'News sources' })).toBeHidden();
    await expect(configureSourcesButton).toBeFocused();

    // Mobile (390x844): Incoming news renders before the summary without table overflow.
    await openLiveNews(page, 390, 844);

    const sentimentBoxMobile = await sentimentSection.boundingBox();
    const feedBoxMobile = await feedSection.boundingBox();

    expect(sentimentBoxMobile).not.toBeNull();
    expect(feedBoxMobile).not.toBeNull();
    expect(feedBoxMobile?.y ?? 0).toBeLessThan(sentimentBoxMobile?.y ?? 0);

    const tableOverflowMobile = await feedSection.locator('table').evaluate((table) => {
      const container = table.parentElement;

      return {
        tableWidth: table.scrollWidth,
        containerClientWidth: container
          ? container.clientWidth
          : document.documentElement.clientWidth,
        docScrollWidth: document.documentElement.scrollWidth,
        docClientWidth: document.documentElement.clientWidth,
      };
    });

    expect(tableOverflowMobile.tableWidth).toBeLessThanOrEqual(
      tableOverflowMobile.containerClientWidth + 1,
    );
    expect(tableOverflowMobile.docScrollWidth).toBeLessThanOrEqual(
      tableOverflowMobile.docClientWidth,
    );
  });

  test('runs @axe-core/playwright WCAG 2.2 A and AA check on /news', async ({ page }) => {
    await signInNewUser(page);
    await ensureSeededNewsData(page);

    for (const theme of ['dark', 'light'] as const) {
      await openLiveNews(page, 1440, 900);

      if (theme === 'light') {
        await page.evaluate(() => {
          document.documentElement.classList.remove('dark');
        });
      }

      // Default view.
      const defaultViolations = await runAxeWcag22(page);

      expect(
        seriousOrCriticalViolations(defaultViolations),
        `axe-core serious/critical violations on /news default (${theme})`,
      ).toEqual([]);

      // Expanded SourcesExtractionPanel.
      await page.getByRole('button', { name: 'Show details' }).click();
      await expect(page.getByRole('heading', { name: 'How articles are extracted' })).toBeVisible();
      const expandedViolations = await runAxeWcag22(page);

      expect(
        seriousOrCriticalViolations(expandedViolations),
        `axe-core serious/critical violations on SourcesExtractionPanel (${theme})`,
      ).toEqual([]);

      // ArticleDetailDrawer open.
      await page.getByRole('button', { name: /BlackRock's Bitcoin ETF/ }).click();
      await expectDrawerSettled(page, 1440);
      const articleViolations = await runAxeWcag22(page);

      expect(
        seriousOrCriticalViolations(articleViolations),
        `axe-core serious/critical violations on ArticleDetailDrawer (${theme})`,
      ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // NewsSourcesDrawer open.
      await page.getByRole('button', { name: 'Configure sources' }).click();
      await expectDrawerSettled(page, 1440);
      await expect(page.getByRole('dialog', { name: 'News sources' })).toBeVisible();
      const sourcesViolations = await runAxeWcag22(page);

      expect(
        seriousOrCriticalViolations(sourcesViolations),
        `axe-core serious/critical violations on NewsSourcesDrawer (${theme})`,
      ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'News sources' })).toBeHidden();
    }
  });
});
