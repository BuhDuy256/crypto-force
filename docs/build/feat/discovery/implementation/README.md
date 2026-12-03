# Discovery, Leaderboard, and Continuous Loop Implementation Plan

Read this file to learn the goal, decisions, global constraints, phase roadmap, and active tasks for Discovery, Leaderboard, and Continuous Strategy Loop.

> **For executors:** Do one task at a time, in the order of the [Tasks](#tasks) table. Read Global Constraints, Decisions, and your task file before editing code. Generate concrete `plan/task-NN-<slug>.md` files only for the active phase after earlier decisions close. Write each task report in `reports/`.

**Goal:** Deliver the Discovery workflow (Strategy Search, Top-K Leaderboard, embedded Composite Builder, and Continuous Strategy Loop). Support pluggable generators, bounded stop conditions, resilient async execution, and benchmark evidence.

**Approach:** Follow numbered phases in order. Start with stubbed UI and approved requirements. Then design and implement search generators, persistence, async loop orchestration, WebSocket updates, and benchmark runs.

**Tech stack:** TypeScript (strict), Node.js `>=22.22` (ESM), `pnpm` from the root `packageManager` field, React Router 8, TanStack Query, React Hook Form, Zod, Tailwind CSS, shadcn/ui, TanStack Table. Backend uses Express, `ws`, PostgreSQL, Drizzle ORM, `pg-boss`, `worker_threads`, Vitest, and Playwright.

**Sources:** [Knowledge and CV Goals](cv-goal.md), [Project Brief](../../../../UCs/sources/project-brief.md), [Discovery Requirements](../../../../design/prototype/docs/requirements/discovery.md), [Evaluation, Ranking & Leaderboard](../../../../architecture/14-evaluation.md), [Strategy Search & Continuous Loop](../../../../architecture/15-search.md), [Quality Attributes](../../../../UCs/quality-attributes.md), and [Open Questions](../../../../open-questions.md).

## Decisions

| Topic                                | Decision                                                                                                                                                                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan location                        | Store this plan in `docs/build/feat/discovery/implementation/`. Store task files in `plan/` and execution reports in `reports/` inside this folder.                                                                                                                         |
| Just-in-time task creation           | Generate `plan/task-NN-<slug>.md` files only for the active phase after earlier phase decisions close.                                                                                                                                                                      |
| Phase 1 execution model              | Group Phase 1 into two coarse tasks (prototype migration and UC draft) executed by the main model, one task per chat session.                                                                                                                                               |
| Phase 1 UI scope                     | Migrate Search configuration, Search activity, Leaderboard (with empty state from `States.dc.html`), embedded `CompositeBuilderPage`, and **Re-test** handoff to `/backtest`. Defer `AppHeader` notifications/global search, Realtime onboarding, and Settings preferences. |
| Engine reuse boundary                | Reuse `packages/engine` (`runBacktest`, `evaluateBacktest`, `calculateBacktestScore`, and `StrategyRegistry`) without duplicating indicator or backtesting logic.                                                                                                           |
| Composite Builder embedding          | Embed the existing Composite Builder built in Strategy and Backtest rather than maintaining a second builder implementation.                                                                                                                                                |
| Search vs. manual Backtest isolation | Keep Search candidate evaluations separate from manual `backtest_runs` history and per-candidate notifications. Create a manual run only when the user selects **Re-test**.                                                                                                 |
| Queue and scaling boundary           | Start on the existing `pg-boss` and PostgreSQL infrastructure behind queue/bus ports. Switch to Redis/BullMQ only when benchmark measurements show PostgreSQL/pg-boss is the bottleneck.                                                                                    |
| Evidence integrity                   | Record only measured benchmark numbers from reproducible runs in `cv-goal.md`. Never fabricate baselines or estimate metrics.                                                                                                                                               |
| Phase 3 design                       | Read [Phase 3 Execution Design](plan/README.md) for exact contracts, indexing, identity, seeded sampling, and review focus.                                                                                                                                                 |
| Phase 3 orchestration                | One new sub-agent executes each task. The orchestrator reviews each result and continues through Phase 3 without another human approval gate.                                                                                                                               |

## Global Constraints

- Operating system: Windows. Run commands from the repository root (`C:\Users\Duy\Desktop\crypto-force`).
- Runtime and package manager: Use Node.js `>=22.22` (ESM). Use the root `packageManager` field for the pnpm version (currently `pnpm@12.25.1`). The product owner approved this configuration on 2026-12-03.
- Dependency boundaries: Put shared Zod contracts in `packages/shared`. Put zero-I/O search generation in `packages/engine`. Never import `apps/api` or `apps/worker` source inside `apps/web`.
- Scoped verification: Run ESLint, workspace typecheck, targeted tests, `pnpm exec prettier --check <changed-files>`, and `pnpm check:docs` for changed docs. Do not run `pnpm check` unless a person asks for it.
- Rule enforcement: Never add `eslint-disable`, `@ts-expect-error`, or warning comments (`todo`, `fixme`, `hack`, `xxx`).
- Language rules: Write plan files and task reports in English using short active sentences and strict ASD-STE100 rules. Write repository docs under `docs/UCs/` and `docs/architecture/` in Vietnamese per `docs/conventions/docs.md`.
- Graph navigation: Before each source exploration question, run `graphify query`. Verify inferred results on source. Run `graphify affected` before changing an existing shared symbol and `graphify update .` after code changes.
- Existing docs baseline: `pnpm check:docs` reports 28 existing problems in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. The same unchanged baseline is permitted. New errors are not permitted.
- Existing exports baseline: `pnpm check:exports` reports 16 unused exports and 16 unused exported types in unchanged API, Web, and Worker files. The orchestrator accepts this baseline for Tasks 5 through 8. New issues are not permitted.
- Verification evidence: Each new test must fail once on absent behavior or a product defect. Record the failing assertion and restored passing result. Use independent review before reporting completion.

### Task protocol

Each task obeys this protocol. A task file adds only its special conditions and actions.

**STOP when:**

- A command shows a scope or product contradiction that the task cannot resolve. Correct local tool paths, formatting, and scoped lint errors before retrying. Record each retry in the report.
- A file differs from the description in the task.
- The task needs a decision that the task does not contain.
- The same step fails two times.

**Forbidden:**

- Change a file outside the `Files` block of the task.
- Delete, skip, or weaken a test or lint rule.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.
- Commit or push without explicit user instruction.

**Files of each task:** In addition to its `Files` block, each task updates `README.md`, its own task file, and `reports/README.md`, and creates `reports/task-NN-<slug>.md`.

**Step `Write the report file and stop`:**

1. Mark the other steps as `- [x]` in the task file. Change the task row in `README.md` to `Done` and link `reports/task-NN-<slug>.md`.
2. Create `reports/task-NN-<slug>.md` with a one-sentence purpose line, files changed, and commands run with exit codes and summary lines. List any STOP or retry events (`none` if none occurred) and what the commands do not prove.
3. Add a row for the task in `reports/README.md` and run `pnpm check:docs`.
4. Mark this step as `- [x]`, stop, and send the report summary.

### Phase 2 decision authority

The product owner delegated all Phase 2 product decisions to the agent on 2026-12-03.
This authority includes questions that result from those decisions.
Use the Project Brief as the main decision basis. Record the reason and trade-offs for each decision.
Resolve task-scope differences and missing decisions within Phase 2. These conditions do not require a pause for approval.
This authority replaces the conflicting STOP and Files restrictions for Phase 2.
Do not commit, push, or implement later phases under this authority.

## Review Focus

- **Pluggable generator boundary:** Verify that adding a new `StrategyGenerator` (for example `DomainGuidedGenerator`) requires zero edits to backtester, evaluator, or ranking logic.
- **Stop-condition enforcement:** Verify that no loop runs unbounded. A session must stop as soon as it reaches any enabled stop condition (candidates, time, or stagnant rounds).
- **Session lifecycle races:** Verify Pause, Resume, Stop, and worker crash recovery preserve evaluated count and Top-K Leaderboard integrity without duplicate or lost updates.
- **Re-test handoff integrity:** Verify that selecting **Re-test** on a Leaderboard candidate hands valid rules to Backtest and links to a matching Library item when applicable.

## Phases

Each phase runs in order. Generate concrete `plan/task-NN-<slug>.md` files for one phase only when that phase becomes `Active`.

| Phase | Name                                             | Status  | Scope and Exit Gate                                                                                                                                                                                                                                                                  |
| ----- | ------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | Scope and Stubbed UI                             | Done    | Implement `/discovery` with MSW stubs: Search settings, lifecycle controls, Search activity progress, Top-K Leaderboard (sort, responsive cards, empty state, Re-test handoff), and embedded Composite Builder. Draft observable behavior in `docs/UCs/discovery.md`.                |
| 2     | Requirements and Domain Rules                    | Done    | Resolve open Discovery questions (search space, parameter grids, Top-K cap, concurrency limits, failure/retry semantics, and retention). Complete `docs/UCs/discovery.md` and update `docs/UCs/quality-attributes.md`.                                                               |
| 3     | Pure Search Generator Design and Core            | Done    | Complete `docs/architecture/15-search.md` and ADRs in `30-decisions.md`. Define shared search contracts in `packages/shared`. Implement zero-I/O `StrategyGenerator` interface, `RandomGenerator`, and `DomainGuidedGenerator` in `packages/engine` with deterministic seeded tests. |
| 4     | Persistence, API, and Continuous Loop Design     | Done    | Update `20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, and `30-decisions.md` for search sessions, candidate results, Top-K Leaderboard queries, WebSocket events, and loop recovery.                                                               |
| 5     | Backend, Worker Loop, and End-to-End Integration | Pending | Implement Drizzle migrations, Search session and Leaderboard APIs, worker loop orchestration, and WebSocket progress push. Wire the real UI and add Playwright E2E tests including Re-test handoff.                                                                                  |
| 6     | Extensibility Proof, Benchmarks, and CV Evidence | Pending | Prove generator extensibility with zero core edits, benchmark candidate throughput and Leaderboard latency, evaluate `pg-boss` vs. Redis scaling thresholds, and record verified metrics in `cv-goal.md`.                                                                            |

## Tasks

Phases 1 through 4 are complete. Phase 5 is next and remains Pending. Read [Phase 4 Execution Design](plan/phase-4-design.md) for diagnosis, decisions, and task order. Read [Phase 3 Execution Design](plan/README.md) for its contracts and algorithms. See [Execution Reports](reports/README.md) for task results.

| Task | Phase | Status | File                                                                                                | Report                                                       |
| ---- | ----- | ------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1    | 1     | Done   | [Migrate Discovery Prototype to Stubbed Web UI](plan/task-01-migrate-discovery-prototype.md)        | [Report](reports/task-01-migrate-discovery-prototype.md)     |
| 2    | 1     | Done   | [Draft Discovery Use Cases](plan/task-02-draft-discovery-ucs.md)                                    | [Report](reports/task-02-draft-discovery-ucs.md)             |
| 3    | 2     | Done   | [Complete Discovery Requirements and Domain Rules](plan/task-03-complete-discovery-domain-rules.md) | [Report](reports/task-03-complete-discovery-domain-rules.md) |
| 4    | 3     | Done   | [Design Pure Search](plan/task-04-design-pure-search.md)                                            | [Report](reports/task-04-design-pure-search.md)              |
| 5    | 3     | Done   | [Define Search Contracts](plan/task-05-define-search-contracts.md)                                  | [Report](reports/task-05-define-search-contracts.md)         |
| 6    | 3     | Done   | [Index the Finite Search Space](plan/task-06-index-search-space.md)                                 | [Report](reports/task-06-index-search-space.md)              |
| 7    | 3     | Done   | [Implement Seeded Generators](plan/task-07-implement-seeded-generators.md)                          | [Report](reports/task-07-implement-seeded-generators.md)     |
| 8    | 3     | Done   | [Verify the Pure Search Core](plan/task-08-verify-search-core.md)                                   | [Report](reports/task-08-verify-search-core.md)              |
| 9    | 4     | Done   | [Design Search Lifecycle and Recovery](plan/task-09-design-search-lifecycle.md)                     | [Report](reports/task-09-design-search-lifecycle.md)         |
| 10   | 4     | Done   | [Design Search Persistence and Top-K](plan/task-10-design-search-persistence.md)                    | [Report](reports/task-10-design-search-persistence.md)       |
| 11   | 4     | Done   | [Design Search HTTP and WebSocket Contracts](plan/task-11-design-search-contracts.md)               | [Report](reports/task-11-design-search-contracts.md)         |
| 12   | 4     | Done   | [Design Search Security and Reconcile Architecture](plan/task-12-design-search-security.md)         | [Report](reports/task-12-design-search-security.md)          |
| 13   | 4     | Done   | [Review Phase 4 Search Design](plan/task-13-verify-search-design.md)                                | [Report](reports/task-13-verify-search-design.md)            |

## Cross-Feature Dependencies

| Link                               | Other feature         | Handoff                                                                                           |
| ---------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| Pure backtest and scoring          | Strategy and Backtest | Discovery reuses `packages/engine` (`runBacktest`, `evaluateBacktest`, `calculateBacktestScore`). |
| Embedded Composite Builder         | Strategy and Backtest | Discovery embeds the `/composite` builder component.                                              |
| Re-test candidate in Backtest      | Strategy and Backtest | Discovery sends valid candidate rules to `/backtest` and links matching Library items.            |
| Historical candles for search      | Market Data           | Worker loads historical candles through the existing `MarketDataProvider` adapter.                |
| Sentiment strategy in search space | News and Sentiment    | Deferred until News and Sentiment approves sentiment strategy semantics.                          |
