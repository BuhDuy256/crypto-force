// Checks core WebSocket E2E flows through real API, Better Auth and _market_data_ws_test DB:
// live candle/summary updates with zero extra API REST calls, timeframe and pair isolation,
// pause/resume (0 WS while paused, REST-only switches) and visibilitychange (live/stale/paused),
// upstream unavailable and partial backfill recovery, multi-tab independence with 4-tab limit (4429)
// and sign-out revocation (4401), invalid tick rejection, focus retention, live region quietness,
// 15s/30s/120s boundaries under +60s and -60s wall-clock skew, and 30s/120s/300s closed-candle
// OHLCV reconciliation against ws-reference-dataset.json without synthesizing real market gaps.
// Run: pnpm --filter @crypto-force/web exec playwright test --config playwright.market-data-ws.config.ts --workers=1.
// Expected values: docs/testing/test-scopes/TS-002-market-data/websocket-verification.md.
// Verified mutations: ui-live-before-backfill-complete, ui-paused-reports-reconnecting,
// ui-retry-cap-240s, and ui-skip-reconnect-backfill all fail behavioral assertions in this suite
// (apps/api/perf/market-data/ws-mutations.mjs).
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const referenceDataset = JSON.parse(
  readFileSync(
    new URL('../../../api/test/market-data/ws-reference-dataset.json', import.meta.url),
    'utf8',
  ),
) as {
  realMarketGap: { missingOpenTime: number };
  recoveryClosedCandles1m: {
    openTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    isClosed: boolean;
  }[];
};

const control = 'http://127.0.0.1:3018';
const password = 'Correct-Horse-91';
// Matches REPLAY_NOW in market-data-ws-server.ts: openTime of the 519th 5m candle.
const OPEN_5M_TIME = 1735845000000;
const OPEN_15M_TIME = 1735844400000;

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(`${control}/__ws/reset`)).status()).toBe(200);
  const email = `ws-${randomUUID()}@example.test`;
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  const signup = await page.request.post('/api/auth/sign-up/email', {
    headers: { 'x-forwarded-for': ip },
    data: { name: 'Live Reader', email, password, callbackURL: '/realtime' },
  });

  expect(signup.status()).toBe(200);
  let messages: string[] = [];

  await expect
    .poll(async () => {
      messages = (await (await request.get(`${control}/__ws/mail`)).json()) as string[];

      return messages.some((text) => text.includes('/verify-email?'));
    })
    .toBe(true);
  const link = messages.at(-1)?.match(/https?:\/\/[^\s]+\/verify-email\?[^\s]+/)?.[0];

  if (!link) throw new Error('The test server did not capture a verification link.');
  const verification = await page.request.get(link, { maxRedirects: 0 });

  expect(verification.status()).toBe(302);
});

test.afterEach(async ({ request }) => {
  const ledger = (await (await request.get(`${control}/__ws/ledger`)).json()) as {
    unexpected: string[];
  };

  expect(ledger.unexpected).toEqual([]);
});

async function emitUpstream(request: APIRequestContext, body: unknown) {
  expect((await request.post(`${control}/__ws/emit`, { data: body })).status()).toBe(200);
}

async function readLedger(request: APIRequestContext) {
  return (await (await request.get(`${control}/__ws/ledger`)).json()) as {
    apiRestRequests: string[];
    restLedger: string[];
    activeClientWs: number;
  };
}

