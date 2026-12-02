# Discovery, Leaderboard, and Continuous Loop Implementation Plan

Read this file to learn the goal, decisions, global constraints, phase roadmap, and active tasks for Discovery, Leaderboard, and Continuous Strategy Loop.

> **For executors:** Do one task at a time, in the order of the [Tasks](#tasks) table. Read Global Constraints, Decisions, and your task file before editing code. Generate concrete `plan/task-NN-<slug>.md` files only for the active phase after earlier decisions close. Write each task report in `reports/`.

**Goal:** Deliver the Discovery workflow (Strategy Search, Top-K Leaderboard, embedded Composite Builder, and Continuous Strategy Loop) with pluggable generators, bounded stop conditions, resilient async execution, and verified benchmark evidence.

**Approach:** Follow numbered phases in order. Start with stubbed UI and confirmed requirements, then design and implement search generators, persistence, async loop orchestration, real-time WebSocket updates, and benchmark verification.

**Tech stack:** TypeScript (strict), Node.js `>=22.22` (ESM), `pnpm` 9, React Router 8, TanStack Query, React Hook Form, Zod, Tailwind CSS, shadcn/ui, TanStack Table. Backend uses Express, `ws`, PostgreSQL, Drizzle ORM, `pg-boss`, `worker_threads`, Vitest, and Playwright.

**Sources:** [Knowledge and CV Goals](cv-goal.md), [Project Brief](../../../../UCs/sources/project-brief.md), [Discovery Requirements](../../../../design/prototype/docs/requirements/discovery.md), [Evaluation, Ranking & Leaderboard](../../../../architecture/14-evaluation.md), [Strategy Search & Continuous Loop](../../../../architecture/15-search.md), [Quality Attributes](../../../../UCs/quality-attributes.md), and [Open Questions](../../../../open-questions.md).

## Decisions

| Topic | Decision |
| --- | --- |
| Plan location | Store this plan in `docs/build/feat/discovery/implementation/`. Store task files in `plan/` and execution reports in `reports/` inside this folder. |
| Just-in-time task creation | Generate `plan/task-NN-<slug>.md` files only for the active phase after earlier phase decisions close. |
| Engine reuse boundary | Reuse `packages/engine` (`runBacktest`, `evaluateBacktest`, `calculateBacktestScore`, and `StrategyRegistry`) without duplicating indicator or backtesting logic. |
| Composite Builder embedding | Embed the existing Composite Builder built in Strategy and Backtest rather than maintaining a second builder implementation. |
| Search vs. manual Backtest isolation | Keep Search candidate evaluations separate from manual `backtest_runs` history and per-candidate notifications; create a manual run only when the user selects **Re-test**. |
| Queue and scaling boundary | Start on the existing `pg-boss` and PostgreSQL infrastructure behind queue/bus ports. Switch to Redis/BullMQ only when benchmark measurements show PostgreSQL/pg-boss is the bottleneck. |
| Evidence integrity | Record only measured benchmark numbers from reproducible runs in `cv-goal.md`. Never fabricate baselines or estimate metrics. |

## Global Constraints

- Operating system: Windows. Run commands from the repository root (`C:\Users\Duy\Desktop\crypto-force`).
- Runtime and package manager: Use Node.js `>=22.22` (ESM) and `pnpm` 9.
- Dependency boundaries: Put shared Zod contracts in `packages/shared`. Put zero-I/O search generation in `packages/engine`. Never import `apps/api` or `apps/worker` source inside `apps/web`.
- Scoped verification: Run ESLint, workspace typecheck, targeted tests, `pnpm exec prettier --check <changed-files>`, and `pnpm check:docs` for changed docs. Do not run `pnpm check` unless a person asks for it.
- Rule enforcement: Never add `eslint-disable`, `@ts-expect-error`, or warning comments (`todo`, `fixme`, `hack`, `xxx`).
- Language rules: Write plan files and task reports in English using short active sentences and strict ASD-STE100 rules. Write repository docs under `docs/UCs/` and `docs/architecture/` in Vietnamese per `docs/conventions/docs.md`.

## Review Focus

- **Pluggable generator boundary:** Verify that adding a new `StrategyGenerator` (for example `DomainGuidedGenerator`) requires zero edits to backtester, evaluator, or ranking logic.
- **Stop-condition enforcement:** Verify that no loop runs unbounded and that a session stops as soon as any enabled stop condition (candidates, time, or stagnant rounds) is reached.
- **Session lifecycle races:** Verify Pause, Resume, Stop, and worker crash recovery preserve evaluated count and Top-K Leaderboard integrity without duplicate or lost updates.
- **Re-test handoff integrity:** Verify that selecting **Re-test** on a Leaderboard candidate hands valid rules to Backtest and links to a matching Library item when applicable.

## Phases

Each phase runs in order. Generate concrete `plan/task-NN-<slug>.md` files for one phase only when that phase becomes `Active`.

| Phase | Name | Status | Scope and Exit Gate |
| --- | --- | --- | --- |
| 1 | Scope and Stubbed UI | Pending | Implement the Discovery screen (`/discovery`) with MSW stubs: Search settings (method and 3 stop conditions), session lifecycle controls (Start, Pause, Resume, Stop, Retry), Search activity progress, Top-K Leaderboard (sort, responsive cards, Re-test handoff), and embedded Composite Builder. Draft observable behavior in `docs/UCs/discovery.md`. |
| 2 | Requirements and Domain Rules | Pending | Resolve open Discovery questions (search space, parameter grids, Top-K cap, concurrency limits, failure/retry semantics, and retention). Complete `docs/UCs/discovery.md` and update `docs/UCs/quality-attributes.md`. |
| 3 | Pure Search Generator Design and Core | Pending | Complete `docs/architecture/15-search.md` and ADRs in `30-decisions.md`. Define shared search contracts in `packages/shared`. Implement zero-I/O `StrategyGenerator` interface, `RandomGenerator`, and `DomainGuidedGenerator` in `packages/engine` with deterministic seeded tests. |
| 4 | Persistence, API, and Continuous Loop Design | Pending | Update `20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, and `30-decisions.md` for search sessions, candidate results, Top-K Leaderboard queries, WebSocket events, and loop recovery. |
| 5 | Backend, Worker Loop, and End-to-End Integration | Pending | Implement Drizzle migrations, Search session and Leaderboard APIs, worker loop orchestration, WebSocket progress/leaderboard push, real UI wiring, and full-stack Playwright E2E tests including Re-test handoff to Backtest. |
| 6 | Extensibility Proof, Benchmarks, and CV Evidence | Pending | Prove generator extensibility with zero core edits, benchmark candidate throughput and Leaderboard latency, evaluate `pg-boss` vs. Redis scaling thresholds, and record verified metrics in `cv-goal.md`. |

## Tasks

No tasks generated yet. Generate Phase 1 tasks in `plan/` after Phase 1 scope is approved.

| Task | Phase | Status | File | Report |
| --- | --- | --- | --- | --- |
| — | — | Pending | Generate when Phase 1 becomes Active | — |

## Cross-Feature Dependencies

| Link | Other feature | Handoff |
| --- | --- | --- |
| Pure backtest and scoring | Strategy and Backtest | Discovery reuses `packages/engine` (`runBacktest`, `evaluateBacktest`, `calculateBacktestScore`). |
| Embedded Composite Builder | Strategy and Backtest | Discovery embeds the `/composite` builder component. |
| Re-test candidate in Backtest | Strategy and Backtest | Discovery sends valid candidate rules to `/backtest` and links matching Library items. |
| Historical candles for search | Market Data | Worker loads historical candles through the existing `MarketDataProvider` adapter. |
| Sentiment strategy in search space | News and Sentiment | Deferred until News and Sentiment approves sentiment strategy semantics. |
