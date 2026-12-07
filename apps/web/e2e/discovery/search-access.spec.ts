// Owner isolation and expiry for the real Search API.
// Every session, audit, candle, Re-test, and Save request from another account returns the same
// 404 body as a missing ID.
// An expired session stops answering every route before physical cleanup.
// A saved Library copy and the zero manual runs survive that expiry.
//
// Environment: Playwright opens the isolated Discovery server on port 5188.
// `playwright.discovery.config.ts` starts that server.
// The server runs the real Web, API, Worker, and PostgreSQL.
// It also runs the deterministic local Binance kline stub from `e2e/server.ts`.
// The second account is a separate browser context with its own client IP.
// These tests use no Page.route API double, no MSW, and no live Binance.
// The shared candle stub is a network substitute.
// `fixtures.ts` records the fault that makes that substitute observable.
// Run with the command in `playwright.discovery.config.ts`.
// Do not run the default suite.
// Expected results come from `docs/UCs/discovery.md` (owner isolation, expiry, Library copy) and
// the task plan.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createDiscoveryAccount, expect, previewAndStart, searchSql, test } from './fixtures';

const ORIGIN = 'http://localhost:5188';

test('isolates owners and denies expired data before cleanup', async ({ page, browser }) => {
  const a = await createDiscoveryAccount(page);
  const s = await previewAndStart(page, 10);

  await expect(page.locator('[data-search-session]')).toHaveAttribute(
    'data-search-status',
    'completed',
    { timeout: 120_000 },
  );

  const rows = await searchSql<{ id: string }>(
    'SELECT id FROM search_candidates WHERE session_id = $1 AND state = $2 ORDER BY sequence LIMIT 1',
    [s.id, 'accepted_success'],
  );

  expect(rows).toHaveLength(1);
  const candidate = rows[0]?.id;

  if (candidate === undefined) throw new Error('The accepted candidate is missing.');
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const b = await other.newPage();

  await createDiscoveryAccount(b);

  const request = async (actor: Page, sessionId: string, action: string) => {
    const mutation = action.endsWith('/save') || action.endsWith('/retest');

    return actor.request.fetch(`${ORIGIN}/api/search/sessions/${sessionId}${action}`, {
      method: mutation ? 'POST' : 'GET',
      headers: { Origin: ORIGIN },
      ...(mutation ? { data: action.endsWith('/save') ? { name: 'Expired copy' } : {} } : {}),
    });
  };
  const actions = [
    '',
    '/audit?atEventRevision=1',
    '/candles',
    `/candidates/${candidate}/retest`,
    `/candidates/${candidate}/save`,
  ];

  for (const action of actions) {
    const foreign = await request(b, s.id, action);
    const missing = await request(b, randomUUID(), action);

    expect(foreign.status()).toBe(404);
    expect(await foreign.json()).toEqual(await missing.json());
  }

  const saved = await request(page, s.id, `/candidates/${candidate}/save`);

  expect(saved.status()).toBe(201);
  const copy = (await saved.json()) as { strategy: { id: string } };
  const notices = await page.request.get(`${ORIGIN}/api/search/notifications?unreadOnly=true`);
  const event = ((await notices.json()) as { items: Array<{ sessionId: string }> }).items.find(
    (item) => item.sessionId === s.id,
  );

  expect(event).toBeDefined();
  await page.reload();
  expect(
    (
      (await (
        await page.request.get(`${ORIGIN}/api/search/notifications?unreadOnly=true`)
      ).json()) as { items: unknown[] }
    ).items,
  ).toContainEqual(event);

  await searchSql(
    "UPDATE search_sessions SET ended_at = statement_timestamp() - interval '31 days', expires_at = statement_timestamp() - interval '1 day' WHERE id = $1",
    [s.id],
  );

  for (const action of actions) expect((await request(page, s.id, action)).status()).toBe(404);
  expect(
    await searchSql<{ expired: boolean }>(
      'SELECT expires_at < statement_timestamp() AS expired FROM search_sessions WHERE id = $1',
      [s.id],
    ),
  ).toEqual([{ expired: true }]);

  expect((await page.request.get(`${ORIGIN}/api/strategies/${copy.strategy.id}`)).status()).toBe(
    200,
  );
  expect(
    (
      await searchSql<{ n: number }>(
        'SELECT count(*)::int AS n FROM backtest_runs WHERE user_id = $1',
        [a.userId],
      )
    )[0]?.n,
  ).toBe(0);
  await other.close();
});