async function selectTimeframe(page: Page, chart: number, value: string) {
  await page.getByRole('combobox', { name: `Timeframe for chart ${String(chart)}` }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

async function selectPair(page: Page, value: string) {
  await page.getByRole('combobox', { name: 'Pair' }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

async function openRealtimeLive(page: Page) {
  await page.goto('/realtime');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('618.00');
  await expect(page.getByLabel('Last price', { exact: true })).toContainText('618.00');
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
}

test('updates open candle, sidebar ticker and closes a candle without extra API REST requests', async ({
  page,
  request,
}) => {
  await openRealtimeLive(page);
  const initialApiRestCount = (await readLedger(request)).apiRestRequests.length;

  await emitUpstream(request, {
    stream: 'btcusdt@kline_5m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 50_000,
      s: 'BTCUSDT',
      k: {
        t: OPEN_5M_TIME,
        i: '5m',
        o: '618.00',
        h: '625.50',
        l: '617.00',
        c: '624.25',
        v: '540.5',
        x: true,
      },
    },
  });
  await emitUpstream(request, {
    stream: 'btcusdt@ticker',
    data: { e: '24hrTicker', E: OPEN_5M_TIME + 50_100, s: 'BTCUSDT', c: '624.25', P: '1.50' },
  });

  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('624.25');
  await expect(page.getByLabel('Last price', { exact: true })).toContainText('624.25');
  expect((await readLedger(request)).apiRestRequests.length).toBe(initialApiRestCount);
});

test('switches one chart timeframe without interrupting other charts and discards stale pair ticks before applying new pair ticks', async ({
  page,
  request,
}) => {
  await openRealtimeLive(page);

  await selectTimeframe(page, 1, '1m');
  await emitUpstream(request, {
    stream: 'btcusdt@kline_15m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 60_000,
      s: 'BTCUSDT',
      k: {
        t: OPEN_15M_TIME,
        i: '15m',
        o: '618.00',
        h: '630.00',
        l: '617.00',
        c: '629.50',
        v: '541',
        x: false,
      },
    },
  });
  await expect(page.getByLabel('Chart 2 values', { exact: true })).toContainText('629.50');

  await selectPair(page, 'ETHUSDT');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('718.00');

  // Emit a stale BTCUSDT tick followed by a valid ETHUSDT tick to prove ordered delivery and rejection.
  await emitUpstream(request, {
    stream: 'btcusdt@kline_1m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 65_000,
      s: 'BTCUSDT',
      k: {
        t: 1735720680000,
        i: '1m',
        o: '618.00',
        h: '619.00',
        l: '617.00',
        c: '618.75',
        v: '528',
        x: false,
      },
    },
  });
  await emitUpstream(request, {
    stream: 'ethusdt@kline_1m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 65_100,
      s: 'ETHUSDT',
      k: {
        t: OPEN_5M_TIME + 240_000,
        i: '1m',
        o: '718.00',
        h: '726.00',
        l: '717.00',
        c: '725.50',
        v: '529',
        x: false,
      },
    },
  });
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('725.50');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).not.toContainText('618.75');
});

test('closes WebSocket on pause without disconnect alerts, uses REST only while paused, starts sync on resume, and handles visibilitychange across live, paused and disrupted states', async ({
  page,
  request,
}) => {
  await openRealtimeLive(page);

  // MK-126 branch (a): tab hidden while live with fresh signal (<15s) then visible -> 0 extra REST calls.
  const restBeforeLiveVisible = (await readLedger(request)).apiRestRequests.length;

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect((await readLedger(request)).apiRestRequests.length).toBe(restBeforeLiveVisible);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );

  await page.getByRole('button', { name: /Pause|Tạm dừng/i }).click();
  await expect(page.getByTestId('realtime-connection-status')).toContainText(/Paused|Đã tạm dừng/i);
  await expect.poll(async () => (await readLedger(request)).activeClientWs).toBe(0);

  // MK-126 branch (c): tab hidden while paused then visible -> remains Paused with 0 WS and 0 REST calls.
  const restBeforePausedVisible = (await readLedger(request)).apiRestRequests.length;

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect((await readLedger(request)).apiRestRequests.length).toBe(restBeforePausedVisible);
  expect((await readLedger(request)).activeClientWs).toBe(0);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(/Paused|Đã tạm dừng/i);

  // Upstream drop while paused must not show a disconnect warning.
  expect((await request.post(`${control}/__ws/upstream-drop`)).status()).toBe(200);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(/Paused|Đã tạm dừng/i);

  // Switching timeframe while paused calls REST for 1m and opens 0 WebSocket connections.
  const restBeforeSwitch = (await readLedger(request)).apiRestRequests.length;

  await selectTimeframe(page, 1, '1m');
  await expect
    .poll(async () => {
      const ledger = await readLedger(request);

      return (
        ledger.activeClientWs === 0 &&
        ledger.apiRestRequests
          .slice(restBeforeSwitch)
          .some((url) => url.includes('/candles') && url.includes('timeframe=1m'))
      );
    })
    .toBe(true);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(/Paused|Đã tạm dừng/i);

  // Resuming opens WebSocket and starts backfill within 1000 ms, then returns to live.
  const restBeforeResume = (await readLedger(request)).apiRestRequests.length;

  await page.getByRole('button', { name: /Resume|Tiếp tục/i }).click();
  await expect
    .poll(async () => (await readLedger(request)).apiRestRequests.length, { timeout: 1000 })
    .toBeGreaterThan(restBeforeResume);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );

  // MK-126 branch (b): tab hidden when connection/upstream is disrupted then visible -> starts backfill <= 1000 ms.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(
    (
      await request.post(`${control}/__ws/client-ws-control`, {
        data: { dropActiveClients: true },
      })
    ).status(),
  ).toBe(200);
  const restBeforeDisruptedVisible = (await readLedger(request)).apiRestRequests.length;

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect
    .poll(async () => (await readLedger(request)).apiRestRequests.length, { timeout: 1000 })
    .toBeGreaterThan(restBeforeDisruptedVisible);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
});

