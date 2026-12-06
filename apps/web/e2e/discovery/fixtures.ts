// Shared setup for the Discovery Playwright specs.
//
// These tests run the real Web, API, and Worker against the isolated Discovery E2E server.
// `e2e/environment.ts` gives that server port 5188 and the database
// `<POSTGRES_DB>_e2e_discovery`.
// The server also uses the deterministic local Binance kline stub and no Page.route API double.
// `playwright.discovery.config.ts` starts the server.
//
// `createDiscoveryAccount` creates the account through real Auth.
// It opens the verification link printed to the Discovery server console.
// It leaves the page signed in.
// `searchSql` reads the Discovery database to prove what the browser cannot see, such as absent
// Backtest rows.
//
// The candle stub stands in for live Binance.
// Fault evidence: point the Worker at the live URL or make `GET /api/v3/klines` answer 503.
// The flow then fails while it waits for the Search status `completed`.
// A flow that passes therefore proves the stub is on the real network boundary.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, request, test as base, type Page } from '@playwright/test';
import pg, { type QueryResultRow } from 'pg';
import { loadEnv, e2eDatabase, e2eServerByName, originOf } from '../environment';

const DISCOVERY_SERVER = e2eServerByName('discovery');
const DISCOVERY_ORIGIN = originOf(DISCOVERY_SERVER);
const CONSOLE_LOG = DISCOVERY_SERVER.consoleLog;
const EVIDENCE_DIR = fileURLToPath(
  new URL('../../../../docs/testing/evidence/discovery/phase-5-e2e/', import.meta.url),
);

const PASSWORD = 'Correct-Horse-91';
const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

let ipCounter = 0;

/** A client IP of its own for every account, so rate limits never count two accounts together. */
function freshIp(): string {
  ipCounter += 1;

  return `10.240.${String(ipCounter >> 8)}.${String(ipCounter & 255)}`;
}

interface ConsoleEmail {
  to: string;
  subject: string;
  text: string;
}

function consoleText(): string {
  try {
    return readFileSync(CONSOLE_LOG, 'utf8');
  } catch {
    return '';
  }
}

function consoleEmails(): ConsoleEmail[] {
  return consoleText()
    .split(/\r?\n/)
    .map((line) => line.replace(ANSI_COLOR, '').replace(/^\S+ dev: /, ''))
    .join('\n')
    .split('--- Email (not sent) ---')
    .slice(1)
    .map((block) => {
      const body = block.split('------------------------')[0] ?? '';
      const to = /^To: (.+)$/m.exec(body)?.[1]?.trim() ?? '';
      const subject = /^Subject: (.+)$/m.exec(body)?.[1]?.trim() ?? '';

      return { to, subject, text: body };
    });
}

async function verificationLink(email: string): Promise<string> {
  let link = '';

  await expect
    .poll(
      () => {
        for (const mail of consoleEmails()) {
          if (mail.to.toLowerCase() !== email.toLowerCase()) continue;

          if (!mail.subject.includes('Confirm')) continue;
          const match = /https?:\/\/\S+/.exec(mail.text);

          if (match) {
            link = match[0];

            return true;
          }
        }

        return false;
      },
      { message: `the verification email for ${email}`, timeout: 30_000 },
    )
    .toBe(true);

  return link;
}

export interface SearchSession {
  id: string;
  status: string;
}

export interface SearchEvaluation {
  pair: string;
  timeframe: string;
  from: string;
  to: string;
  capitalUsd: number;
  feePercent: number;
  slippageBps: number;
}

export interface SearchRetestSource {
  sourceSessionId: string;
  sourceCandidateId: string;
  strategyName: string;
  rules: string[];
  libraryMatch: { strategyId: string; version: string } | null;
  definition: unknown;
  evaluation: SearchEvaluation;
}

export interface SearchSaveResponse {
  strategy: { id: string; version: string };
}

export interface BacktestRequestPayload extends SearchEvaluation {
  strategyId: string | null;
  unsavedDefinition: unknown;
  unsavedRules: string[];
}

/** Creates an account through real Auth, verifies its email, and signs the page in. */
export async function createDiscoveryAccount(
  page: Page,
): Promise<{ userId: string; email: string }> {
  const email = `discovery-${randomUUID()}@example.test`;
  const ip = freshIp();

  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': ip });
  const api = await request.newContext({
    baseURL: DISCOVERY_ORIGIN,
    extraHTTPHeaders: { Origin: DISCOVERY_ORIGIN, 'x-forwarded-for': ip },
  });

  const signUp = await api.post('/api/auth/sign-up/email', {
    data: { name: 'Discovery E2E', email, password: PASSWORD, callbackURL: '/discovery' },
  });

  // Setup, not a check of the test case: Better Auth answers 200 when it creates the account.
  expect(signUp.status(), `sign-up answered ${String(signUp.status())}`).toBe(200);
  await api.dispose();

  await page.goto(await verificationLink(email));
  await expect(page.getByRole('heading', { name: 'Discovery', level: 1 })).toBeVisible();

  const rows = await searchSql<{ id: string }>('SELECT id FROM "user" WHERE email = $1', [email]);
  const userId = rows[0]?.id;

  if (userId === undefined) throw new Error('The account row is missing.');

  return { userId, email };
}

