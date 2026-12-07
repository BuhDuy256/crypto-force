# Discovery, Leaderboard, and Continuous Loop Implementation Plan

Read this file for the Discovery plan, constraints, task order, and phase gates.

> **For executors:** Follow [task order](#tasks). Read Global Constraints, Decisions, and your task file. Write reports in `reports/` . Create new task files only for the active phase.

**Goal:** Deliver Strategy Search, Top-K, embedded Composite Builder, and Continuous Strategy Loop.

**Approach:** Complete requirements and pure generation first, then durable execution and Web integration. Phase 6 owns benchmarks.

**Tech stack:** TypeScript, Node.js, pnpm, React Router, TanStack Query, Zod, Tailwind/shadcn, Express, PostgreSQL/Drizzle, pg-boss, worker_threads, Vitest, and Playwright.

**Sources:** [Demo guide](demo-guide.md), [Discovery](../../../../UCs/discovery.md), [Search architecture](../../../../architecture/15-search.md), [Quality Attributes](../../../../UCs/quality-attributes.md), and [CV Goals](cv-goal.md).

## Decisions

| Topic | Decision |
| --- | --- |
| Plan location | Store this plan in `docs/build/feat/discovery/implementation/` . Store task files in `plan/` and execution reports in `reports/` inside this folder. |
| Just-in-time task creation | Generate `plan/task-NN-<slug>.md` files only for the active phase after earlier phase decisions close. |
| Engine reuse boundary | Reuse `packages/engine` ( `runBacktest` , `evaluateBacktest` , `calculateBacktestScore` , and `StrategyRegistry` ) without duplicating indicator or backtesting logic. |
| Composite Builder embedding | Embed the existing Composite Builder built in Strategy and Backtest rather than maintaining a second builder implementation. |
| Search vs. manual Backtest isolation | Keep Search candidate evaluations separate from manual `backtest_runs` history and per-candidate notifications. Create a manual run only when the user selects **Re-test**. |
| Queue and scaling boundary | Start on the existing `pg-boss` and PostgreSQL infrastructure behind queue/bus ports. Switch to Redis/BullMQ only when benchmark measurements show PostgreSQL/pg-boss is the bottleneck. |
| Evidence integrity | Record only measured benchmark numbers from reproducible runs in `cv-goal.md` . Never fabricate baselines or estimate metrics. |
| Phase 5 design | [Execution design](plan/phase-5-design.md). [Wave 2 decisions](plan/phase-5-wave-2-design.md). |
| Phase 5 orchestration | One new sub-agent executes each task. The orchestrator reviews each report. The orchestrator accepted Wave 1, Wave 2, Task 39, and Task 40. |
| Phase 5 gate decisions | Keep `strategyId: null` on Re-test (DI-104). Keep the dispatcher permit-limit hold and document it in `docs/architecture/20-state-machine.md` (approved 2026-12-06). |
| Phase 6 execution decisions | Prove generator extensibility with `StratifiedGenerator` ( `QA-02` , `QA-20` ) without changing `SearchMethod` UI enum values. Benchmark the compiled Search artifact ( `QA-18` , `QA-22` 3-block vs. 4-block split) and 4-tier scaling ( `1, 2, 4, 8` concurrent evaluations, `64` candidates per tier) before deciding `pg-boss` vs. Redis ( `ADR-030` ). Keep `pg-boss` when `QA-21` passes, integrity stays at `0` violations, and queue/DB coordination overhead stays below `20%` . |

## Global Constraints

* Operating system: Windows. Run commands from the repository root (`C:\Users\Duy\Desktop\crypto-force`).
* Runtime and package manager: Use Node.js `>=22.22` (ESM). Use the root `packageManager` field for the pnpm version (currently `pnpm@12.25.1`). The product owner approved this configuration on 2026-12-03.
* Dependency boundaries: Put shared Zod contracts in `packages/shared`. Put zero-I/O search generation in `packages/engine`. Never import `apps/api` or `apps/worker` source inside `apps/web`.
* Scoped verification: Run ESLint, workspace typecheck, targeted tests,   `pnpm exec prettier --check <changed-files>`, and `pnpm check:docs` for changed docs. Do not run `pnpm check` unless a person asks for it.
* Rule enforcement: Never add `eslint-disable`,   `@ts-expect-error`, or warning comments (`todo`,   `fixme`,   `hack`,   `xxx`).
* Language rules: Write plan files and task reports in English using short active sentences and strict ASD-STE100 rules. Write repository docs under `docs/UCs/` and `docs/architecture/` in Vietnamese per `docs/conventions/docs.md`.
* Graph navigation: Before each source exploration question, run `graphify query`. Check inferred results on source. Run `graphify affected` before changing an existing shared symbol and `graphify update .` after code changes.
* Existing docs baseline: `pnpm check:docs` reports 28 existing problems in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The orchestrator accepts the same unchanged baseline. New errors are not permitted.
* Existing exports baseline: `pnpm check:exports` reports 16 unused exports and 16 unused exported types in unchanged API, Web, and Worker files. The orchestrator accepts this baseline for Tasks 14 through 39. New issues are not permitted, except the Task 19 exception in [Phase 5 Execution Design](plan/phase-5-design.md#verification-gate).
* Database tests: API and Worker integration tests need `pnpm db:up`. Run one test file at a time. Run one Playwright spec file at a time with `--workers=1`. Do not run the full `pnpm test:e2e` suite. The machine does not have enough memory for it.
* Verification evidence: Each new test must fail once on absent behavior or a product defect. Record the failing assertion and restored passing result. Use independent review before reporting completion.

### Task protocol

Each task obeys this protocol. A task file adds only its special conditions and actions.

**STOP when:**

* A command shows a scope or product contradiction that the task cannot resolve. Fix local tool paths, formatting, and scoped lint errors before retrying. Record each retry in the report.
* A file differs from the description in the task.
* The task needs a decision that the task does not contain.
* The same step fails two times.

**Forbidden:**

* Change a file outside the `Files` block of the task.
* Delete, skip, or weaken a test or lint rule.
* Add `eslint-disable`,   `@ts-expect-error`, or warning comments.
* Commit or push without explicit user instruction.

**Files of each task:** In addition to its `Files` block, each task updates `README.md` , its own task file, and `reports/README.md` , and creates `reports/task-NN-<slug>.md` .

**Step `Write the report file and stop` :**

1. Mark the other steps as `- [x]` in the task file. Change the task row in `README.md` to `Done` and link `reports/task-NN-<slug>.md`.
2. Create `reports/task-NN-<slug>.md` with a one-sentence purpose line, files changed, and commands run with exit codes and summary lines. List any STOP or retry events (`none` if none occurred) and what the commands do not prove.
3. Add a row for the task in `reports/README.md` and run `pnpm check:docs`.
4. Mark this step as `- [x]`, stop, and send the report summary.

### Approved Group 2 scope extension

The product owner approved the export-interface correction after the Group 2 STOP.
Tasks 25 through 28 may make unused Search exports internal.
The scope includes their owning artifact loader, candle codec, liveness, thread pool, and ledger repository.
The scope also includes the artifact-loader and candle-codec tests that imported internal error classes.
The public factories and runtime behavior stay intact. No new exports baseline exception applies.
The later-group execution protocol stays intact.

### Approved Group 4 execution exception

The owner approved one executor for Tasks 31 through 33 on 2026-12-05.
The group uses the union of those tasks' Files blocks and one final gate.
The owner also permits scoped task corrections without another permission request.
Each correction must preserve the product requirements and record its reason in the task report.
The approved additions cover zero-trade detail and audit metrics, affected read mapping, cursor visibility, and shared env tests.
Tasks 31 and 32 may reach 16, 000 bytes after formatting their complete code examples.
Later task files keep the 15, 000-byte bound and their existing execution protocol.
The three task reports retain separate evidence. No extra group report applies.

## Review Focus

* **Pluggable generator boundary:** Check that adding a new `StrategyGenerator` (for example `DomainGuidedGenerator`) requires zero edits to backtester, evaluator, or ranking logic.
* **Stop-condition enforcement:** Check that no loop runs unbounded. A session must stop as soon as it reaches any enabled stop condition (candidates, time, or stagnant rounds).
* **Session lifecycle races:** Check Pause, Resume, Stop, and worker crash recovery preserve evaluated count and Top-K Leaderboard integrity without duplicate or lost updates.
* **Re-test handoff integrity:** Check that selecting **Re-test** on a Leaderboard candidate hands valid rules to Backtest and links to a matching Library item when applicable.

## Phases

Create task files only for the Active phase.

| Phase | Name | Status | Scope and Exit Gate |
| --- | --- | --- | --- |
| 1 | Scope and Stubbed UI | Done | Implement `/discovery` with MSW stubs: Search settings, lifecycle controls, Search activity progress, Top-K Leaderboard (sort, responsive cards, empty state, Re-test handoff), and embedded Composite Builder. Draft observable behavior in `docs/UCs/discovery.md` . |
| 2 | Requirements and Domain Rules | Done | Resolve open Discovery questions (search space, parameter grids, Top-K cap, concurrency limits, failure/retry semantics, and retention). Complete `docs/UCs/discovery.md` and update `docs/UCs/quality-attributes.md` . |
| 3 | Pure Search Generator Design and Core | Done | Complete `docs/architecture/15-search.md` and ADRs in `30-decisions.md` . Define shared search contracts in `packages/shared` . Implement zero-I/O `StrategyGenerator` interface, `RandomGenerator` , and `DomainGuidedGenerator` in `packages/engine` with deterministic seeded tests. |
| 4 | Persistence, API, and Continuous Loop Design | Done | Update `20-state-machine.md` , `21-database.md` , `22-api-endpoints.md` , `23-security.md` , and `30-decisions.md` for search sessions, candidate results, Top-K Leaderboard queries, WebSocket events, and loop recovery. |
| 5 | Backend, Worker Loop, and End-to-End Integration | Done | Implement Drizzle migrations, Search session and Leaderboard APIs, worker loop orchestration, and WebSocket progress push. Wire the real UI and add Playwright E2E tests including Re-test handoff. |
| 6 | Extensibility Proof, Benchmarks, and CV Evidence | Done (Write manually at 07/11/2026) | Prove generator extensibility with zero core edits, benchmark candidate throughput and Leaderboard latency, evaluate `pg-boss` vs. Redis scaling thresholds, and record verified metrics in `cv-goal.md` . |

## Tasks

Phases 1 through 5 are complete. Phase 6 is Active. The orchestrator accepted Wave 1 (Tasks 14 through 19), Wave 2 (Tasks 20 through 38), Task 39, and Task 40. Designs: [Phase 5](plan/phase-5-design.md), [Wave 2](plan/phase-5-wave-2-design.md), [Phase 4](plan/phase-4-design.md), and [Phase 3](plan/README.md). [Reports](reports/README.md) hold results.

| Task | Phase | Status | File | Report |
| --- | --- | --- | --- | --- |
| 1 | 1 | Done | [Migrate Discovery Prototype to Stubbed Web UI](plan/task-01-migrate-discovery-prototype.md) | [Report](reports/task-01-migrate-discovery-prototype.md) |
| 2 | 1 | Done | [Draft Discovery Use Cases](plan/task-02-draft-discovery-ucs.md) | [Report](reports/task-02-draft-discovery-ucs.md) |
| 3 | 2 | Done | [Complete Discovery Requirements and Domain Rules](plan/task-03-complete-discovery-domain-rules.md) | [Report](reports/task-03-complete-discovery-domain-rules.md) |
| 4 | 3 | Done | [Design Pure Search](plan/task-04-design-pure-search.md) | [Report](reports/task-04-design-pure-search.md) |
| 5 | 3 | Done | [Define Search Contracts](plan/task-05-define-search-contracts.md) | [Report](reports/task-05-define-search-contracts.md) |
| 6 | 3 | Done | [Index the Finite Search Space](plan/task-06-index-search-space.md) | [Report](reports/task-06-index-search-space.md) |
| 7 | 3 | Done | [Implement Seeded Generators](plan/task-07-implement-seeded-generators.md) | [Report](reports/task-07-implement-seeded-generators.md) |
| 8 | 3 | Done | [Check the Pure Search Core](plan/task-08-check-search-core.md) | [Report](reports/task-08-check-search-core.md) |
| 9 | 4 | Done | [Design Search Lifecycle and Recovery](plan/task-09-design-search-lifecycle.md) | [Report](reports/task-09-design-search-lifecycle.md) |
| 10 | 4 | Done | [Design Search Persistence and Top-K](plan/task-10-design-search-persistence.md) | [Report](reports/task-10-design-search-persistence.md) |
| 11 | 4 | Done | [Design Search HTTP and WebSocket Contracts](plan/task-11-design-search-contracts.md) | [Report](reports/task-11-design-search-contracts.md) |
| 12 | 4 | Done | [Design Search Security and Reconcile Architecture](plan/task-12-design-search-security.md) | [Report](reports/task-12-design-search-security.md) |
| 13 | 4 | Done | [Review Phase 4 Search Design](plan/task-13-check-search-design.md) | [Report](reports/task-13-check-search-design.md) |
| 14 | 5 | Done | [Search Wire Contracts](plan/task-14-search-wire-contracts.md) | [Report](reports/task-14-search-wire-contracts.md) |
| 15 | 5 | Done | [Search Engine Artifact](plan/task-15-search-engine-artifact.md) | [Report](reports/task-15-search-engine-artifact.md) |
| 16 | 5 | Done | [Search Ledger Tables](plan/task-16-search-ledger-tables.md) | [Report](reports/task-16-search-ledger-tables.md) |
| 17 | 5 | Done | [Search Coordination Tables](plan/task-17-search-coordination-tables.md) | [Report](reports/task-17-search-coordination-tables.md) |
| 18 | 5 | Done | [Search Lifecycle Rules](plan/task-18-search-lifecycle-rules.md) | [Report](reports/task-18-search-lifecycle-rules.md) |
| 19 | 5 | Done | [Candle Snapshot Codec](plan/task-19-candle-snapshot-codec.md) | [Report](reports/task-19-candle-snapshot-codec.md) |
| 20 | 5 | Done | [Worker Ledger Repository](plan/task-20-worker-ledger-repository.md) | [Report](reports/task-20-worker-ledger-repository.md) |
| 21 | 5 | Done | [Artifact Loader and Registration](plan/task-21-artifact-loader.md) | [Report](reports/task-21-artifact-loader.md) |
| 22 | 5 | Done | [Process Liveness and Permits](plan/task-22-liveness-and-permits.md) | [Report](reports/task-22-liveness-and-permits.md) |
| 23 | 5 | Done | [Search Thread Pool](plan/task-23-search-thread-pool.md) | [Report](reports/task-23-search-thread-pool.md) |
| 24 | 5 | Done | [Worker Recovery Repository](plan/task-24-worker-recovery-repository.md) | [Report](reports/task-24-worker-recovery-repository.md) |
| 25 | 5 | Done | [Session Coordinator Step](plan/task-25-session-coordinator.md) | [Report](reports/task-25-session-coordinator.md) |
| 26 | 5 | Done | [Dispatcher and Queue](plan/task-26-dispatcher-and-queue.md) | [Report](reports/task-26-dispatcher-and-queue.md) |
| 27 | 5 | Done | [Evaluate Handler](plan/task-27-evaluate-handler.md) | [Report](reports/task-27-evaluate-handler.md) |
| 28 | 5 | Done | [Coordinator Manager and Worker Bootstrap](plan/task-28-coordinator-manager-and-bootstrap.md) | [Report](reports/task-28-coordinator-manager-and-bootstrap.md) |
| 29 | 5 | Done | [API Write Repository](plan/task-29-api-write-repository.md) | [Report](reports/task-29-api-write-repository.md) |
| 30 | 5 | Done | [API Read Repository and Cursor](plan/task-30-api-read-repository-and-cursor.md) | [Report](reports/task-30-api-read-repository-and-cursor.md) |
| 31 | 5 | Done | [API Service and Core Routes](plan/task-31-api-service-and-core-routes.md) | [Report](reports/task-31-api-service-and-core-routes.md) |
| 32 | 5 | Done | [API Action Routes](plan/task-32-api-action-routes.md) | [Report](reports/task-32-api-action-routes.md) |
| 33 | 5 | Done | [Search WebSocket and Bus](plan/task-33-search-websocket-and-bus.md) | [Report](reports/task-33-search-websocket-and-bus.md) |
| 34 | 5 | Done | [Cleanup and Account Deletion](plan/task-34-cleanup-and-account-deletion.md) | [Report](reports/task-34-cleanup-and-account-deletion.md) |
| 35 | 5 | Done | [Web Client and Revision Sync](plan/task-35-web-client-and-sync.md) | [Report](reports/task-35-web-client-and-sync.md) |
| 36 | 5 | Done | [Web Actions, History, and Notifications](plan/task-36-web-actions-and-history.md) | [Report](reports/task-36-web-actions-and-history.md) |
| 37 | 5 | Done | [Crash, Race, and Convergence Tests](plan/task-37-crash-race-and-convergence-tests.md) | [Report](reports/task-37-crash-race-and-convergence-tests.md) |
| 38 | 5 | Done | [Playwright E2E and Architecture](plan/task-38-playwright-and-architecture.md) | [Report](reports/task-38-playwright-and-architecture.md) |
| 39 | 5 | Done | [Independent Phase Review](plan/task-39-independent-phase-review.md) | [Report](reports/task-39-independent-phase-review.md) |
| 40 | 5 | Done | [Phase 5 Gate Corrections](plan/task-40-phase-5-gate-corrections.md) | [Report](reports/task-40-phase-5-gate-corrections.md) |
| 41 | 6 | Done | [Generator Extensibility Proof](plan/task-41-generator-extensibility-proof.md) | [Report](reports/task-41-generator-extensibility-proof.md) |
| 42 | 6 | Done (QA-18 failed) | [Search Artifact Throughput Benchmark](plan/task-42-artifact-throughput-benchmark.md) | [Report](reports/task-42-artifact-throughput-benchmark.md) |
| 43 | 6 | Done | [Multi-Account Scaling and API Isolation Benchmark Harness](plan/task-43-scaling-and-isolation-harness.md) | [Report](reports/task-43-scaling-and-isolation-harness.md) |
| 44 | 6 | Executed (QA-21 failed) | [Run Scaling Benchmark and Record pg-boss vs. Redis Decision](plan/task-44-run-scaling-benchmark-and-queue-decision.md) | [Report](reports/task-44-run-scaling-benchmark-and-queue-decision.md) |
| 45 | 6 | Done (exit open) | [Verified CV Evidence, Demo Guide, and Phase 6 Exit](plan/task-45-cv-evidence-demo-guide-and-exit.md) | [Report](reports/task-45-cv-evidence-demo-guide-and-exit.md) |

## Next revision

Phase 6 remains Active. Artifact latency failed. The complete four-tier run fails QA-21 at the Leaderboard read path and QA-03 above one tier. Task 45 records measured evidence and exit blockers. Optimize the Leaderboard read path and the permit and acceptance wait in Task 44b, then rerun the four tiers. Keep the current queue pending a passing isolation run and queue attribution (ADR-030).

## Cross-Feature Dependencies

| Link | Other feature | Handoff |
| --- | --- | --- |
| Pure backtest and scoring | Strategy and Backtest | Discovery reuses `packages/engine` ( `runBacktest` , `evaluateBacktest` , `calculateBacktestScore` ). |
| Embedded Composite Builder | Strategy and Backtest | Discovery embeds the `/composite` builder component. |
| Re-test candidate in Backtest | Strategy and Backtest | Discovery sends valid candidate rules to `/backtest` and links matching Library items. |
| Historical candles for search | Market Data | Worker loads historical candles through the existing `MarketDataProvider` adapter. |
| Sentiment strategy in search space | News and Sentiment | Deferred until News and Sentiment approves sentiment strategy semantics. |