test('shows unavailable on upstream drop without sentinel details, shows syncing while REST backfill is held, and recovers after partial backfill failure', async ({
  page,
  request,
}) => {
  await openRealtimeLive(page);

  // Clear cache and hold backfill so reconnect backfill hits the held REST gate deterministically.
  expect(
    (
      await request.post(`${control}/__ws/rest-control`, {
        data: { clearCache: true, holdBackfill: true },
      })
    ).status(),
  ).toBe(200);
  expect((await request.post(`${control}/__ws/upstream-drop`)).status()).toBe(200);

  // First: upstream unavailable must not leak sentinel text.
  await expect(page.getByTestId('realtime-connection-status')).not.toContainText(
    'Private upstream sentinel.',
  );
  // Once upstream reconnects while backfill is held, status must be strictly Syncing (not Live).
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Syncing|Đang đồng bộ/i,
  );
  await expect(page.getByTestId('realtime-connection-status')).not.toContainText(
    /Live|Đang trực tiếp/i,
  );

  // Fail 5m backfill to verify partial sync warning while retaining existing data.
  expect(
    (
      await request.post(`${control}/__ws/rest-control`, {
        data: { clearCache: true, failTimeframe: '5m', holdBackfill: false },
      })
    ).status(),
  ).toBe(200);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Sync incomplete|Đồng bộ chưa xong/i,
  );
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('618.00');

  // Manual resync recovers once 5m succeeds again.
  expect(
    (
      await request.post(`${control}/__ws/rest-control`, {
        data: { clearCache: true, failTimeframe: null },
      })
    ).status(),
  ).toBe(200);
  await page.getByRole('button', { name: /Resync|Đồng bộ lại/i }).click();
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
});

test('keeps two tabs independent, warns on the 5th tab without disconnecting tabs 1 to 4, and blocks all tabs on sign-out', async ({
  context,
  page,
}) => {
  await openRealtimeLive(page);

  const tabs: Page[] = [page];

  for (let index = 0; index < 3; index += 1) {
    const extra = await context.newPage();

    await openRealtimeLive(extra);
    tabs.push(extra);
  }

  // Tab 2 switching pair must not change Tab 1.
  const secondTab = tabs[1];

  if (!secondTab) throw new Error('Expected a second Realtime tab.');
  await selectPair(secondTab, 'ETHUSDT');
  await expect(secondTab.getByLabel('Chart 1 values', { exact: true })).toContainText('718.00');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('618.00');

  // Tab 5 hits the 4-tab per-account limit without interrupting tabs 1-4.
  const fifth = await context.newPage();

  await fifth.goto('/realtime');
  await expect(fifth.getByTestId('realtime-connection-status')).toContainText(/limit|giới hạn/i);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
  await fifth.close();

  // Signing out closes all remaining tabs within 5s and shows sign-in gate.
  const signOut = await page.request.post('/api/auth/sign-out', {
    headers: { origin: 'http://localhost:5186' },
    data: {},
  });

  expect(signOut.status()).toBe(200);

  for (const tab of tabs) {
    await expect(tab.getByRole('heading', { name: /Sign in/i })).toBeVisible({ timeout: 5000 });
  }
});

