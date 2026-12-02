# Strategy and Backtest Implementation Plan

Read this file to learn the goal, decisions, global constraints, phase roadmap, and active tasks for Strategy and Backtest.

> **For executors:** Do one task at a time, in the order of the [Tasks](#tasks) table. Read Global Constraints, Phase 1b Decisions, and your task file. Read the sources in Read first. Do every step in order. When you complete a step, change its `- [ ]` to `- [x]` in the task file. After all checks of a task pass, update its row to `Done` with the report link in this file. Write the task report file in `reports/`. When a STOP condition occurs, stop and send the report. Do not start the next task until a person approves the report.

**Goal:** Deliver the complete Strategy and Backtest flow with an extensible zero-I/O engine, versioned strategy persistence, async worker execution, and verified benchmark evidence.

**Approach:** Follow the numbered phases and the Phase 1b and 1c increments. Start with stubbed UI and domain rules. Continue through engine, backend, and benchmark verification. Write detailed task files only for the active phase after the previous phase closes its open decisions.

**Tech stack:** TypeScript (strict), Node.js `>=22.22` (ESM), `pnpm` 9, React Router 8, TanStack Query, React Hook Form, Zod, Tailwind CSS, shadcn/ui, Lightweight Charts. Backend uses Express, `ws`, PostgreSQL, Drizzle ORM, `pg-boss`, `worker_threads`, Vitest, and Playwright.

**Spec:** The Composite Builder scope decision in this file governs Phase 1b. Use prototype code, not prototype requirement documents, for UI evidence.

**Earlier phase sources:** [Knowledge and CV Goals](cv-goal.md), [Demo Guide](demo-guide.md), [Project Brief](../../../../UCs/sources/project-brief.md), [Strategy Engine Requirements](../../../../design/prototype/docs/requirements/strategy-engine.md), [Backtest Requirements](../../../../design/prototype/docs/requirements/backtest.md), and [Open Questions](../../../../open-questions.md).

## Decisions

| Topic                        | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan location                | Store this plan in `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/`. Store task files in `plan/` and execution reports in `reports/` inside this folder.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Independent phase model      | Keep numbered phases and the Phase 1b and 1c increments in sequence. Keep phase names independent from external roadmap labels.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Just-in-time task creation   | Generate `plan/task-NN-<slug>.md` files only for the active phase. Do not generate tasks for future phases before earlier decisions close.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Strategy definition boundary | Execute the backtest engine on structured Zod strategy definitions (MA, RSI, Bollinger Bands, Support/Resistance, Composite, and `rule_set` from ADR-015). Phase 5 used deterministic keyword templates. Phase 5b replaces those templates with River AI extraction (`ADR-021`) behind strict Zod validation. |
| Pure engine boundary         | Keep `packages/engine` free of I/O, system clock reads, database access, network calls, and unseeded randomness.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Numeric representation       | Compute indicators, signals, and trade simulation in `float64` inside `packages/engine`. Store prices, fees, and P/L as PostgreSQL `NUMERIC`. Round values only for display.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Async execution model        | Enqueue backtest jobs in `pg-boss` from `apps/api`. Execute `packages/engine` inside Node.js `worker_threads` in `apps/worker` with timeout and cooperative cancellation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Queue and progress bus ports | Hide `pg-boss` and cross-process progress transport behind `BacktestJobQueue` and `BacktestProgressBus` interfaces. Use PostgreSQL (`pg-boss` and `LISTEN/NOTIFY`) in this plan so later Discovery work can use Redis (`BullMQ` and Pub/Sub) without changing engine or service logic.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Reproducibility model        | Save an immutable snapshot of strategy rules, strategy version, and run configuration on each `backtest_runs` record. Edits, renames, or deletions in Strategy Library do not change stored runs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Evidence integrity           | Record only measured benchmark numbers from reproducible runs in `cv-goal.md`. Never fabricate baselines or estimate metrics.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Phase 1 Library route        | Serve Strategy Library at `/library` inside `workspace-layout.tsx`, matching `DESTINATION_LABELS.library` in `apps/web/app/utils/auth-redirect.ts`. Keep the `Strategy Engine` tab active on `/library`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Phase 1 HTTP stubbing        | Stub Strategy and Backtest HTTP endpoints with stateful MSW handlers under `apps/web/mocks/` behind `VITE_API_MOCKING=true`. Keep `apps/web/app/` free of mock data and MSW imports.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Phase 1 header fallback      | Treat a `404` from `GET /api/backtests/active` as no active run so existing workspace routes stay quiet until Phase 5 adds the real API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Phase 1 prototype parity     | The product owner approved this scope on 2026-11-28. Before Task 9, close the gaps between the Phase 1 screens and the prototype code in `docs/design/prototype/screens/`. The mock run result must calculate the summary, the equity curve, and the drawdown from 178 trade rows (`Backtest.dc.html`, `equity()` and the trading cost table). Keep the App Header search, notifications panel, and market data indicator out of Phase 1, because stored notifications need the Phase 4 API design. A toast tells the user when a backtest completes or fails (`Backtest.dc.html`, `componentDidMount`). Agent decision under product-owner delegation: when the library already has the suggested name, the suggestion gets the first free number, as the Duplicate action does (`Library.dc.html`, `uniqueName`). |
| Composite Builder scope      | The product owner approved this scope on 2026-11-30. This plan includes the Composite Builder. Phase 1b builds its UI with MSW stubs on the `/composite` route. Phases 3 to 5 build the composite combiner (Majority vote and Weighted), persistence, and Backtest execution of composites. Discovery embeds the Builder later. The Composite building blocks are MA, RSI, Bollinger Bands, and Support/Resistance only (`SE-37`). SMC and Wyckoff display as unsupported. This change adds Phase 1b and moves no other phase.                                                                                                                                                                                                                                                                                      |

## Global Constraints

- Operating system: Windows. Run commands from the repository root (`C:\Users\Duy\Desktop\crypto-force`).
- Runtime and package manager: Use Node.js `>=22.22` (ESM) and `pnpm` 9.
- Dependency boundaries: Put shared Zod contracts in `packages/shared`. Put zero-I/O computation in `packages/engine`. Never import `apps/api` or `apps/worker` source inside `apps/web`.
- Scoped verification: Run ESLint, workspace typecheck, targeted tests, `pnpm exec prettier --check <changed-files>`, and `pnpm check:docs` for changed docs. Do not run `pnpm check` unless a person asks for it.
- Rule enforcement: Never add `eslint-disable`, `@ts-expect-error`, or warning comments (`todo`, `fixme`, `hack`, `xxx`).
- Git delivery: Phase 1b and 1c tasks invoke `$review-change` after scoped checks. Invoke `$commit-push` after findings close. Earlier task history stays unchanged.
- Language rules: Write plan files and task reports in English using short active sentences and strict ASD-STE100 rules. Write repository docs under `docs/UCs/` and `docs/architecture/` in Vietnamese per `docs/conventions/docs.md`.
- Plan integrity: Do not change the phase order in this file without user approval.

## Review Focus

- **Look-ahead bias in signal generation:** Check that changing any candle after index `t` never changes the strategy signal at index `t`. Owned by Phase 3.
- **Accounting invariance under fee and slippage:** Check that every completed run obeys `grossPnl - totalFee - totalSlippage = netPnl` within defined tolerance. Owned by Phase 3.
- **Immutable run snapshot isolation:** Check that editing, renaming, or deleting a Strategy Library item never changes stored run rules, version, or replay results. Owned by Phase 5.
- **Concurrent run guard and cancellation race:** Check that a second manual backtest triggers the active-run conflict flow. Check that cancelling a finishing job leaves a consistent terminal state. Owned by Phase 5.
- **API event-loop isolation under backtest load:** Check that running 8 concurrent 100,800-candle backtest jobs inside `worker_threads` keeps API HTTP p95 latency under 500 ms and API event-loop lag p95 under 50 ms (`QA-19`, `QA-04`, `QA-07`). Owned by Tasks 43 and 44.
- **Zero-core-edit plugin extensibility (`QA-01`):** Check that adding `macdStrategy` runs in single, composite, and worker-thread backtests with zero edits to backtester, combiner, evaluator, worker, API, or web layers. Owned by Task 41.
- **Pure engine CPU throughput (`QA-18`):** Check that 100,000-candle runs stay under 1,000 ms at p95 inside one worker thread with 100% determinism and accounting invariance within `1e-6`. Owned by Task 42.
- **Exit-signal precedence and zero look-ahead in `rule_set`:** Check that `pendingExitSignal` closes an open trade before `pendingSignal`, blocks same-side reopen on the same open, and ignores future candles (`ADR-015`, `ADR-020`). Owned by Task 36.
- **Strict Zod gate and prompt-injection defense for River AI:** Check that invalid LLM JSON fails after at most one repair retry with `502 PREVIEW_INVALID_RESPONSE`, missing `RIVER_API_KEY` returns `503 PREVIEW_PROVIDER_UNAVAILABLE`, and untrusted source text never bypasses the four supported indicators (`ADR-021`, `SE-99` to `SE-101`). Owned by Tasks 37 and 38.
- **UI save blocking and `Not converted` visibility:** Check that Strategy Engine displays `Not converted` items (`SE-39`), shows `(assumed)` only when assumed (`SE-05`), and disables Save when entry or exit validation fails (`SE-41`, `SE-42`). Owned by Tasks 39 and 40.

## Phases

Each phase runs in order. Generate concrete `plan/task-NN-<slug>.md` files for one phase only when that phase becomes `Active`.

| Phase | Name                                             | Status  | Scope and Exit Gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | ------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Scope and Stubbed UI                             | Done    | Lock the initial user flow across Strategy Engine, Strategy Library, and Backtest. Implement interactive views in `apps/web` with stubs for loading, empty, error, validation, draft recovery, and active-run conflict states. Draft observable user behavior in `docs/UCs/`.                                                                                                                                                                                                                                                                                                                                                                   |
| 1b    | Composite Builder Stubbed UI                     | Done    | Build the Composite Builder in `apps/web` with stateful MSW stubs on its own workspace route (`/composite`). Cover block selection, Majority vote and Weighted, weight adjustment, save, edit, draft recovery, and Backtest handoff. Display SMC and Wyckoff as unsupported. Update `docs/UCs/strategy-engine.md` and `docs/UCs/backtest.md` so Composite Builder is in scope.                                                                                                                                                                                                                                                                  |
| 1c    | UI Review and Refinement                         | Done    | After Phase 1b, audit the four screens in the running app. Get approval for visual proposals. Implement approved refinements and check behavior and before/after evidence. See Phase 1c Scope and Execution.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2     | Requirements and Domain Rules                    | Done    | Review the delegated agent rules from 2026-11-28. These include `Confirmed` rules with an agent source in `docs/UCs/strategy-engine.md` and `docs/UCs/backtest.md`, and the `OQ-001` to `OQ-099` entries that moved to Resolved. The product owner approves, changes, or rejects each rule. Complete use cases in `docs/UCs/` and quality targets in `docs/UCs/quality-attributes.md`. Check that the High and Medium open questions that block the engine, database schema, and job lifecycle stay resolved (`OQ-001` to `OQ-010`, `OQ-021` to `OQ-026`, `OQ-066`, `OQ-067`). Record requirement gap analysis against an independent baseline. |
| 3     | Pure Engine Design and Core                      | Done    | Write architecture docs `11-strategy.md` to `14-evaluation.md` and ADRs in `30-decisions.md`. Define shared contracts in `packages/shared`. Implement zero-I/O indicators, strategy plugin registry (MA, RSI, Bollinger Bands, Support/Resistance), composite combiner, trade simulator, and evaluator in `packages/engine`. Pass golden tests and property tests for determinism, zero look-ahead bias, and P/L accounting.                                                                                                                                                                                                                    |
| 4     | Persistence, API, and Async Worker Design        | Done    | Update `20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, and `30-decisions.md`. Define versioned library tables, immutable run snapshots, REST endpoints, WebSocket progress events, run state transitions, cooperative cancellation, authorization limits, observability fields, and integration test scenarios.                                                                                                                                                                                                                                                                                               |
| 5     | Backend, Worker, and End-to-End Integration      | Done    | Write failing integration and contract tests first. Implement Drizzle migrations, Strategy Library API, historical candle loader, `pg-boss` queue producer, `apps/worker` job handler using `worker_threads`, and WebSocket progress notifications. Connect `apps/web` to real APIs and WebSocket events and pass Playwright E2E tests.                                                                                                                                                                                                                                                                                                         |
| 5b    | AI Strategy Generation and Rule-Set Engine       | Done    | Approve and implement `rule_set` AND/OR conditions plus dedicated `exitSignals` in `packages/engine` (`ADR-015`, `ADR-020`, `ENGINE_VERSION = '1.1.0'`). Integrate River AI (`POST /v1/chat/completions` via Node `fetch`, `ADR-021`) behind strict Zod validation and a shared 60-second deadline with `SafeUrlFetcher`. Update Strategy Engine UI for real AI previews, `Not converted` items (`SE-39`), conditional `(assumed)` labels (`SE-05`), and save blocking (`SE-41`, `SE-42`), then pass both deterministic fault-injection E2E tests and live River AI API + Playwright E2E tests (`RIVER_LIVE_TEST=true`). |
| 6     | Extensibility Proof, Benchmarks, and CV Evidence | Done    | Add a new plugin strategy (`macdStrategy`) and prove zero edits to core backtester, combiner, evaluator, worker, API, and web layers (`QA-01`). Run reproducible CPU throughput (`QA-18`), 8-job concurrent API isolation (`QA-19`, `QA-04`), and fault isolation (`QA-07`) benchmarks. Record verified metrics in `cv-goal.md` and write `demo-guide.md`.                                                                                                                                                                                                                                                                                                 |

## Tasks

Execute Phase 1b tasks in order after plan approval. Do not start Task N+1 until a person approves the report of Task N.

| Task | Phase | Status    | File                                                                                                                    | Report                                                              |
| ---- | ----- | --------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1    | 1     | Done      | [Shared Strategy and Backtest Contracts and MSW Stubs](plan/task-01-shared-contracts-and-msw-stubs.md)                  | [Task 1 report](reports/task-01-shared-contracts-and-msw-stubs.md)  |
| 2    | 1     | Done      | [Web API Clients, Hooks, Draft Helpers, and Dialog Primitives](plan/task-02-web-api-hooks-and-primitives.md)            | [Task 2 report](reports/task-02-web-api-hooks-and-primitives.md)    |
| 3    | 1     | Done      | [Strategy Engine Screen](plan/task-03-strategy-engine-screen.md)                                                        | [Task 3 report](reports/task-03-strategy-engine-screen.md)          |
| 4    | 1     | Done      | [Strategy Library Screen and Workspace Navigation](plan/task-04-strategy-library-and-navigation.md)                     | [Task 4 report](reports/task-04-strategy-library-and-navigation.md) |
| 5    | 1     | Done      | [Backtest Setup, Active Run Lifecycle, Conflict Dialog, and Runs Views](plan/task-05-backtest-setup-and-runs.md)        | [Task 5 report](reports/task-05-backtest-setup-and-runs.md)         |
| 6    | 1     | Done      | [Backtest Results Visualization (Charts, Trades Table, Cost Breakdown)](plan/task-06-backtest-results-visualization.md) | [Task 6 report](reports/task-06-backtest-results-visualization.md)  |
| 7    | 1     | Done      | [Browser Verification Suite and Production Build Check](plan/task-07-browser-verification-suite.md)                     | [Task 7 report](reports/task-07-browser-verification-suite.md)      |
| 8    | 1     | Done      | [Prototype Parity for Strategy Engine, Strategy Library, and Backtest](plan/task-08-prototype-parity.md)                | [Task 8 report](reports/task-08-prototype-parity.md)                |
| 9    | 1     | Done      | [Draft Observable Use Cases in `docs/UCs/`](plan/task-09-draft-use-cases.md)                                            | [Task 9 report](reports/task-09-draft-use-cases.md)                 |
| 10   | 1b    | Done      | [Composite contracts and stubs](plan/task-10-composite-contracts-and-stubs.md)                                          | [Task 10 report](reports/task-10-composite-contracts-and-stubs.md)  |
| 11   | 1b    | Done      | [Composite Builder view](plan/task-11-composite-builder-view.md)                                                        | [Task 11 report](reports/task-11-composite-builder-view.md)         |
| 12   | 1b    | Done      | [Save, edit, and drafts](plan/task-12-composite-save-edit-and-drafts.md)                                                | [Task 12 report](reports/task-12-composite-save-edit-and-drafts.md) |
| 13   | 1b    | Done      | [Library and Backtest integration](plan/task-13-composite-library-and-backtest.md)                                      | [Task 13 report](reports/task-13-composite-library-and-backtest.md) |
| 14   | 1b    | Done      | [Use cases and phase exit](plan/task-14-composite-use-cases-and-exit.md)                                                | [Task 14 report](reports/task-14-composite-use-cases-and-exit.md)   |
| 15   | 1c    | Done      | [Strategy Engine and Library UI review](plan/task-15-strategy-library-ui-review.md)                                     | [Task 15 report](reports/task-15-strategy-library-ui-review.md)     |
| 16   | 1c    | Done      | [Composite Builder UI review](plan/task-16-composite-builder-ui-review.md)                                              | [Task 16 report](reports/task-16-composite-builder-ui-review.md)    |
| 17   | 1c    | Done      | [Backtest UI review](plan/task-17-backtest-ui-review.md)                                                                | [Task 17 report](reports/task-17-backtest-ui-review.md)             |
| 18   | 2     | Done      | [Requirements and domain rules](plan/task-18-requirements-and-domain-rules.md)                                          | [Task 18 report](reports/task-18-requirements-and-domain-rules.md)  |
| 19   | 3     | Done      | [Pure engine design and core](plan/task-19-pure-engine-design-and-core.md)                                              | [Task 19 report](reports/task-19-pure-engine-design-and-core.md)    |
| 20   | 4     | Done      | [Persistence, API, and async worker design](plan/task-20-persistence-api-and-async-worker-design.md)                    | [Task 20 report](reports/task-20-persistence-api-and-async-worker-design.md) |
| 21   | 5     | Done      | [Shared Phase 5 contracts and schemas](plan/task-21-shared-phase5-contracts.md)                                         | [Task 21 report](reports/task-21-shared-phase5-contracts.md)                 |
| 22   | 5     | Done      | [Database schema and migration](plan/task-22-database-schema-and-migration.md)                                          | [Task 22 report](reports/task-22-database-schema-and-migration.md)            |
| 23   | 5     | Done      | [Queue and Progress Bus ports and adapters](plan/task-23-queue-and-progress-bus-adapters.md)                            | [Task 23 report](reports/task-23-queue-and-progress-bus-adapters.md)         |
| 24   | 5     | Done      | [SSRF-safe URL fetcher and historical candle loader](plan/task-24-ssrf-fetcher-and-candle-loader.md)                    | [Task 24 report](reports/task-24-ssrf-fetcher-and-candle-loader.md)           |
| 25   | 5     | Done      | [Strategy Library repository](plan/task-25-strategy-repository.md)                                                      | [Task 25 report](reports/task-25-strategy-repository.md)                      |
| 26   | 5     | Done      | [Backtest runs, trades, and series repository](plan/task-26-backtest-repository.md)                                     | [Task 26 report](reports/task-26-backtest-repository.md)                     |
| 27   | 5     | Done      | [Worker-thread engine runner](plan/task-27-worker-thread-engine-runner.md)                                              | [Task 27 report](reports/task-27-worker-thread-engine-runner.md)            |
| 28   | 5     | Done      | [Rate-limit service and Strategy Library service](plan/task-28-strategy-and-rate-limit-services.md)                     | [Task 28 report](reports/task-28-strategy-and-rate-limit-services.md)         |
| 29   | 5     | Done      | [Backtest orchestration service](plan/task-29-backtest-service.md)                                                      | [Task 29 report](reports/task-29-backtest-service.md)                        |
| 30   | 5     | Done      | [Strategy, Composite, and Backtest HTTP routes](plan/task-30-strategy-and-backtest-http-routes.md)                      | [Task 30 report](reports/task-30-strategy-and-backtest-http-routes.md)       |
| 31   | 5     | Done   | [Backtest WebSocket gateway (`/api/backtests/ws`)](plan/task-31-backtest-ws-gateway.md)                                 | [Task 31 report](reports/task-31-backtest-ws-gateway.md) |
| 32   | 5     | Done | [Worker job consumer, persistence writer, and orphan sweeper](plan/task-32-worker-backtest-job-and-sweeper.md)          | [Task 32 report](reports/task-32-worker-job-consumer.md) |
| 33 | 5 | Done | [Web real API, Backtest WebSocket, and Sign-out integration](plan/task-33-web-real-api-ws-and-signout.md) | [Report](reports/task-33-web-real-api-ws-and-signout.md) |
| 34   | 5     | Done      | [Full-stack Playwright E2E and Phase 5 exit verification](plan/task-34-phase5-e2e-and-exit-verification.md)             | [Task 34 report](reports/task-34-phase5-e2e-and-exit-verification.md)        |
| 35   | 5b    | Done      | [Shared rule-set, preview, and River AI environment contracts](plan/task-35-shared-ruleset-preview-and-river-env.md)    | [Task 35 report](reports/task-35-shared-ruleset-preview-and-river-env.md)    |
| 36   | 5b    | Done      | [Rule-set strategy plugin and dedicated exit signals in engine](plan/task-36-engine-ruleset-and-exit-signals.md)        | [Task 36 report](reports/task-36-engine-ruleset-and-exit-signals.md)        |
| 37   | 5b    | Done      | [River AI strategy extractor provider](plan/task-37-river-ai-strategy-extractor.md)                                     | [Task 37 report](reports/task-37-river-ai-strategy-extractor.md)             |
| 38   | 5b    | Done      | [Strategy service River AI wiring and HTTP contract tests](plan/task-38-strategy-service-river-ai-wiring.md)            | [Task 38 report](reports/task-38-strategy-service-river-ai-wiring.md)        |
| 39   | 5b    | Done      | [Strategy Engine UI for AI previews, Not converted, and save blocking](plan/task-39-web-ai-preview-and-validation-ui.md) | [Task 39 report](reports/task-39-web-ai-preview-and-validation-ui.md)        |
| 40   | 5b    | Done      | [Full-stack Playwright E2E with River AI and Phase 5b exit](plan/task-40-phase5b-e2e-and-exit-verification.md)          | [Task 40 report](reports/task-40-phase5b-e2e-and-exit-verification.md)       |
| 41   | 6     | Done      | [MACD strategy plugin and extensibility proof](plan/task-41-macd-plugin-and-extensibility-proof.md)                     | [Task 41 report](reports/task-41-macd-plugin-and-extensibility-proof.md)     |
| 42   | 6     | Done      | [Pure engine CPU throughput benchmark (`QA-18`)](plan/task-42-engine-cpu-throughput-benchmark.md)                       | [Task 42 report](reports/task-42-engine-cpu-throughput-benchmark.md)         |
| 43   | 6     | Done      | [Concurrent jobs and API isolation benchmark harness (`QA-19`)](plan/task-43-api-isolation-benchmark-harness.md)        | [Task 43 report](reports/task-43-api-isolation-benchmark-harness.md)         |
| 44   | 6     | Done      | [Run concurrent jobs and API isolation benchmark (`QA-19`, `QA-04`, `QA-07`)](plan/task-44-run-api-isolation-benchmark.md) | [Task 44 report](reports/task-44-run-api-isolation-benchmark.md)             |
| 44b  | 6     | Done      | [Optimize backtest worker throughput and API isolation hot paths](plan/task-44b-optimize-backtest-isolation-and-throughput.md) | [Task 44b report](reports/task-44b-optimize-backtest-isolation-and-throughput.md) |
| 45   | 6     | Done      | [Verified CV evidence, demo guide, and Phase 6 exit](plan/task-45-cv-evidence-demo-guide-and-exit.md)                   | [Task 45 report](reports/task-45-cv-evidence-demo-guide-and-exit.md)         |

## Phase 1b Decisions

This section extends Global Constraints for Phase 1b. Read it before each Phase 1b task.

| Topic            | Decision and source                                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location         | Extend this existing plan and its plan/reports folders. Preserve the recorded Plan location decision.                                              |
| UI source        | Read Discovery.dc.html markup and handlers. Ignore prototype requirement documents as evidence of implemented UI.                                  |
| Supported blocks | Four supported blocks. Display SMC and Wyckoff disabled, per Composite Builder scope decision.                                                     |
| Weight integrity | One weight per selected block. Normalize on save. Reject zero total for Weighted, per backtest rules BT-66 and BT-100.                             |
| Weight identity  | Proposed: retain weights by block identity. New blocks start at 0.3. This replaces fixed prototype rows without assigning weights to wrong blocks. |
| Browser drafts   | Proposed: owner-specific key. Recover only matching edit context. Full Auth Sign out integration remains Phase 5.                                  |
| Current settings | Reuse unsavedRules for stub Backtest. Do not send a saved ID that would replace current rules. Structured execution snapshots remain Phase 5.      |
| Mock lifetime    | MSW library state lasts for the page worker session. Browser drafts survive reload. Do not claim durable library persistence.                      |
| Engine           | Do not compute composite signals. Keep the prototype snapshot explicitly illustrative.                                                             |
| Delivery         | Each task invokes review-change and commit-push. User instructions override the skill template's commit prohibition.                               |

### Executor boundaries

- Use Git Bash commands from the repository root. Use Node.js >=22.22 and pnpm 9.
- Read only production sources and prototype code to understand behavior. Do not create executable probes.
- Do not write temporary product implementations to infer tests or expected results.
- Do not build implementation variants, derive expected values, and remove those variants afterward.
- Write permanent task tests before product edits. Record the first failure and its cause.
- Test expectations come from this plan, approved decisions, or identified prototype handlers.
- STOP when those sources do not specify an expected result. Do not invent one from observed product output.
- Do not change expected values to make implementation pass. Report an incorrect expectation with its source.
- Run ESLint on each changed TypeScript file with `pnpm exec eslint <exact-files>`.
- Run only the task's workspace checks and relevant tests. Never run pnpm check without an explicit user request.
- Before shared symbol changes, run `graphify affected "<symbol>"`. After code changes, run `graphify update .`.
- Keep mocks under apps/web/mocks. Keep app code free of MSW imports and mock fixtures.
- Read shadcn and React skills for UI tasks. Use playwright-cli for changed user flows.
- Each task's Files also permits its report and tracking updates. Do not change unrelated files.
- Review findings outside Files require STOP. Do not expand the task silently.
- Report commit ID after commit. Do not amend a report solely to insert its own commit ID.
- Respect commit-push branch approval requirements. Do not assume this plan waives those requirements.

### Prototype coverage

Paths refer to `docs/design/prototype/screens/`.

| Source code                                               | Behavior retained or explicitly changed                                                                           | Owner           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------- |
| Discovery.dc.html:167-184, singles/combos/votes           | Block rows, descriptions, three Quick picks, two voting controls. Disable unsupported rows.                       | Task 11         |
| Discovery.dc.html:185-201, weights                        | Collapsible table, sliders, numeric weights, example signal cells. Replace fixed three rows with selected blocks. | Task 11         |
| Discovery.dc.html:202-216                                 | Static signal snapshot, scale, LONG badge, explanatory text. No recalculation.                                    | Task 11         |
| Discovery.dc.html:217-221, actionsCfg                     | Save/busy state, minimum selection, automatic names, numbered collisions, versions, success action.               | Tasks 10 and 12 |
| Discovery.dc.html:168-169, constructor/componentDidUpdate | Recovery, Keep, discard, edit context, dirty baseline.                                                            | Task 12         |
| Discovery.dc.html:227-235, stopEditKey                    | Dirty-edit dialog, Escape, Keep editing, discard.                                                                 | Task 12         |
| Discovery.dc.html:handoff                                 | Current unsaved settings reach Backtest without overwriting the saved item.                                       | Task 13         |
| Library.dc.html:composite links and drawer                | New, empty-state, row edit, drawer edit, saved Backtest. Route changes to /composite.                             | Task 13         |
| Discovery.dc.html:search and leaderboard                  | Excluded. Discovery embeds Builder later.                                                                         | Scope decision  |

### Phase 1b Review Focus

- Weight identity after removal and Quick picks: Task 11 UI cases.
- Save normalization and zero total rejection: Task 10 HTTP cases.
- Draft isolation and wrong edit context: Task 12 draft and browser cases.
- Dirty edit handed off as saved rules: Task 13 request payload assertion.
- Missing prototype controls and mobile overflow: Task 11 browser evidence and Task 14 matrix audit.

## Phase 1c Scope and Execution

**Approval:** The product owner approved this phase on 2026-11-30.

**Goal:** Improve layout, readability, visual consistency, and responsive behavior without losing approved features.

**Entry gate:** Phase 1b has status Done. The four screens run through MSW with their approved interactions.

**Scope:** Strategy Engine, Composite Builder, Strategy Library, Backtest, and the workspace shell visible on those routes.

Prototype code remains the inventory of features and interactions. Phase 1c can change presentation after design approval.
It can change column proportions, spacing, content grouping, typography, and action placement.
Feature removal and behavior changes require separate approval. Backend work, Discovery Search, and unrelated screens remain outside this phase.

### Review dimensions and evidence

Use `.agents/skills/ui-design-review/SKILL.md` for the audit.
Use `.agents/skills/playwright-cli/SKILL.md` to drive the running app.

| Dimension              | Check                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------- |
| Layout                 | Page width, column proportions, chart space, frame height, alignment, and unused space |
| Hierarchy              | Main content, current state, next action, and primary versus secondary actions         |
| Visual consistency     | Spacing, typography, borders, cards, control heights, and semantic colors              |
| Density                | Long text, large tables, nested frames, competing content, and scroll burden           |
| Responsive behavior    | Window resize, overflow, wrapping, hidden controls, and drawer/dialog fit              |
| Interaction and access | Keyboard order, visible focus, labels, dialogs, loading, errors, and disabled controls |

Use 1366x768, 1440x900, and 390x844 viewports.
The product owner approved these review sizes to cover laptop height, desktop width, and mobile reflow.
Capture viewport and full-page images. Inspect screenshots visually, not only DOM snapshots.
Use consistent data, state, viewport, and zoom for each before/after comparison.
Check default, long-content, loading, empty, error, and open-dialog states where each state exists.
Record inapplicable states with a reason. Do not invent missing functionality for the audit.

Each finding contains route, viewport, state, screenshot, observation, user impact, severity, proposed change, and verification method.
Separate observable defects from aesthetic judgments. Do not write unsupported statements such as "the layout looks bad".
Measure contrast before reporting a contrast failure. Check standard references against their primary sources.
Automated accessibility tools supplement browser review. Their output does not prove full accessibility or visual quality.
Use the existing axe dependency when its checks add evidence. Do not install external tools without a concrete need.

### Execution gates

| Stage           | Required output                                                                                    | Gate                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Audit           | Tasks 15 to 17 produce screenshots, coverage, findings, and visual proposals                       | No product edits. Each task ends with STOP for report approval                       |
| Design approval | One coherent direction for layout, tokens, typography, grouping, and actions, with visual examples | Product owner approves changes before the planner writes implementation tasks        |
| UI update       | Exact file scopes and approved expected results in a new plan revision                             | Shared presentation first, then affected screens. No temporary implementation probes |
| Verification    | Same-state before/after evidence, affected flow checks, and independent review                     | Invoke review-change, fix findings, then invoke commit-push                          |

Tasks 15 to 17 are executable audit tasks. They do not authorize product changes.
Their proposals must display the intended arrangement through annotated images or diagrams alongside current screenshots.
After audit approval, consolidate proposals and get design approval.
Then use write-implementation-plan to generate concrete UI update and verification tasks in this folder.
Do not invent code edits before the audit identifies them.

**Exit gate:** All approved refinements have evidence. All affected flows retain approved behavior.
No unresolved layout defect blocks a core action at the review sizes.
The product owner accepts the visual result. Record remaining minor findings with their disposition.
Do not mark Phase 1c Done from audit completion, test results, or a Lighthouse score alone.
Phase 2 remains Pending until this gate passes.

## Cross-Feature Dependencies

Each row names a link between this plan and another feature. The owner column was accepted under product-owner delegation on 2026-11-30. Rule IDs refer to `docs/UCs/strategy-engine.md` and `docs/UCs/backtest.md`.

| Link                                         | Rules                        | Other feature             | Proposed owner                                                              | Handoff                                                                                       |
| -------------------------------------------- | ---------------------------- | ------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Candle history for runs                      | BT-15, BT-77 to BT-80        | Market Data               | Phase 5                                                                     | Phase 5 reads history through the `MarketDataProvider` adapter. Market Data owns the adapter. |
| Strategy as Realtime signal source           | SL-10, SL-14, SL-22          | Realtime Strategy Signals | This plan: label and selection. Realtime: signal computation.               | Realtime reads the selected item from the Library API.                                        |
| Composite Builder embedded in Discovery      | BT-65, BT-66, BT-95, BT-100  | Discovery                 | This plan: Builder and combiner. Discovery: placement on its screen.        | Discovery embeds the `/composite` route component.                                            |
| Score on the leaderboard                     | BT-64                        | Discovery and Leaderboard | This plan: formula. Discovery: ranking.                                     | A change to the formula needs a change to `backtest.md`.                                      |
| Candidate sent to Backtest                   | BT-97                        | Discovery                 | Discovery                                                                   | Discovery sends valid rules. Backtest fails the run with a reason when rules are not valid.   |
| Landing idea handoff                         | SE-21                        | Landing                   | Landing increment                                                           | Landing sends the idea. This plan discards the draft.                                         |
| Sign out clears drafts, and warns about runs | SE-48, SE-54 to SE-56, BT-24 | Auth                      | Phase 5                                                                     | Auth Sign out calls the draft cleanup and the active-run check from this plan.                |
| Notification panel                           | BT-16                        | App header                | Deferred by the product owner on 2026-11-30. No phase in this plan owns it. | This plan keeps toasts. A later increment designs stored notifications.                       |
| Sentiment conditions in strategies           | None                         | News and Sentiment        | News increment                                                              | Out of scope until the product owner approves sentiment rules.                                |
| Date default in UTC                          | BT-04                        | Settings and Profile      | Settings increment                                                          | Backtest uses UTC. Settings may add a time zone later.                                        |

## Phase 5 Decisions and Execution

**Approval:** The product owner approved this Phase 5 execution strategy on 2026-11-30.

**Build order (building blocks first, wiring later):**

1. **Declarations and ports (Tasks 21 to 24):** Sync `packages/shared` schemas and env contracts, declare Drizzle tables and PostgreSQL migration, build `BacktestJobQueue` (`pg-boss`) and `BacktestProgressBus` (`LISTEN/NOTIFY`), and build the SSRF-safe URL fetcher and historical candle loader.
2. **Independent persistence and execution units (Tasks 25 to 27):** Build `StrategyRepository`, `BacktestRepository`, and the `worker_threads` engine runner with `SharedArrayBuffer` cancellation and timeout.
3. **Services and API wiring (Tasks 28 to 31):** Wire rate limiting, `StrategyService`, `BacktestService`, REST routes and controllers, and the `/api/backtests/ws` gateway.
4. **Worker, Web, and E2E wiring (Tasks 32 to 34):** Wire `apps/worker` job consumer and 30-second orphan sweeper, connect `apps/web` to real APIs, `/api/backtests/ws`, and Sign-out guards, then pass full-stack Playwright E2E and production builds.

### Phase 5 completion step

Each Phase 5 task (Tasks 21 to 34) finishes with these steps:

1. Run `pnpm exec prettier --check <changed-files>`.
2. Run `pnpm check:docs` when any file under `docs/` changed. Accept exit 0, or exit 1 with only the pre-existing 28 findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
3. Invoke `$review-change` with a fresh reviewer and fix all findings within the task's `Files`.
4. Write `reports/task-NN-<slug>.md` starting with a one-sentence purpose line after H1. Record changed files, commands with exit codes, pre-implementation failure evidence, review findings, and what the checks do not prove.
5. Mark the task's checkboxes `- [x]`, update its row in `README.md` to `Done` with the report link, and add a row to `reports/README.md`.
6. Invoke `$commit-push` for the task's reviewed files only. Report the commit ID and stop for user approval.

## Phase 5b Decisions and Execution

**Approval:** The product owner approved Phase 5b on 2026-12-01 (`ADR-015`, `ADR-020`, `ADR-021`).

| Topic | Decision |
| --- | --- |
| Rule-set engine scope | Add `rule_set` plugin with depth-2 AND/OR trees on MA, RSI, Bollinger Bands, and Support/Resistance (`ADR-015`). Add optional `generateExitSignals` and bump `ENGINE_VERSION` to `'1.1.0'` (`ADR-020`). |
| River AI transport | Call `POST ${RIVER_BASE_URL}/chat/completions` with Node 22 built-in `fetch` (`RIVER_BASE_URL` default `https://api.river.ai/v1`, `RIVER_MODEL` default `deepseek-ai/DeepSeek-V4.1-Flash-1017`, `ADR-021`). Do not install the `openai` SDK. |
| Missing `RIVER_API_KEY` | Require `RIVER_API_KEY` when `NODE_ENV=production`. Keep it optional in `development` and `test`. Return `503 PREVIEW_PROVIDER_UNAVAILABLE` when a preview runs without a key (`SE-99`). Never fall back to fake regex rules. |
| Timeout and input cap | Share one 60-second deadline (`SE-40`) across URL fetch and River AI. Truncate extracted webpage text to 12,000 characters before sending it to River AI. |
| Output validation and retries | Parse River AI responses with strict Zod schemas. Run at most one repair retry inside the remaining deadline. Return `502 PREVIEW_INVALID_RESPONSE` when validation still fails (`SE-100`). |
| Testing with real River AI | Keep deterministic unit and API contract tests (including `504` timeout via injected timeout) plus fault-injection E2E tests (local stub for `503`, `502`, `422`, `missing_exit`). Also run live River AI API tests and live Playwright E2E tests under `RIVER_LIVE_TEST=true` using `RIVER_API_KEY` from `.env` as a required Phase 5b exit gate. |
| Database compatibility | Keep the Phase 5 PostgreSQL schema unchanged. `rule_set` definitions fit in existing `jsonb` columns and dedicated exits reuse `close_reason = 'SIGNAL'`. |

**Build order:**

1. **Shared contracts and pure engine (Tasks 35 and 36):** Extend `packages/shared` schemas and env validation, then implement `ruleSetStrategy`, `generateExitSignals`, and `ENGINE_VERSION = '1.1.0'` in `packages/engine`.
2. **River AI provider and API service wiring (Tasks 37 and 38):** Build `createRiverStrategyExtractor` in `apps/api/src/providers/strategy/`, replace regex preview logic in `StrategyService`, and verify HTTP contracts plus live River AI API extraction.
3. **Web UI and full-stack verification (Tasks 39 and 40):** Update Strategy Engine components for AI previews, `Not converted`, and save blocking, then pass both deterministic fault-injection Playwright E2E (local stub) and live River AI Playwright E2E (`RIVER_LIVE_TEST=true`) and build all workspaces.

### Phase 5b completion step

Each Phase 5b task (Tasks 35 to 40) uses the same completion checklist as [Phase 5 completion step](#phase-5-completion-step).

## Phase 6 Decisions and Execution

**Status:** Completed (Tasks 41 to 45 Done).

| Topic | Decision |
| --- | --- |
| Extensibility plugin (`QA-01`) | Implement `macdStrategy` (`kind: 'macd'`, `fastPeriod`, `slowPeriod`, `signalPeriod`, `signalMode: 'crossover' | 'histogram'`) in `packages/engine/src/strategies/macd.strategy.ts`, register it in `registry.ts`, and add `macdStrategySchema` to `packages/shared/src/schemas/engine.schema.ts`. Keep zero edits in `backtesting/`, `combinations/`, `evaluation/`, `apps/worker/src/`, `apps/api/src/`, and `apps/web/app/`. |
| Benchmark harness location | Place all Phase 6 benchmark scripts in `apps/api/perf/strategy-backtest/`. This path matches existing `eslint.config.js` globs and resolves `pg`, `drizzle-orm`, `better-auth`, `ws`, `@crypto-force/shared`, and `@crypto-force/engine` with zero config edits. |
| Pure engine benchmark (`QA-18`) | Generate deterministic seeded `50,000`-candle and `100,000`-candle datasets (`seed = 20261202`). Measure 5 warm-up plus 20 runs inside one persistent worker thread across all 6 single strategies (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`, `macd`, `rule_set`) and a 3-block weighted composite (`MA + RSI + Bollinger`). Record compiled cold-worker spawn overhead separately. |
| Concurrent isolation benchmark (`QA-19`, `QA-04`, `QA-07`) | Run untouched production builds (`apps/api/dist/index.js` on `127.0.0.1:3097`, `apps/worker/dist/index.js` with `BACKTEST_WORKER_CONCURRENCY=8`, local kline stub on `127.0.0.1:3098`, dedicated DB `<POSTGRES_DB>_backtest_perf`). Measure API event-loop lag via a read-only `--import` preload (`monitorEventLoopDelay`). Compare 10-second Baseline vs 8 concurrent `100,800`-candle jobs across 3 runs (`r1` to `r3`), plus fault isolation (`QA-07`) and `/api/backtests/ws` progress delivery lag. |
| Evidence storage and integrity | Store machine-readable artifacts under `docs/testing/evidence/strategy-backtest/` (`extensibility-macd.json`, `engine-throughput-v1/`, `api-isolation-v1/`). Record only measured values in `cv-goal.md` and `demo-guide.md`. Stop if any `QA-18`, `QA-19`, `QA-04`, or `QA-07` criterion fails instead of weakening thresholds. |

**Build order:**

1. **Extensibility proof (Task 41):** Add `macdStrategySchema` and `macdStrategy`, register it, pass engine and worker integration tests for single and composite MACD, and save diff proof in `extensibility-macd.json`.
2. **Engine CPU throughput benchmark (Task 42):** Build and test the deterministic worker-thread benchmark harness, run 50k and 100k candle measurements, and save `engine-throughput-v1/` evidence.
3. **Concurrent jobs and API isolation benchmark (Tasks 43 and 44):** Build and unit-test the event-loop probe, local kline stub, and isolation orchestrator, then run harness validation and three measured runs (`api-isolation-v1/`).
4. **CV evidence, demo guide, and exit (Task 45):** Record measured metrics in `cv-goal.md`, write `demo-guide.md`, update stale Phase 6 references in `docs/architecture/`, and close Phase 6.

### Phase 6 completion step

Each Phase 6 task (Tasks 41 to 45) uses the same completion checklist as [Phase 5 completion step](#phase-5-completion-step).

## Next Phase

- Phase 6 is the final phase of this Strategy and Backtest implementation plan. Follow-up work (Discovery Search and Continuous Loop) belongs in a separate plan.
