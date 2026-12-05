# Task 38: Playwright E2E and Architecture

Read this file to learn the steps of Task 38, which verifies the real Discovery flow and reconciles the implemented architecture.

**Type:** Code

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/discovery.md` (Search, candidate actions, and history)
- `docs/conventions/testware.md`, `docs/conventions/docs.md`, `docs/conventions/architecture.md`
- `docs/architecture/15-search.md` (artifact and generator boundaries)
- `docs/architecture/20-state-machine.md` (Search lifecycle and recovery)
- `docs/architecture/21-database.md` (Search schema and cleanup)
- `docs/architecture/22-api-endpoints.md` (Search HTTP and WebSocket)
- `docs/architecture/23-security.md` (Search security)
- `docs/architecture/30-decisions.md` (Search ADRs)
- `plan/phase-5-design.md` (the heading `Verification gate`), `plan/phase-5-wave-2-design.md`
- `apps/web/e2e/discovery/system-harness.ts`, `apps/web/e2e/server.ts`, `apps/web/e2e/environment.ts`
- `.agents/skills/write-architecture-doc/SKILL.md`, `.agents/skills/playwright-cli/SKILL.md`, `.agents/skills/review-change/SKILL.md`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/web/playwright.discovery.config.ts`, `apps/web/e2e/discovery/fixtures.ts`
- Test: `apps/web/e2e/discovery/search-flow.spec.ts`, `apps/web/e2e/discovery/search-access.spec.ts`
- Change: `docs/architecture/15-search.md`, `docs/architecture/20-state-machine.md`, `docs/architecture/21-database.md`, `docs/architecture/22-api-endpoints.md`, `docs/architecture/23-security.md`, `docs/architecture/30-decisions.md`
- Evidence: `docs/testing/evidence/discovery/phase-5-e2e/manifest.json` and screenshots/traces from these two specs
- Change: `docs/testing/evidence/README.md` (evidence link)

**Interfaces:**

```ts
// e2e/discovery/fixtures.ts: real Auth and Search; no page.route API doubles
export function createDiscoveryAccount(page: Page): Promise<{ userId: string; email: string }>;
export function previewAndStart(page: Page, candidates?: number): Promise<SearchSession>;
export function searchSql<Row extends import('pg').QueryResultRow>(sql: string, parameters?: unknown[]): Promise<Row[]>;
export { test, expect } from '@playwright/test';
```

`createDiscoveryAccount` signs up through real Auth and verifies the console email link. It sets the issued cookies in the browser context. Query the account ID by its generated email. Use a unique forwarded client IP as the existing Auth fixtures do. `searchSql` connects only to the Discovery E2E database. `previewAndStart` opens `/discovery` and sets the candidate budget (default 10). It clicks Preview search and Start search, then parses the reservation response. It does not insert a Search result.

**Rules:**

- The config uses only `e2e/discovery/*.spec.ts`, Chromium, one worker, no retries, trace retain-on-failure, serviceWorkers `block`, and baseURL `http://localhost:5188`. Start `node --import tsx e2e/server.ts discovery` with the isolated setup from the system harness. Use `reuseExistingServer: false`. Build the engine before start. Do not change the default suite to start these heavier tests automatically.
- Real Worker evaluations use the deterministic local candle source. Use a finite small domain and deterministic configuration with at least one candidate that trades on that source. Reuse the RSI fixture used by the engine tests. pin the configuration in the fixture, not by searching until a good result appears. No MSW, fake Auth, direct accepted-result insertion, or live Binance calls in these specs.
- Test Re-test before a manual Run: check every carried evaluation value, definition, source link, and overlap warning. Check no manual row exists until Run. Save the same candidate, reopen Re-test, and assert its Library match with the saved semver version. Do not treat a matching label alone as proof.
- Use database row locks, command responses, and locator waits as barriers. No fixed sleeps. E2E waits may cover actual worker completion and the heartbeat recovery test, but never use elapsed wait alone as evidence of correctness.
- Add architecture text in Vietnamese with the architecture-writing skill. Cite production source or measured evidence for each implementation claim. Preserve requirement IDs, accepted defaults, and Phase 6 scope. Do not copy test logs into architecture prose.
- Reconcile artifact replay, pinned Node major, and ABI. Reconcile liveness, stop proof, terminal function, dispatch, cursors, cleanup, quarantine, and registry scope. Fix `RESTRICT` wording to non-deferrable `NO ACTION` where the Search snapshot FK is described. Cleanup/Retry protection remains the same.
- Replace the proposed queue `consume` port text with the actual `SearchJobQueue` and bootstrap's `boss.work` boundary. Document separate dispatcher and evaluate handler. State the Library match version as semver. Distinguish implemented schema, deployed migration, measured quality, and unsupported multi-instance registry. source inspection proves only the first.
- Update the existing Search ADRs for these decisions. Follow `write-architecture-doc` for a new ADR only when its trade-off is not represented by an existing Search ADR. Do not label quality targets achieved if the convergence report is absent or failed. Keep Phase 5 Active. Task 39 owns its closure decision.