test('drops invalid candle and summary ticks before applying a valid tick, preserves focus, keeps status region quiet on ticks and hides ms latency', async ({
  page,
  request,
}) => {
  await openRealtimeLive(page);
  const pauseButton = page.getByRole('button', { name: /Pause|Tạm dừng/i });

  await pauseButton.focus();

  await page.evaluate(() => {
    const region = document.querySelector('[role="status"], [role="alert"]');

    (window as unknown as { __statusChanges?: number }).__statusChanges = 0;

    if (region) {
      new MutationObserver(() => {
        (window as unknown as { __statusChanges: number }).__statusChanges += 1;
      }).observe(region, { childList: true, characterData: true, subtree: true });
    }
  });

  // Invalid candle (high < low) and invalid summary (lastPrice = 0), followed by a valid 5m tick.
  await emitUpstream(request, {
    stream: 'btcusdt@kline_5m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 70_000,
      s: 'BTCUSDT',
      k: {
        t: OPEN_5M_TIME,
        i: '5m',
        o: '620.00',
        h: '615.00',
        l: '621.00',
        c: '620.00',
        v: '10',
        x: false,
      },
    },
  });
  await emitUpstream(request, {
    stream: 'btcusdt@ticker',
    data: { e: '24hrTicker', E: OPEN_5M_TIME + 70_100, s: 'BTCUSDT', c: '0', P: '1.25' },
  });
  await emitUpstream(request, {
    stream: 'btcusdt@kline_5m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 70_200,
      s: 'BTCUSDT',
      k: {
        t: OPEN_5M_TIME,
        i: '5m',
        o: '618.00',
        h: '623.00',
        l: '617.00',
        c: '622.50',
        v: '535',
        x: false,
      },
    },
  });

  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('622.50');
  await expect(page.getByLabel('Last price', { exact: true })).toContainText('618.00');
  await expect(pauseButton).toBeFocused();
  await expect(page.getByTestId('realtime-connection-status')).not.toContainText(/\d+\s*ms/i);
  const statusMutations = await page.evaluate(
    () => (window as unknown as { __statusChanges?: number }).__statusChanges ?? -1,
  );

  expect(statusMutations).toBe(0);
});

