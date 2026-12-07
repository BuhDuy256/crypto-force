# Task 32 Report: Worker job consumer

Records the worker changes, checks, fault evidence, and review results for Task 32.

## Scope

- Added the worker repository, PostgreSQL progress bus, orphan sweeper, and job handler.
- Updated the worker bootstrap and added eight worker integration tests.
- Added `test` to the worker TypeScript project after user approval.
- Added `price_series_json` and its Drizzle migration after user approval.
- Updated the task checklist and report tables.

The worker repository accesses only the three Backtest tables.
The tests create user and Library fixtures in a separate worker-test database.
Production worker modules import no API source.

## Behavior

The handler loads the run snapshot with its owner check.
It loads historical candles and starts the engine in a worker thread.
It records monotonic progress and heartbeat updates at most once each second.
It receives cancellation through PostgreSQL events and a one-second database poll.
The completion transaction writes summary metrics, trades, equity, price candles, and assumptions.
Terminal updates keep the running-state predicate.
A late cancellation cannot change a completed run.

The sweeper runs at startup and each thirty seconds.
It checks queue activity, stale heartbeat, and maximum run duration.
A queued job without a worker heartbeat remains active while its queue job exists.
The failure update checks the heartbeat again to protect a run that refreshed during the sweep.
A new run gets a sixty-second grace period before queue reconciliation.
This prevents the sweeper from racing the API enqueue step.

The bootstrap registers the manual queue consumer with configured local concurrency.
Shutdown stops the sweeper, queue, progress bus, and database pool.
It attempts every cleanup even when one resource fails.
Logs include job correlation and the required handler timing fields.

## Failure evidence

The initial targeted test exited 1 because the handler module did not exist.
The first file-write hook rejected the test directory outside the TypeScript project.
The user approved the configuration correction.

| Product fault or test-double fault | Observed failure |
| --- | --- |
| Remove the transaction start. | The series-write failure leaves a completed row. |
| Remove `GREATEST` from progress updates. | Progress drops from sixty to twenty. |
| Change the snapshot direction flag. | The executed definition differs from the stored rules. |
| Skip stale active queue jobs. | The sweep recovers zero runs instead of two. |
| Remove fallback cancellation polling. | The polling cancellation test times out. |
| Remove the thread cancellation call. | The event cancellation test times out. |
| Change the orphan failure code. | The orphan failure assertion reports the wrong code. |
| Reject the synthetic candle source. | The completion test receives failed status. |
| Make the controlled thread return failure. | The cancellation test receives failed status. |
| Treat a queued job without heartbeat as stale. | The sweep recovers three runs instead of two. |
| Refresh heartbeat during the orphan check before the atomic guard exists. | The sweep incorrectly fails the refreshed run. |
| Publish completion before persistence. | The publication observer sees running status and no result rows. |

I restored every fault before the final checks.
The source and thread-double faults are also named in the test header.

## Verification

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/worker test` | Exit 0. Three files and twenty-five tests passed. |
| Worker `typecheck` and `build` | Exit 0. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| API `vitest run test/strategy-backtest/backtest-repository.test.ts` | Exit 0. Nine tests passed with the new migration. |
| Scoped ESLint | Exit 0. |
| Scoped Prettier | Exit 0. |
| `pnpm check:docs` | Exit 1. Only the twenty-eight pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. Some files have no supported extractor or yield no symbols. |

## Review

The independent reviewer found one assertion gap in publication order.
The completion test now reads persisted rows at the publication boundary.
The early-publication mutant failed that assertion.
The reviewer checked the fix and reported no remaining finding.

## Limits

The tests use real PostgreSQL and real worker threads for completed jobs.
Cancellation races use a controlled runner result and fake interval timers.
The tests do not run a separate queue-consumer process or check operating-system shutdown signals.
The API result reader and browser wiring belong to Task 33.
The new column defaults to an empty array for existing result rows.
Existing rows do not gain historical price candles from this migration.