/** Pins one RSI candidate on the deterministic candle source, then reserves and starts a Search. */
export async function previewAndStart(page: Page, candidates = 10): Promise<SearchSession> {
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await page.goto('/discovery');
  await expect(page.getByRole('heading', { name: 'Discovery', level: 1 })).toBeVisible();

  await page.getByRole('radio', { name: /^Random / }).check();
  await page.getByText('Advanced settings', { exact: true }).click();
  await page.getByLabel('Seed', { exact: true }).fill('7');
  await page.getByLabel('Top-K limit', { exact: true }).fill('10');

  for (const label of ['Moving Average (MA)', 'Bollinger Bands', 'Support / Resistance']) {
    const box = page.getByRole('checkbox', { name: label, exact: true });

    if (await box.isChecked()) await box.uncheck();
  }
  await page.getByRole('checkbox', { name: 'RSI', exact: true }).check();

  for (const [label, value] of [
    ['Period (bars)', '14'],
    ['Oversold threshold', '30'],
    ['Overbought threshold', '70'],
  ] as const) {
    const removals = page.locator(`button[aria-label$=" from ${label}"]`);
    const existing = await removals.count();

    for (let index = 0; index < existing; index += 1) await removals.first().click();
    await page.getByRole('spinbutton', { name: `Add value to ${label}`, exact: true }).fill(value);
    await page.getByRole('button', { name: `Add to ${label}`, exact: true }).click();
  }

  for (const label of ['Search time', 'Rounds without improvement']) {
    const box = page.getByRole('checkbox', { name: label, exact: true });

    if (await box.isChecked()) await box.uncheck();
  }
  await page.getByRole('checkbox', { name: 'Candidates evaluated', exact: true }).check();
  await page
    .getByRole('spinbutton', { name: 'Candidates evaluated', exact: true })
    .fill(String(candidates));

  await page.getByRole('combobox', { name: 'Pair', exact: true }).click();
  await page.getByRole('option', { name: 'BTCUSDT', exact: true }).click();
  await page.getByRole('combobox', { name: 'Timeframe', exact: true }).click();
  await page.getByRole('option', { name: '5m', exact: true }).click();
  await page.getByLabel('From', { exact: true }).fill('2025-05-01');
  await page.getByLabel('To', { exact: true }).fill('2025-05-15');
  await page.getByLabel('Capital (USD)', { exact: true }).fill('100');
  await page.getByLabel('Fee (%)', { exact: true }).fill('0.08');
  await page.getByLabel('Slippage (bps)', { exact: true }).fill('5');
  await page.clock.resume();

  const startButton = page.getByRole('button', { name: 'Start search', exact: true });

  await expect(startButton).toBeEnabled({ timeout: 30_000 });
  const startResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/search/sessions') && response.request().method() === 'POST',
  );

  await startButton.click();
  const started = (await (await startResponse).json()) as {
    session: { id: string; status: string };
  };

  return started.session;
}

/** Opens the first ranked candidate from the Leaderboard. */
export async function openFirstCandidate(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /^Inspect / })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

/** Runs SQL on the Discovery E2E database only. */
export async function searchSql<Row extends QueryResultRow>(
  sql: string,
  parameters: unknown[] = [],
): Promise<Row[]> {
  loadEnv();
  const client = new pg.Client({ connectionString: e2eDatabase(DISCOVERY_SERVER).url });

  await client.connect();

  try {
    return (await client.query<Row>(sql, parameters)).rows;
  } finally {
    await client.end();
  }
}

/** Saves a full-page screenshot of the current screen at the two evidence viewports. */
export async function captureEvidence(page: Page, name: string): Promise<void> {
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
    await page.screenshot({
      path: `${EVIDENCE_DIR}${name}-${String(width)}x${String(height)}.png`,
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

/**
 * `test` with one client IP per test, sent on every request of the page's browser context.
 * The access spec opens a second context and `createDiscoveryAccount` sets that context's own IP.
 */
export const test = base.extend<{ discoveryIp: string }>({
  discoveryIp: ['', { option: true }],
  extraHTTPHeaders: async ({ discoveryIp }, provide) =>
    provide({ 'x-forwarded-for': discoveryIp || freshIp() }),
});

export { expect };
