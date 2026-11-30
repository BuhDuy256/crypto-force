# Task 20: Persistence, API, and async worker design

Read this file to execute Phase 4 for Strategy Library persistence, Backtest run snapshots, REST and WebSocket contracts, worker lifecycle, security controls, and ADRs.

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`
- `docs/UCs/strategy-engine.md`
- `docs/UCs/backtest.md`
- `docs/UCs/quality-attributes.md`
- `docs/conventions/architecture.md`
- `docs/conventions/docs.md`
- `docs/conventions/mermaid.md`
- `.agents/skills/write-architecture-doc/SKILL.md`

**Files:**

- Change: `docs/architecture/20-state-machine.md`
- Change: `docs/architecture/21-database.md`
- Change: `docs/architecture/22-api-endpoints.md`
- Change: `docs/architecture/23-security.md`
- Change: `docs/architecture/30-decisions.md`
- Change: `docs/architecture/README.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-20-persistence-api-and-async-worker-design.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-20-persistence-api-and-async-worker-design.md`

**STOP when:**

- A command output does not match `Expected`.
- A check reports a new error in a changed file.
- The same step fails two times.

**Forbidden:**

- Edit production code or test files in `apps/` or `packages/`.
- Copy numeric values from `docs/UCs/` into `docs/architecture/` instead of citing the rule ID.
- Leave unverified claims about the current codebase or environment state.

- [x] **Step 1: Update `docs/architecture/20-state-machine.md`**

Add Backtest run lifecycle (`running`, `completed`, `failed`, `cancelled`), terminal-state lock, cooperative cancellation race, worker execution states (`pg-boss` + `worker_threads` + `BacktestProgressBus`), and WebSocket progress synchronization. Keep the distinction between implemented code and Phase 4 design explicit.

- [x] **Step 2: Update `docs/architecture/21-database.md`**

Add the target persistence model for `strategies`, `strategy_versions`, `backtest_runs`, `backtest_trades`, and `backtest_run_series`.
Define primary keys, foreign keys, and partial unique indexes.
Cover case-insensitive strategy names, one active manual run per user, and one Realtime signal source per user.
Define `NUMERIC` precision columns, the soft-delete Undo window, and the migration boundary.

- [x] **Step 3: Update `docs/architecture/22-api-endpoints.md`**

Define REST contracts for Strategy Library, Composite Builder, Strategy Preview, and Backtest runs.
Define the `/api/backtests/ws` WebSocket progress channel, `BacktestJobQueue`, and `BacktestProgressBus`.
Define error codes, observability log fields, and Phase 5 schema alignment notes.

- [x] **Step 4: Update `docs/architecture/23-security.md`**

Add trust boundaries and controls for Strategy Library and Backtest.
Cover per-user ownership isolation (`404` on foreign IDs), the 200-item library cap with a concurrency lock, and the single active manual run guard.
Cover SSRF protection for URL import, `/api/backtests/ws` upgrade and session revocation checks, and log redaction for worker and URL fetch.

- [x] **Step 5: Add ADRs in `docs/architecture/30-decisions.md` and update `docs/architecture/README.md`**

Add `ADR-016` to `ADR-019` with status `Accepted (2026-11-30, theo ủy quyền của product owner)`.
Cover versioned library persistence, the active-run guard, immutable run snapshots, async worker ports, `/api/backtests/ws`, and URL SSRF controls.
Update the driver matrix and summary in `docs/architecture/README.md`.

- [x] **Step 6: Run scoped checks and independent review**

Run `pnpm check:docs` and check for zero findings in changed files.
Run `pnpm exec prettier --check` on all changed Markdown files.
Run `ste-lint.py` on the Task 20 plan and report files.
Run the `review-change` skill on the diff and fix all valid findings.

- [x] **Step 7: Update tracking and write the Phase 4 report**

Define concrete Phase 5 integration test scenarios in `reports/task-20-persistence-api-and-async-worker-design.md`.
Mark Phase 4 and Task 20 as `Done` in `README.md` and add Task 20 to `reports/README.md`.
