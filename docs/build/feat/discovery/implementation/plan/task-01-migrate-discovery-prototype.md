# Task 1: Migrate Discovery Prototype to Stubbed Web UI

Read this file to learn the steps of Task 1, which migrates the Discovery prototype into `apps/web` with MSW stubs in one session.

**Type:** Code

**Executor:** Main model (single session).

**Scope:** Stubbed Discovery UI and MSW handlers in `apps/web` only. Do not edit `apps/api`, `apps/worker`, `packages/shared`, or `/composite` links in `StrategyLibraryPage.tsx`.

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `docs/design/prototype/docs/requirements/discovery.md`
- `docs/design/prototype/screens/Discovery.dc.html`
- `docs/design/prototype/screens/States.dc.html` (section `e-lb`)
- `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx` (function `CompositeBuilderPage`)
- `apps/web/app/pages/Backtest/BacktestPage.tsx` (functions `readRouteState` and `BacktestWorkspace`)
- `apps/web/mocks/handlers.ts`, `apps/web/mocks/backtest.handlers.ts`, and `apps/web/mocks/fixtures/strategy-backtest.ts`
- `docs/conventions/code.md` and `docs/conventions/testware.md`
- `.agents/skills/playwright-cli/SKILL.md`

**Files:**

- Create: `apps/web/app/utils/discovery.ts` (Web-only stub schemas)
- Change: `apps/web/app/pages/CompositeBuilder/components/CompositeBuilderForm.tsx` (container layout)
- Create: `apps/web/app/api/discovery.ts`
- Create: `apps/web/app/hooks/useDiscovery.ts`
- Create: `apps/web/app/pages/Discovery/DiscoveryPage.tsx`
- Create: `apps/web/app/pages/Discovery/components/SearchConfigCard.tsx`
- Create: `apps/web/app/pages/Discovery/components/SearchActivityCard.tsx`
- Create: `apps/web/app/pages/Discovery/components/LeaderboardCard.tsx`
- Create: `apps/web/mocks/fixtures/discovery.ts`
- Create: `apps/web/mocks/discovery.handlers.ts`
- Change: `apps/web/mocks/handlers.ts` (register `discoveryHandlers`)
- Change: `apps/web/app/routes/discovery.tsx` (render `DiscoveryPage`)
- Change: `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx` (add `embedded?: boolean` prop)
- Test: `apps/web/test/pages/Discovery/DiscoveryPage.test.tsx`
- Test: `apps/web/test/mocks/discovery.test.ts`

**Interfaces:**

- Uses: `useStrategyList` from `apps/web/app/hooks/useStrategies.ts`, `ExecutableStrategyDefinition` from `@crypto-force/shared`, `BacktestRouteState` shape `{ from, strategyName, unsavedRules, unsavedDefinition }` in `apps/web/app/pages/Backtest/BacktestPage.tsx`.
- Produces: `DiscoveryPage`, `CompositeBuilderPage({ embedded?: boolean })`, `discoveryHandlers`, `resetDiscoveryMockState()`, and MSW endpoints `GET /api/discovery/session`, `POST /api/discovery/session`, `POST /api/discovery/session/pause`, `POST /api/discovery/session/resume`, `POST /api/discovery/session/stop`, `GET /api/discovery/leaderboard`.

**STOP when:**

- Embedding `CompositeBuilderPage` breaks existing `/composite` behavior or tests.
- Navigating via **Re-test** fails to prefill `BacktestPage`.

**Forbidden:**

- Do not edit `AppHeader.tsx`, Realtime onboarding, or Settings notification preferences.
- Do not duplicate Composite Builder logic inside `apps/web/app/pages/Discovery/`.
- Do not add `eslint-disable`, `@ts-expect-error`, or warning comments.

## Steps

- [x] **Step 1: Add MSW fixtures and handlers for Discovery**

Create `apps/web/mocks/fixtures/discovery.ts` and `apps/web/mocks/discovery.handlers.ts`. Register `discoveryHandlers` in `apps/web/mocks/handlers.ts`.

Include these rules in the MSW stub:

1. Support session states `idle`, `running`, `paused`, `completed`, `stopped`, and `failed`.
2. Persist session state across navigation within the browser session so returning to `/discovery` keeps progress.
3. Simulate progress at 1 second per simulated minute and 25 candidates per round.
4. Trigger demo failure when method is `genetic` and candidate limit is below 100.
5. Return seeded leaderboard candidates with `id`, `name`, `returnPct`, `winRatePct`, `maxDrawdownPct`, `score`, `trades`, `rules`, and valid `ExecutableStrategyDefinition`.
6. Return an empty leaderboard array when no session started yet, matching the empty state in `States.dc.html`.
7. Export `resetDiscoveryMockState()` for deterministic tests.

- [x] **Step 2: Create Discovery API client and TanStack Query hooks**

Create `apps/web/app/api/discovery.ts` and `apps/web/app/hooks/useDiscovery.ts`. Expose query hooks for session and leaderboard, plus mutation hooks for `start`, `pause`, `resume`, `stop`, and `retry`. Poll active running sessions on a fixed interval to reflect simulated progress.

- [x] **Step 3: Support embedded mode in `CompositeBuilderPage`**

