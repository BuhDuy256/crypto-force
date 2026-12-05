# Task 38: Playwright E2E and Architecture Report

Read this file for the Discovery flow E2E, the owner/expiry E2E, the red mutant evidence, and the architecture reconciliation. Phase 5 stays Active.

## Purpose

Task 38 adds two Playwright specs on the isolated Discovery server, records their screenshots and manifest, and reconciles the implemented Search architecture with the Phase 4 design. The official convergence report is still `passed: false`, so no quality target is marked achieved.

## Files changed

- `apps/web/playwright.discovery.config.ts`: focused suite for `e2e/discovery/*.spec.ts`. Chromium, one worker, no retries, trace retain-on-failure, service workers blocked, base URL `http://localhost:5188`. It builds the engine and starts `node --import tsx e2e/server.ts discovery` with `reuseExistingServer: false`.
- `apps/web/e2e/discovery/fixtures.ts`: real Auth account creation with the console verification link, the pinned RSI configuration, `previewAndStart`, `openFirstCandidate`, Discovery-only SQL, and the two-viewport screenshot helper.
- `apps/web/e2e/discovery/search-flow.spec.ts`: Search completed, candidate dialog, Re-test handoff, no Backtest row before Run, Save to Library, Library match, Run payload.
- `apps/web/e2e/discovery/search-access.spec.ts`: foreign and missing IDs return the same 404 body, expiry denies every route before cleanup, the saved Library copy remains, and no Backtest run exists.
- `apps/web/e2e/server.ts`: the `discovery` CLI entry now starts its Worker. The harness still starts the Worker itself because it imports `startE2eServer` instead of using the CLI entry.
- `apps/web/e2e/environment.ts`: the Discovery comment now says the focused Playwright config starts that server and the harness starts its own copy.
- `docs/architecture/14-evaluation.md`, `15-search.md`, `20-state-machine.md`, `21-database.md`, `22-api-endpoints.md`, `23-security.md`, `30-decisions.md`, `README.md`: implemented runtime, artifact replay, heartbeat liveness, terminal function, dispatch, cursors, cleanup, quarantine, queue boundary, Library match semver, FK wording and current limits.
- `docs/architecture/30-decisions.md`: ADR-028 for artifact replay, ABI and Node major; ADR-029 for heartbeat process, self-fence and permit quarantine. Existing Search ADRs point to the implemented mechanisms without changing their accepted decisions.
- `docs/testing/evidence/discovery/phase-5-e2e/`: manifest and six screenshots.
- `docs/testing/evidence/README.md`: evidence index link.
- `docs/build/feat/discovery/implementation/README.md`: Task 38 row changed to Done with the report link.
- `docs/build/feat/discovery/implementation/plan/task-38-playwright-and-architecture.md`: steps checked.
- This report and the reports index.

## Step 1 and 2: Playwright specs

The flow spec pins one RSI candidate (period 14, oversold 30, overbought 70), seed 7, Top-K 10, candidate budget 10, and the default BTCUSDT 5m evaluation. It uses the same RSI values as the engine progress test.

| Check | Expected |
| --- | --- |
| Search activity | `data-search-session` equals the started session; `data-search-status` becomes `completed` |
| Re-test handoff | Pair, timeframe, from, to, capital, fee and slippage equal the Re-test `evaluation`; the overlap warning and source link are visible |
| Definition and rules | The Backtest POST carries `unsavedDefinition` and `unsavedRules` from the Re-test response, with `strategyId: null` |
| No run before Run | `backtest_runs` has no row for the owner after Re-test |
| Save | Response status 201; the version matches a semver |
| Library match | The next Re-test returns `{strategyId, version}` of the saved item, not only the same label |
| Run payload | Pair, timeframe, dates, capital, fee and slippage match the source evaluation |

The access spec uses a second browser context with its own client IP. It checks the five read/action routes from the other account and with a random session ID, then the same five after setting `ended_at` 31 days back and `expires_at` 1 day back. It also asserts the session row still exists with `expires_at` in the past, so the 404s come from the read path and not from physical cleanup. The saved strategy still returns 200, the notification survives reload, and `backtest_runs` stays empty.