**STOP when:** A required browser flow fails and needs a product change outside this task's Files. Report the exact failed assertion and owning module. Do not weaken the test.

**Forbidden:** Use stub responses as real-flow evidence. Change migrations to fix prose. Mark Phase 5 Done here.

- [x] **Step 1: Write the flow spec**

Add a Testware header and this code. The exact button labels are part of the Web tasks. use accessible labels, not positional selectors.

```ts
import { createDiscoveryAccount, previewAndStart, searchSql, test, expect } from './fixtures';
test('evaluates, saves, and hands the pinned candidate to manual Backtest', async ({ page }) => {
  const account = await createDiscoveryAccount(page); const session = await previewAndStart(page, 10);
  await expect(page.locator('[data-search-session]')).toHaveAttribute('data-search-status', 'completed');
  await page.getByRole('button', { name: 'View candidate', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  const retestResponse = page.waitForResponse((r) => r.url().endsWith('/retest') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Re-test', exact: true }).click();
  const source = await (await retestResponse).json();
  await expect(page).toHaveURL(/\/backtest/);
  await expect(page.getByText(/overlap/i).first()).toBeVisible();
  await expect(page.getByLabel('Pair', { exact: true })).toHaveValue(source.evaluation.pair);
  await expect(page.getByLabel('Timeframe', { exact: true })).toHaveValue(source.evaluation.timeframe);
  await expect(page.getByLabel('From', { exact: true })).toHaveValue(source.evaluation.from);
  await expect(page.getByLabel('To', { exact: true })).toHaveValue(source.evaluation.to);
  await expect(page.getByLabel('Capital (USD)', { exact: true })).toHaveValue(String(source.evaluation.capitalUsd));
  expect(await searchSql('SELECT id FROM backtest_runs WHERE user_id=$1', [account.userId])).toEqual([]);
  await page.goto(`/discovery?session=${session.id}`);
  await page.getByRole('button', { name: 'View candidate', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill(source.strategyName);
  const save = page.waitForResponse((r) => r.url().endsWith('/save') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click(); const saved = await (await save).json();
  const matchResponse = page.waitForResponse((r) => r.url().endsWith('/retest'));
  await page.getByRole('dialog').getByRole('button', { name: 'Re-test', exact: true }).click();
  expect((await (await matchResponse).json()).libraryMatch).toEqual({ strategyId: saved.strategy.id, version: saved.strategy.version });
  const run = page.waitForRequest((r) => r.url().endsWith('/api/backtests') && r.method() === 'POST');
  await page.getByRole('button', { name: 'Run backtest', exact: true }).click();
  const payload = (await run).postDataJSON();
  expect(payload.pair).toBe(source.evaluation.pair); expect(payload.timeframe).toBe(source.evaluation.timeframe);
  expect(payload.from).toBe(source.evaluation.from); expect(payload.to).toBe(source.evaluation.to);
  expect(payload.feePercent).toBe(source.evaluation.feePercent); expect(payload.slippageBps).toBe(source.evaluation.slippageBps);
});
```

- [x] **Step 2: Write the access spec**

