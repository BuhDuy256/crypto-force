// Focused Playwright suite for the Discovery flows. It starts the isolated Discovery server from
// `e2e/environment.ts` (port 5188, database `<POSTGRES_DB>_e2e_discovery`, deterministic candle
// stub, real Worker). The default `playwright.config.ts` suite never starts these heavier tests.
//
// Run one spec at a time from `apps/web`:
//   pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts \
//     e2e/discovery/search-flow.spec.ts --workers=1
// Expected results come from `docs/UCs/discovery.md` and this task's plan.
import { defineConfig, devices } from '@playwright/test';

const ORIGIN = 'http://localhost:5188';

export default defineConfig({
  testDir: './e2e/discovery',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  // One Search session runs at a time; a second worker would race the same database.
  workers: 1,
  // No retry: a test that passes only on the second try hides a real problem.
  retries: 0,
  expect: { timeout: 15_000 },
  timeout: 300_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report/discovery' }],
    ['json', { outputFile: 'test-results/discovery-results.json' }],
  ],
  use: {
    baseURL: ORIGIN,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The engine artifact is loaded by the API and the Worker at boot, so build it first. The
  // server creates its own database from migrations; a server on this port is never reused.
  // `e2e/server.ts` starts the Worker when it runs as the `discovery` entrypoint.
  webServer: {
    command:
      'pnpm --filter @crypto-force/engine build && node --import tsx e2e/server.ts discovery',
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
