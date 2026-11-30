# Task 20 Report: Persistence, API, and async worker design

Read this file to see the Phase 4 architecture updates, accepted ADRs, independent review resolution, Phase 5 integration test scenarios, and check results.

## Scope and delegation

On 2026-11-30, the product owner authorized the agent to execute Phase 4.
The authorization covers proposing and resolving open architecture decisions without waiting for separate approval.
This task updates `docs/architecture/20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, `30-decisions.md`, `README.md`, and Phase 4 tracking files.
No production code or test code changed in this task.

## Architecture and decisions

The agent resolved four architecture trade-offs as Accepted ADRs in `docs/architecture/30-decisions.md` under product-owner delegation:

- `ADR-016`: Separate `strategies` and append-only `strategy_versions`. Enforce case-insensitive name uniqueness and one signal source with partial unique indexes. Use `revision` for optimistic locking, `deleted_at` with a 15-second server restore window, and an advisory lock for the library item cap.
- `ADR-017`: Enforce one active manual backtest per user with a partial unique index on `backtest_runs`. Store immutable snapshots, `strategy_origin`, and `last_heartbeat_at`. Split `backtest_trades` (unbounded `NUMERIC` columns) and `backtest_run_series` from `backtest_runs`.
- `ADR-018`: Hide `pg-boss` and PostgreSQL `LISTEN/NOTIFY` behind `BacktestJobQueue` and `BacktestProgressBus`. Execute `packages/engine` inside `worker_threads` with a `SharedArrayBuffer` cancel flag, a 25-second force-terminate safety net, and a 30-second orphan-run sweeper.
- `ADR-019`: Serve Backtest progress on a dedicated `/api/backtests/ws` endpoint with its own per-user connection limit. Protect URL import against SSRF with DNS pre-resolution, private IP blocking across up to 5 redirects, and a 2 MB text-only body cap.

The agent updated `20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, and the driver matrix in `docs/architecture/README.md`.

## Independent review resolution

A read-only `review-change` subagent reviewed the Phase 4 diff and reported 8 findings (1 high, 4 medium, 3 low).
The agent fixed all 8 findings:

- Added `strategy_origin` (`builtin`, `library`, `unsaved`) to `backtest_runs` so drift detection separates deleted library items from unsaved runs.
- Fixed current Web endpoint counts in `22-api-endpoints.md` to match `apps/web/app/api/strategies.ts` (10 endpoints) and `apps/web/app/api/backtest.ts` (5 endpoints).
- Added `429 RATE_LIMITED` to preview and backtest creation contracts and documented key-prefix isolation in the `rate_limit` table.
- Added the 30-second orphan-run sweeper and `last_heartbeat_at` so worker crashes release the active-run lock.
- Deleted the copied candle count from `ADR-018`, switched `NUMERIC` columns to unbounded `numeric`, added sources and reasons for agent-proposed numbers, and documented `WS_BACKTEST_MAX_CONNECTIONS_PER_USER`.

## Phase 5 integration test scenarios

Phase 5 writes these failing integration and contract tests before production code:

| Area | Scenario | Expected outcome |
| --- | --- | --- |
| Library versioning | Create, edit, and rename a strategy (`SE-09`, `SE-19`, `SL-06`) | Edit increments patch version and inserts a `strategy_versions` row. Rename keeps the version unchanged. |
| Optimistic locking | Send two edits with the same `expectedRevision` (`SE-49`) | First edit returns `200`. Second edit returns `409 STRATEGY_CONFLICT`. |
| Library cap and Undo | Create item 201 concurrently, delete, and restore inside and outside 15 s (`SL-25` to `SL-27`) | Item 201 returns `409 LIBRARY_LIMIT_REACHED`. Restore works inside 15 s and returns `410 RESTORE_WINDOW_EXPIRED` after 15 s. |
| Ownership isolation | User B requests User A's strategy or backtest run (`SL-28`, `BT-90`) | API returns `404` with the same body as a missing ID. |
| Active-run guard | Send two concurrent `POST /api/backtests` requests for one user (`BT-18`, `BT-47`) | One request returns `201`. The other returns `409 BACKTEST_ALREADY_RUNNING` with `activeRun`. |
| Snapshot isolation | Edit, rename, and delete a strategy after a run starts (`BT-11`, `BT-28`, `SL-23`) | Run completes with original rules and reports `drift.deletedFromLibrary = true` only when `strategy_origin = 'library'`. |
| Cancellation race | Cancel a running job and cancel a job that finishes first (`BT-20`, `BT-85`, `BT-112`) | Running job transitions once to `cancelled`. Finishing job keeps `completed` and never flips to `cancelled`. |
| Worker crash recovery | Kill worker mid-run and run the orphan-run sweeper (`QA-07`, `BT-18`) | Sweeper marks the orphaned run `failed` (`WORKER_CRASHED`) and unblocks the next manual run. |
| WebSocket progress and revocation | Open `/api/backtests/ws` in two tabs, run a backtest, then revoke session (`BT-88`, `MK-121`) | Both tabs receive monotonic progress and terminal events. Session revocation closes both sockets with `4401`. |
| URL import SSRF | Send `127.0.0.1` and a public URL that returns `302` to `169.254.169.254` (`SE-53`) | Both requests return `400 URL_NOT_PUBLIC` without opening the private target. |

## Verification

| Check | Result |
| --- | --- |
| `pnpm check:docs` | Zero findings in changed files. Exit 1 from 28 pre-existing findings in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `pnpm exec prettier --check <changed files>` | Exit 0 across all changed Markdown files. |
| `ste-lint.py` on Task 20 plan and report | Exit 0, zero hard violations. |
| `review-change` subagent | 8 findings reported and fixed. Final checks passed after edits. |

## What the checks do not prove

- Phase 4 produces architecture documents only. No Drizzle migration, API route, WebSocket gateway, or worker handler exists yet.
- Runtime concurrency, cancellation timing, and SSRF socket binding remain unexecuted until Phase 5 runs the integration and E2E suites.