Use this code with a Testware header:

```ts
import { randomUUID } from 'node:crypto';
import { createDiscoveryAccount, previewAndStart, searchSql, test, expect } from './fixtures';
test('isolates owners and denies expired data before cleanup', async ({ page, browser }) => {
  const a = await createDiscoveryAccount(page); const s = await previewAndStart(page, 10);
  await expect(page.locator('[data-search-session]')).toHaveAttribute('data-search-status', 'completed');
  const rows = await searchSql<{ id: string }>('SELECT id FROM search_candidates WHERE session_id=$1 AND state=$2 ORDER BY sequence LIMIT 1', [s.id, 'accepted_success']);
  expect(rows).toHaveLength(1); const candidate = rows[0]!.id;
  const other = await browser.newContext({ serviceWorkers: 'block' }); const b = await other.newPage(); await createDiscoveryAccount(b);
  const request = async (actor: typeof page, sessionId: string, action: string) => {
    const mutation = action.endsWith('/save') || action.endsWith('/retest');
    return actor.request.fetch('http://localhost:5188/api/search/sessions/'+sessionId+action, { method: mutation ? 'POST' : 'GET', headers: { Origin: 'http://localhost:5188' }, ...(mutation ? { data: action.endsWith('/save') ? { name: 'Expired copy' } : {} } : {}) });
  };
  const actions = ['', '/audit?atEventRevision=1', '/candles', '/candidates/'+candidate+'/retest', '/candidates/'+candidate+'/save'];
  for (const action of actions) {
    const foreign = await request(b, s.id, action); const missing = await request(b, randomUUID(), action);
    expect(foreign.status()).toBe(404); expect(await foreign.json()).toEqual(await missing.json());
  }
  const saved = await request(page, s.id, '/candidates/'+candidate+'/save'); expect(saved.status()).toBe(201); const copy = await saved.json();
  const notices = await page.request.get('http://localhost:5188/api/search/notifications?unreadOnly=true');
  const event = (await notices.json()).items.find((n: {sessionId: string}) => n.sessionId === s.id); expect(event).toBeDefined();
  await page.reload();
  expect((await (await page.request.get('http://localhost:5188/api/search/notifications?unreadOnly=true')).json()).items).toContainEqual(event);
  await searchSql("UPDATE search_sessions SET ended_at=statement_timestamp()-interval '31 days',expires_at=statement_timestamp()-interval '1 day' WHERE id=$1", [s.id]);
  for (const action of actions) expect((await request(page, s.id, action)).status()).toBe(404);
  expect((await page.request.get('http://localhost:5188/api/strategies/'+copy.strategy.id)).status()).toBe(200);
  expect((await searchSql<{n: number}>('SELECT count(*)::int AS n FROM backtest_runs WHERE user_id=$1', [a.userId]))[0]!.n).toBe(0);
  await other.close();
});
```

- [x] **Step 3: Run each spec and record evidence**

Run `pnpm db:up` and `pnpm --filter @crypto-force/engine build`.
Run `pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-flow.spec.ts --workers=1`.
Run `pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-access.spec.ts --workers=1`.
Expected: exit code 0 for each spec after red evidence on a product mutant. Record screenshots at 1440x900 and 390x844 for the Search activity, candidate dialog, and Backtest handoff. Do not run the full E2E suite.

- [x] **Step 4: Reconcile and check architecture**

Use the architecture rules. Run `pnpm check:docs` and Prettier on changed Markdown. Expected: the accepted docs baseline only and formatting exit code 0.
Run Web typecheck and scoped ESLint/Prettier for test/config files. Expected: exit code 0.
Run STE English lint on the test headers and Vietnamese lint on changed architecture using `uv run python -I` with the scripts in `.agents/skills/asd-ste100/scripts/`.
Use `review-change` with a fresh reviewer. Fix its findings and repeat only affected checks. Run `graphify update .` after test source changes.

- [x] **Step 5: Write the report file and stop**

Use `reports/task-38-playwright-and-architecture.md`. Link the exact test runs, screenshots, and ADR changes. Keep Phase 5 Active.