## Step 3: Test runs

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL container already running |
| `pnpm --filter @crypto-force/engine build` | 0 | Artifact built by the web server command |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-flow.spec.ts --workers=1` | 0 | 1 passed in 24.5 s; suite 50.2 s |
| `pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-access.spec.ts --workers=1` | 0 | 1 passed in 21.2 s; suite 48.0 s |

The first flow attempt failed at the Save wait because the test had not clicked Save to Library. The test now clicks the button before it waits for the response.

## Red evidence on a product mutant

| Spec | Mutant | Failed assertion | Reverted |
| --- | --- | --- | --- |
| `search-flow.spec.ts` | `toSearchRetestDraft` set `evaluation.capitalUsd` to 1 | `search-flow.spec.ts:62` expected `"100"`, received `"1"` for Capital (USD) | Yes; final run passed |
| `search-access.spec.ts` | `visible()` in the read repository removed the `expires_at` predicate | `search-access.spec.ts:98` expected `404`, received `200` for the expired session | Yes; final run passed |

The mutant files are `apps/web/app/utils/search-retest.ts` and `apps/api/src/repositories/search-read.repository.ts`. Both changes were reverted before the final passing runs.

## Step 4: Static checks

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/web typecheck` | 0 | No type error |
| Scoped ESLint on the new config, fixtures, specs, and `e2e/server.ts` | 0 | No diagnostic |
| Scoped Prettier write on the same files | 0 | Formatted |
| `pnpm check:docs` | 1 | Only the accepted 28 baseline problems under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. Two new ADR findings were fixed; no finding remains in the changed architecture files |
| `uv run python -I .agents/skills/asd-ste100/scripts/ste-lint.py` on the extracted headers of the fixtures, config, flow spec, and access spec | 0 | 0 violations in each file |

The STE skill contains only the English linter. The Vietnamese text was checked with `pnpm check:docs` and manual review; this repository has no Vietnamese lint script.

## Architecture reconciliation

- Artifact replay: ADR-028; `15-search.md` describes the ESM artifact, digest, ABI 1, Node major, loader and single execution path.
- Liveness and stop proof: ADR-029; `20-state-machine.md` describes `search_worker_processes`, 5-second heartbeat, 30-second dead rule, 15-second self-fence, 10-second stop wait, `thread_idle`/`thread_terminated`, and `process_dead`.
- Terminal, dispatch, cursors, cleanup and quarantine: `20-state-machine.md` and `21-database.md` link `search_finish_session`, `search_dispatch`, the dispatcher poll, the signed HKDF/HMAC cursor, the hourly cleanup, and permit quarantine.
- Queue boundary: `22-api-endpoints.md` replaces the proposed `consume` port with `SearchJobQueue` (`start`, `enqueue`, `stop`) and the Worker bootstrap's direct `boss.work` calls. It documents the separate dispatcher and evaluate handler.
- Library match version: `22-api-endpoints.md` states the value is the saved Library semver from `strategyLibraryItemSchema.shape.version`.
- Snapshot FK: `21-database.md` now states `NO ACTION`, not deferrable, instead of `RESTRICT`.
- Schema, migration and quality: `21-database.md` lists six ledger tables and seven coordination tables, names migrations `0003`–`0008`, and separates source schema/migration from a deployed database. Both `15-search.md` and the evidence index say the convergence report is failed.
- Registry scope: `20-state-machine.md`, `22-api-endpoints.md` and `23-security.md` state that the in-memory registry supports one API process only; multi-instance quota is not supported.

## What these runs do not prove

- No freshness, control convergence, recovery or throughput target: the convergence summary is `passed: false`.
- No live Binance behavior, because the specs intentionally use the local candle stub.
- No multi-instance quota behavior.
- No product change outside the task files. The only server change starts the existing Discovery Worker from the CLI entry.

## Evidence

- [Manifest](../../../../testing/evidence/discovery/phase-5-e2e/manifest.json)
- Screenshots: `search-activity-1440x900.png`, `search-activity-390x844.png`, `candidate-dialog-1440x900.png`, `candidate-dialog-390x844.png`, `backtest-handoff-1440x900.png`, `backtest-handoff-390x844.png` in the same folder.
- [Convergence summary](../../../../testing/evidence/discovery/phase-5-convergence/summary.json)

Machine: Node v22.23.5, Playwright 1.65.1, and platform win32 x64 from the test manifest. PostgreSQL runs from `docker-compose.yml` (`postgres:17-alpine`).

## Closure

Status: **Done** for the task work. Phase 5 stays **Active**. Task 39 owns the phase closure decision.
