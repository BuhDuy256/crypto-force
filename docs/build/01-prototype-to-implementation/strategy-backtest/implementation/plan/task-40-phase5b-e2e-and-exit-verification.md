# Task 40: Full-stack Playwright E2E with River AI and Phase 5b exit

Read this file to run fault-injection E2E with a local River AI stub, run live River AI E2E, and close Phase 5b.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 5b Decisions and Execution](../README.md#phase-5b-decisions-and-execution) in `README.md`.
- `docs/UCs/strategy-engine.md` (rules `SE-04` to `SE-06`, `SE-13`, `SE-37` to `SE-46`, `SE-99` to `SE-101`).
- `apps/web/e2e/server.ts`.
- `apps/web/e2e/strategy-backtest-e2e.spec.ts`.
- `apps/web/e2e/strategy-backtest/flows.spec.ts` and `apps/web/e2e/strategy-backtest/states.spec.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `apps/web/e2e/server.ts`.
- Change: `apps/web/e2e/strategy-backtest-e2e.spec.ts`.
- Create: `apps/web/e2e/strategy-backtest-river-live.spec.ts`.
- Change: `apps/web/e2e/strategy-backtest/flows.spec.ts`.
- Change: `apps/web/e2e/strategy-backtest/states.spec.ts`.

**Interfaces:**

- `apps/web/e2e/server.ts`:
  - In default mode (`RIVER_LIVE_TEST !== 'true'`), start a local River AI stub at `http://127.0.0.1:3101` only when `isMain` is true. Guard port `3101` like `candleStub` on `3100` so parallel `main` and `withoutGoogle` servers never collide with `EADDRINUSE`. Handle `POST /v1/chat/completions` and control routes:
    - `POST /__e2e/river/mode` with `{ mode: 'rule_set' | 'missing_exit' | 'no_strategy' | 'invalid_json' | 'unavailable' }`.
    - `POST /__e2e/river/reset` to restore default `'rule_set'` mode (returns a valid depth-2 AND/OR `rule_set` with RSI + Bollinger Bands, dedicated `exitLong`, `notConverted: ['MACD histogram']`, `timeframeAssumed: false`, `pairsAssumed: true`).
    - Pass `RIVER_BASE_URL=http://127.0.0.1:3101/v1`, `RIVER_API_KEY=e2e-test-river-key`, and `RIVER_MODEL=deepseek-ai/DeepSeek-V4.1-Flash-1017` to the spawned `apps/api` process.
  - In live mode (`RIVER_LIVE_TEST === 'true'`), load root `.env` explicitly with `process.loadEnvFile(new URL('../../../.env', import.meta.url))` whenever `process.env.RIVER_API_KEY` has no value (even if `DATABASE_URL` is already set). Pass `RIVER_API_KEY`, `RIVER_BASE_URL`, and `RIVER_MODEL` to `apps/api` without starting port `3101`, and fail startup if `RIVER_API_KEY` still has no value.
  - Close all spawned processes and stub servers cleanly on shutdown.
- `apps/web/e2e/strategy-backtest-e2e.spec.ts`:
  - Update existing tests to use `Analyze strategy`, `Remove short rule`, and rowheader `Short` (replacing `Short condition (example)`).
  - Add full-stack fault-injection E2E cases without MSW:
    1. Analyze a prompt into a `rule_set` strategy, check `Not converted` (`SE-39`) and conditional `(assumed)` (`SE-05`), and save to Strategy Library. Start a real Worker backtest on the saved `rule_set`, and check `Completed` with `engineVersion` `'1.1.0'` and trades rendered.
    2. Trigger `unavailable` mode (`503 PREVIEW_PROVIDER_UNAVAILABLE`), check the error banner and preserved prompt, reset the stub, click `Retry`, and check recovery (`SE-99`, `SE-14`).
    3. Trigger `invalid_json` mode (`502 PREVIEW_INVALID_RESPONSE`, `SE-100`) and `no_strategy` mode (`422 PREVIEW_NO_STRATEGY`, `SE-13`), checking user-facing errors without fake rules.
    4. Trigger `missing_exit` mode and check that `Save strategy` stays disabled (`SE-42`).
- `apps/web/e2e/strategy-backtest-river-live.spec.ts`:
  - Runs only when `process.env.RIVER_LIVE_TEST === 'true'`. Set `test.setTimeout(120_000)` and pass `{ timeout: 65_000 }` on `Analyze strategy` assertions so live River AI calls within `SE-40` do not hit Playwright's default 10-second expect timeout.
  - Executes two real browser flows against live River AI (`https://api.river.ai/v1`) and real PostgreSQL + Worker (using local candle stub at `127.0.0.1:3100`):
    1. Enter a multi-condition RSI + Bollinger Bands + MACD prompt, click `Analyze strategy`, check `Not converted` shows MACD, save the strategy, click `Backtest it`, run the Worker backtest, and check `Completed` with `engineVersion` `'1.1.0'`.
    2. Enter a non-strategy prompt (`How to bake sourdough bread at home`), click `Analyze strategy`, and check the `PREVIEW_NO_STRATEGY` error alert (`SE-13`).
- `apps/web/e2e/strategy-backtest/flows.spec.ts` and `states.spec.ts`:
  - Update button labels (`Analyze strategy`, `Remove short rule`), rowheader assertions (`Short`), and preview fixture fields so mock-mode E2E specs match Phase 5b UI.

**STOP when:**

- Any port (`5173`, `5174`, `3000`, `3001`, `3100`, `3101`) stays in `Listen` state after Playwright exits.
- Any test imports `apps/web/app/` or `@crypto-force/*` inside `apps/web/e2e/` (`noAppSourceInSystemTests`).
- `RIVER_API_KEY` is missing in `.env` during Step 4. Stop and ask the user to set `RIVER_API_KEY` in `.env`.
- The same step fails two times.

**Forbidden:**

- Call `https://api.river.ai/v1` inside `strategy-backtest-e2e.spec.ts` (keep live River AI calls isolated inside `strategy-backtest-river-live.spec.ts`).
- Log or print `RIVER_API_KEY` in test logs or reports.
- Change product code outside Files without user approval.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [ ] **Step 1: Add failing E2E assertions before wiring the River AI stub**

Update `apps/web/e2e/strategy-backtest-e2e.spec.ts` with the Phase 5b assertions and run Playwright once before updating `server.ts`.

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts`.
Expected: FAIL with exit 1 on connection refused to `127.0.0.1:3101` or missing stub controls.

- [ ] **Step 2: Wire the River AI stub, live passthrough, and E2E specs**

Update `apps/web/e2e/server.ts`, `apps/web/e2e/strategy-backtest/flows.spec.ts`, `apps/web/e2e/strategy-backtest/states.spec.ts`, and create `apps/web/e2e/strategy-backtest-river-live.spec.ts`.

- [ ] **Step 3: Run offline unit, integration, deterministic E2E, and build suites**

Run: `pnpm --filter @crypto-force/shared test`, `pnpm --filter @crypto-force/engine test`, `pnpm --filter @crypto-force/api test -- test/strategy-backtest/`, `pnpm --filter @crypto-force/worker test`, and `pnpm --filter @crypto-force/web test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-e2e.spec.ts`.
Expected: PASS with exit 0.

Run: `pnpm build`.
Expected: PASS with exit 0 across `apps/web`, `apps/api`, and `apps/worker`.

Run: `pnpm exec eslint apps/web/e2e/server.ts apps/web/e2e/strategy-backtest-e2e.spec.ts apps/web/e2e/strategy-backtest-river-live.spec.ts apps/web/e2e/strategy-backtest/flows.spec.ts apps/web/e2e/strategy-backtest/states.spec.ts`.
Expected: exit 0.

- [ ] **Step 4: Run live River AI API and Playwright E2E suite (Git Bash)**

Run: `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.live.test.ts`.
Expected: PASS with exit 0.

Run: `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/web exec playwright test e2e/strategy-backtest-river-live.spec.ts`.
Expected: PASS with exit 0.

Run: `netstat -ano | grep -E ":(5173|5174|3000|3001|3100|3101)\b" | grep LISTENING`.
Expected: no line.

Run: `graphify update .`.
Expected: exit 0.

- [ ] **Step 5: Review, report, mark Phase 5b Done, commit, and stop**

Mark Phase 5b and Task 40 as `Done` in `README.md`, then do the Phase 5b completion step in `README.md`.