test('enforces 15s stale and 30s reset boundaries despite wall-clock skew, stops auto-retry at 120s and locks manual reconnect button while connecting', async ({
  page,
  request,
}) => {
  await page.clock.install({ time: new Date(1735845300000) });
  expect(
    (
      await request.post(`${control}/__ws/client-ws-control`, {
        data: { pauseServerHeartbeats: true },
      })
    ).status(),
  ).toBe(200);
  await openRealtimeLive(page);

  // Anchor the signal clock with a fresh ticker frame, then pause the page clock immediately.
  await emitUpstream(request, {
    stream: 'btcusdt@ticker',
    data: { e: '24hrTicker', E: OPEN_5M_TIME + 75_000, s: 'BTCUSDT', c: '619.00', P: '1.00' },
  });
  await expect(page.getByLabel('Last price', { exact: true })).toContainText('619.00');
  await page.clock.pauseAt(new Date(1735845305000));
  // Re-emit at the paused clock so staleTimer (15,000 ms) and resetTimer (30,000 ms) anchor at T=0.
  await emitUpstream(request, {
    stream: 'btcusdt@ticker',
    data: { e: '24hrTicker', E: OPEN_5M_TIME + 75_100, s: 'BTCUSDT', c: '619.25', P: '1.00' },
  });
  await expect
    .poll(async () => {
      await page.clock.runFor(0);

      return page.getByLabel('Last price', { exact: true }).textContent();
    })
    .toContain('619.25');

  // Shifting wall-clock Date.now by +60s and -60s must not trigger false stale state on monotonic clock.
  await page.clock.setSystemTime(new Date(1735845365000));
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
  await page.clock.setSystemTime(new Date(1735845245000));
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );

  // 14,999 ms without frames stays Live; 15,000 ms and 15,001 ms transition to Stale data (W11).
  await page.clock.runFor(14_999);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Stale data|Dữ liệu cũ/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Stale data|Dữ liệu cũ/i,
  );

  // Receiving a valid frame before 30,000 ms returns to Live and resets the silence timer at T=0.
  await emitUpstream(request, {
    stream: 'btcusdt@ticker',
    data: { e: '24hrTicker', E: OPEN_5M_TIME + 80_000, s: 'BTCUSDT', c: '620.00', P: '1.00' },
  });
  await expect
    .poll(async () => {
      await page.clock.runFor(0);

      return page.getByLabel('Last price', { exact: true }).textContent();
    })
    .toContain('620.00');
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );

  // Reject subsequent WS upgrades so 30,000 ms silence reset enters reconnecting and hits 120s cap.
  expect(
    (
      await request.post(`${control}/__ws/client-ws-control`, {
        data: { rejectUpgrade: true },
      })
    ).status(),
  ).toBe(200);

  await page.clock.runFor(29_999);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Stale data|Dữ liệu cũ/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /retrying|đang thử lại/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /retrying|đang thử lại/i,
  );

  // At 119,999 ms from disconnect start (already advanced 1 ms above), still retrying; at 120,000 ms and 120,001 ms, stops auto-retry (W11).
  await page.clock.runFor(119_998);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /retrying|đang thử lại/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Mất kết nối hoàn toàn/i,
  );
  await page.clock.runFor(1);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Mất kết nối hoàn toàn/i,
  );

  // Hold upgrade on manual reconnect to verify the Reconnect button disables during the attempt.
  expect(
    (
      await request.post(`${control}/__ws/client-ws-control`, {
        data: { rejectUpgrade: false, holdUpgrade: true, pauseServerHeartbeats: false },
      })
    ).status(),
  ).toBe(200);
  await page.clock.resume();
  const reconnectButton = page.getByRole('button', { name: /Reconnect|Kết nối lại/i });

  await reconnectButton.click();
  await expect(reconnectButton).toBeDisabled();

  expect(
    (
      await request.post(`${control}/__ws/client-ws-control`, {
        data: { holdUpgrade: false },
      })
    ).status(),
  ).toBe(200);
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );
});