Update `CompositeBuilderPage` in `apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx` to accept `{ embedded = false }: { embedded?: boolean }`. When `embedded` is true, omit the outer page padding wrapper, breadcrumb, and `<h1>`, and render `<h2 id="discovery-composite-heading">Composite builder</h2>`. Keep `/composite` default behavior unchanged.

- [x] **Step 4: Build Discovery UI components and wire `/discovery`**

Create `SearchConfigCard.tsx`, `SearchActivityCard.tsx`, `LeaderboardCard.tsx`, and `DiscoveryPage.tsx`, then render `DiscoveryPage` in `apps/web/app/routes/discovery.tsx`.

Match these observable behaviors from `docs/design/prototype/docs/requirements/discovery.md` and `States.dc.html`:

1. **Search configuration:** Collapsible panel with summary line when collapsed. Method radios (`Random`, `Domain-guided`, `Genetic`) with descriptions. Three independent stop conditions: Candidates (`10–10,000`), Search time (`1–1,440` min), Stagnant rounds (`1–500`). Check inputs inline and require at least one enabled stop condition. On invalid Start, expand settings, show error toast, and focus the first invalid field. Lock settings when `running` or `paused`.
2. **Search activity:** Status badge and lifecycle buttons (`Start search`, `Pause`, `Resume`, `Stop`, `Start new search`, `Retry with the same settings`). Show pipeline explainer, empty state when `idle`, three metric cards with progress bars for enabled limits, `Best so far` card with independent-data warning, and status banners on `completed`, `stopped`, or `failed`. Show toast notifications on lifecycle transitions.
3. **Leaderboard:** Desktop table with sortable columns (`Return`, `Win rate`, `Max DD`, `Score` default) using `aria-sort`, `Keep top` selector (`3`, `5`, `10`), `few` badge when trades `< 50`, return-vs-drawdown bar, and `Max DD` / `Score` tooltips. Below `600px`, show compact cards with `Sort by` select and expandable `More metrics`. Show `"Nothing ranked yet"` empty state with `"Set up a search"` button when leaderboard is empty.
4. **Re-test handoff:** Selecting **Re-test** searches `useStrategyList` for an exact name and executable definition match. Missing or different definitions do not match. If matched, navigate to `/backtest?strategy=<id>` with `state: { from: 'the Discovery leaderboard' }`. Otherwise navigate to `/backtest` with `state: { from: 'the Discovery leaderboard', strategyName, unsavedRules, unsavedDefinition }`.
5. **Layout:** Render Search configuration and Search activity full-width above a 2-column grid (`Leaderboard` on left, sticky embedded `CompositeBuilderPage` on right), stacking to 1 column below `1080px`.

- [x] **Step 5: Write automated tests**

Create `apps/web/test/mocks/discovery.test.ts` and `apps/web/test/pages/Discovery/DiscoveryPage.test.tsx`. Cover:

1. MSW lifecycle transitions (`start`, `pause`, `resume`, `stop`, `completed`, `failed` demo trigger).
2. Validation rules (out-of-range values, zero stop conditions enabled, focus on first invalid field, locked settings while active).
3. Lifecycle controls and end banners without waiting for real wall-clock time (use fake timers or fast clock injection).
4. Leaderboard empty state, sorting (`Score`, `Return`, `Win rate`, `Max DD` with `aria-sort`), `Keep top` filtering, and `< 50` trades `few` indicator.
5. Re-test handoff for both a Library-matched candidate and an unmatched candidate.
6. Embedded Composite Builder rendering inside `/discovery` without duplicate `<h1>`.

- [x] **Step 6: Run scoped checks and browser verification**

Run from repository root:

```bash
pnpm exec eslint apps/web/app/api/discovery.ts apps/web/app/hooks/useDiscovery.ts apps/web/app/pages/Discovery apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx apps/web/app/routes/discovery.tsx apps/web/mocks/discovery.handlers.ts apps/web/mocks/fixtures/discovery.ts apps/web/mocks/handlers.ts apps/web/test/mocks/discovery.test.ts
pnpm --filter @crypto-force/web typecheck
pnpm --filter @crypto-force/web test -- test/pages/Discovery/DiscoveryPage.test.tsx test/mocks/discovery.test.ts test/mocks/strategy-backtest.test.ts test/utils/composite-draft.test.ts
pnpm exec prettier --check apps/web/app/api/discovery.ts apps/web/app/hooks/useDiscovery.ts apps/web/app/pages/Discovery apps/web/app/pages/CompositeBuilder/CompositeBuilderPage.tsx apps/web/app/routes/discovery.tsx apps/web/mocks/discovery.handlers.ts apps/web/mocks/fixtures/discovery.ts apps/web/mocks/handlers.ts apps/web/test/mocks/discovery.test.ts
```

Expected: All commands exit with code 0 and zero test failures.

Then start the web dev server with MSW enabled. Check `/discovery` in a browser via `playwright-cli` at desktop (`1440px`) and mobile (`390px`) widths. Exercise the start, pause, resume, and stop flow, leaderboard sort, mobile cards, embedded composite builder, and Re-test navigation to `/backtest`.

- [x] **Step 7: Run `review-change` and write the report file**

Invoke the `review-change` skill on the Task 1 diff and fix any high or medium findings. Then complete `Write the report file and stop` in the Task protocol.