test('isolates initial chart errors from stray WS ticks, reconciles after 30s/120s/300s disconnects without synthesizing real gaps, and resets on reload', async ({
  page,
  request,
}) => {
  expect(
    (
      await request.post(`${control}/__ws/rest-control`, {
        data: { clearCache: true, failTimeframe: '5m' },
      })
    ).status(),
  ).toBe(200);

  await page.goto('/realtime');
  const chart1 = page.getByRole('region', { name: 'Chart 1', exact: true });

  await expect(chart1.getByRole('status')).toHaveText('Cannot load candle history.');
  await expect(page.getByLabel('Chart 2 values', { exact: true })).toContainText('618.00');

  // Emitting a live 5m tick while Chart 1 failed initial REST load must not draw a stray candle.
  await emitUpstream(request, {
    stream: 'btcusdt@kline_5m',
    data: {
      e: 'kline',
      E: OPEN_5M_TIME + 90_000,
      s: 'BTCUSDT',
      k: {
        t: OPEN_5M_TIME,
        i: '5m',
        o: '618.00',
        h: '699.00',
        l: '617.00',
        c: '699.00',
        v: '550',
        x: false,
      },
    },
  });
  await expect(chart1.getByRole('status')).toHaveText('Cannot load candle history.');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toHaveCount(0);

  // Retrying Chart 1 after source recovery loads history and joins live updates.
  expect(
    (
      await request.post(`${control}/__ws/rest-control`, {
        data: { clearCache: true, failTimeframe: null },
      })
    ).status(),
  ).toBe(200);
  await chart1.getByRole('button', { name: 'Retry chart 1', exact: true }).click();
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('618.00');
  await expect(page.getByTestId('realtime-connection-status')).toContainText(
    /Live|Đang trực tiếp/i,
  );

  // Observe market-data:apply marks (useCandlestickChart calls performance.clearMarks immediately after mark).
  await page.evaluate(() => {
    const win = window as unknown as { __last1mApply?: unknown };

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name !== 'market-data:apply') continue;
        const detail = (
          entry as PerformanceEntry & { detail?: { pair?: string; timeframe?: string } }
        ).detail;

        if (detail?.pair === 'BTCUSDT' && detail.timeframe === '1m') {
          win.__last1mApply = detail;
        }
      }
    }).observe({ type: 'mark' });
  });

  // Switch Chart 1 to 1m and reconcile across 30s, 120s and 300s simulated disconnects.
  await selectTimeframe(page, 1, '1m');
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('618.00');

  for (const outageMs of [30_000, 120_000, 300_000]) {
    const restBefore = (await readLedger(request)).apiRestRequests.length;

    expect(
      (
        await request.post(`${control}/__ws/client-ws-control`, {
          data: { advanceReplayMs: outageMs, dropActiveClients: true },
        })
      ).status(),
    ).toBe(200);
    await expect
      .poll(async () => (await readLedger(request)).apiRestRequests.length)
      .toBeGreaterThan(restBefore);
    await expect(page.getByTestId('realtime-connection-status')).toContainText(
      /Live|Đang trực tiếp/i,
    );
  }

  // Reconcile applied 1m closed candles on Chart 1 against ws-reference-dataset.json (QA-17 & MK-35).
  await expect(page.getByLabel('Chart 1 values', { exact: true })).toContainText('624.00');
  const last1mApply = await page.evaluate(() => {
    return (
      (
        window as unknown as {
          __last1mApply?: {
            candles: { time: number; open: number; high: number; low: number; close: number }[];
            volume: { time: number; value: number }[];
          };
        }
      ).__last1mApply ?? { candles: [], volume: [] }
    );
  });

  expect(last1mApply.candles.length).toBe(500);

  // 1. Strictly increasing openTimes (0 duplicates).
  for (let idx = 1; idx < last1mApply.candles.length; idx += 1) {
    const prev = last1mApply.candles[idx - 1];
    const curr = last1mApply.candles[idx];

    expect(curr?.time).toBeGreaterThan(prev?.time ?? 0);
  }
  // 2. Real market gap openTime (1735720800000) is NOT synthesized (MK-35).
  expect(
    last1mApply.candles.some(
      (candle) => candle.time * 1000 === referenceDataset.realMarketGap.missingOpenTime,
    ),
  ).toBe(false);

  // 3. Every reference closed candle in recoveryClosedCandles1m is present with exact OHLCV (0 missing, 0 mismatch).
  for (const expectedCandle of referenceDataset.recoveryClosedCandles1m) {
    const actualCandle = last1mApply.candles.find(
      (candle) => candle.time * 1000 === expectedCandle.openTime,
    );
    const actualVolume = last1mApply.volume.find(
      (point) => point.time * 1000 === expectedCandle.openTime,
    );

    expect(actualCandle).toEqual({
      time: expectedCandle.openTime / 1000,
      open: expectedCandle.open,
      high: expectedCandle.high,
      low: expectedCandle.low,
      close: expectedCandle.close,
    });
    expect(actualVolume?.value).toBe(expectedCandle.volume);
  }

  // Reload after changing pair and pausing must reset to default BTCUSDT 4 charts in Live state.
  await selectPair(page, 'ETHUSDT');
  await page.getByRole('button', { name: /Pause|Tạm dừng/i }).click();
  await expect(page.getByTestId('realtime-connection-status')).toContainText(/Paused|Đã tạm dừng/i);

  await page.reload();
  await openRealtimeLive(page);
  await expect(page.getByRole('combobox', { name: 'Pair' })).toHaveText('BTCUSDT');

  for (const [index, tf] of ['5m', '15m', '1h', '4h'].entries()) {
    await expect(
      page.getByRole('combobox', { name: `Timeframe for chart ${String(index + 1)}` }),
    ).toHaveText(tf);
  }
});
