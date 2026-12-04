# Phase 5 Execution Design

Read this file for the Phase 5 diagnosis, decisions, module map, task order, and verification gate.

## Primary goal

Implement the durable Search design of Phase 4 as running code.
Replace the Discovery MSW stubs with the real API, worker loop, and WebSocket hints.
Replay a retained snapshot with the engine artifact that the session pinned at Start.
Prove the Re-test handoff with Playwright.

The [implementation plan](../README.md) owns Global Constraints and Task protocol.
The [Phase 3 design](README.md) owns pure generation.
The [Phase 4 design](phase-4-design.md) owns the accepted lifecycle, persistence, contract, and security directions.
Phase 6 owns throughput benchmarks and the `pg-boss` versus Redis evaluation.

## Phase 5 decisions

The product owner delegated technical decisions to the agent. On 2026-12-04 the product owner chose the self-fence scope, the heartbeat lease, and full artifact replay. The agent made the other decisions.

| Topic | Decision and reason |
| --- | --- |
| Waves | Wave 1 (Tasks 14 to 19) builds contracts, the artifact, tables, and pure rules. Wave 2 task files become concrete after the orchestrator accepts the Wave 1 reports. Reason: Wave 2 test code imports Wave 1 names and tables |
| Wire contracts | All Search HTTP, WebSocket, job, and bus schemas go in `packages/shared/src/schemas/search-wire.schema.ts`. Ports go in `packages/shared/src/types/search-ports.ts` |
| Engine artifact | Product owner decision: full replay. `packages/engine` builds one self-contained ESM file `search-engine-artifact.mjs`. Its SHA-256 is the `buildDigest`. `scoreVersion` and each `strategyVersions` value are `sha256:<buildDigest>`, because that code is inside the artifact. `engineVersion` and generator versions stay as labels from the artifact |
| Artifact ABI | ABI version 1 exports `SEARCH_ENGINE_ABI_VERSION`, `describeArtifact`, `openSearchStream`, and `evaluateSearchCandidate`. Each value can go through `structuredClone`. A later ABI change must keep version 1 callable, or older snapshots become `REPLAY_UNAVAILABLE` |
| Artifact build | `pnpm --filter @crypto-force/engine build` writes `packages/engine/dist/search-engine-artifact.mjs` and `.json`. The root `dev` script builds it first. After an engine edit in dev, run the build again |
| Artifact store | Table `search_engine_artifacts (digest, abi_version, engine_version, byte_size, bytes)`. API and worker register their artifact at boot with `ON CONFLICT DO NOTHING`. Snapshots reference it by FK. Cleanup deletes an artifact only when no snapshot references it |
| Single execution path | New sessions and replays both run through the artifact loader. The worker and the API never call engine source directly for Search. Reason: one path, tested on every run |
| Loader | The loader reads the bytes by digest, checks the SHA-256, writes `<os.tmpdir()>/crypto-force-search-artifacts/<digest>.mjs`, and imports it. The coordinator uses it for the generator. Each Search thread uses it for evaluation |
| Node version | The manifest records `process.versions.node` major at Reserve Start. A replay on another Node major returns `REPLAY_UNAVAILABLE`. Reason: `Math` functions can change between V8 versions. The agent chose this rule. The product owner can change it |
| Lifecycle rules | Pure stop, admission, round, retry, and clock rules go in `packages/engine/src/search/lifecycle-rules.ts`. They are product rules from the UC, so they run from current code, not from the artifact |
| Process liveness | Product owner decision: heartbeat lease. Table `search_worker_processes`. Each worker process creates `processIncarnation = randomUUID()` at boot and renews `heartbeat_at` every 5 seconds. Another process treats it as dead only when `heartbeat_at` is older than 30 seconds by database time |
| Self-fence | Product owner decision: stop Search threads first, then exit. When a process has no successful renewal for 15 seconds by its own monotonic clock, it stops the Search thread pool and waits for it. If the stop does not finish in 10 seconds, it calls `process.exit(1)`. It never renews the old incarnation again. Manual Backtest threads continue in the first case |
| Search thread pool | Search has its own pool, sized by `SEARCH_WORKER_CONCURRENCY` (default 8). Thread stop proof is one of: the pool put the thread back to idle after its result message, or `await worker.terminate()` resolved. The worker releases a permit only after one of these proofs. The other case is an owner process that is dead by the heartbeat rule |
| Queues | Two `pg-boss` queues: `search.coordinate` and `search.evaluate`, both with `retryLimit: 0` because retry state is in the database. `search.evaluate` has `expireInSeconds: 900`. The bus channel is `search_events` |
| Candle codec | `apps/worker/src/search/candle-snapshot-codec.ts` encodes `cf-search-candles-v1`. A chunk holds at most 20,000 records (960,000 bytes). The download contract states the digest input: format ID, one NUL byte, then the records |
| Migrations | Task 16 and Task 17 each generate one Drizzle migration and one custom migration. Custom SQL holds the deferred FK, the column-list `SET NULL` FK, and the capacity seed row |
| Snapshot FK | `NO ACTION`, not deferrable. It gives the same protection as `RESTRICT`. Task 34 tests cleanup against a just-committed Retry. Task 38 corrects the FK wording in `21-database.md` |
| Counter defaults | `command_revision` and `event_revision` start at `1`. Other counters and `coordinator_epoch` start at `0`. `stop_reasons_json` starts at `[]` |
| Clock source | SQL uses `statement_timestamp()`. Tests set time columns directly. They do not wait for real time |
| Infrastructure reset | Task 20 resets the consecutive infrastructure recovery count after an accepted success (DI-111) |
| Cursor signature | HMAC-SHA256 with a key from HKDF-SHA256 over `BETTER_AUTH_SECRET`, info `crypto-force/search-cursor/v1`. Encoding is base64url. A secret rotation makes old cursors return `400 INVALID_CURSOR`. The client loads the first page again |
| Out of scope | Genetic Search, Settings preferences, `AppHeader` global search, and benchmarks stay outside Phase 5 |

## Module map

| Path | One responsibility | Task |
| --- | --- | --- |
| `packages/shared/src/schemas/search-wire.schema.ts` | Strict wire schemas and page limits | 14 |
| `packages/shared/src/types/search-ports.ts` | Queue names, bus channel, queue and bus ports | 14 |
| `packages/engine/src/artifact/entry.ts`, `packages/engine/scripts/build-search-artifact.mjs` | Artifact ABI version 1 and deterministic build | 15 |
| `apps/api/src/database/schema/search.ts` | Artifact, snapshot, chunk, session, candidate, attempt tables | 16 |
| `apps/api/src/database/schema/search-coordination.ts` | Worker process, dispatch, notification, operation, capacity, schedule, permit tables | 17 |
| `packages/engine/src/search/lifecycle-rules.ts` | Pure stop, admission, round, retry, and clock rules | 18 |
| `apps/worker/src/search/candle-snapshot-codec.ts` | Encode, decode, and digest of closed candles | 19 |
| `apps/worker/src/repositories/worker-search.repository.ts` | Worker transactions under the session lock | 20 |
| `apps/worker/src/search/artifact-loader.ts`, `apps/api/src/providers/search/search-engine-artifact.ts` | Artifact registration, verified load, Node major check | 21 |
| `apps/worker/src/search/process-liveness.ts`, `apps/worker/src/repositories/worker-search-permit.repository.ts` | Heartbeat, self-fence, permits | 22 |
| `apps/worker/src/search/search-thread-pool.ts` | Thread stop proof | 23 |
| `apps/worker/src/repositories/worker-search-recovery.repository.ts` | Recovery transactions | 24 |
| `apps/worker/src/search/search-session-coordinator.ts` | One coordinator step | 25 |
| `apps/worker/src/search/search-dispatcher.ts`, `pg-boss-search-queue.ts` in the same folder | Dispatch and queue | 26 |
| `apps/worker/src/jobs/search-evaluate.handler.ts` | Evaluate outcome and release | 27 |
| `apps/worker/src/search/search-coordinator-manager.ts`, `apps/worker/src/index.ts` | Lease scan and bootstrap | 28 |
| `apps/api/src/repositories/search-write.repository.ts` | API transactions | 29 |
| `apps/api/src/repositories/search-read.repository.ts`, `apps/api/src/services/search-cursor.ts` | Reads and cursors | 30 |
| `apps/api/src/services/search.service.ts`, `apps/api/src/api/routes/search.route.ts` | Core API | 31 |
| `apps/api/src/repositories/search-action.repository.ts`, `apps/api/src/services/search-action.service.ts` | Actions and exports | 32 |
| `apps/api/src/api/ws/search.ws.ts`, `apps/api/src/providers/search/pg-notify-search-bus.ts` | WS and bus | 33 |
| `apps/worker/src/search/search-cleanup.ts`, custom SQL migration | Cleanup and account fencing | 34 |
| `apps/web/app/api/discovery.ts`, `apps/web/app/lib/search-sync.ts` | Client and revision sync | 35 |
| Discovery components and `apps/web/app/utils/search-retest.ts` | Actions and draft handoff | 36 |
| `apps/web/e2e/discovery/convergence-runner.ts` | Recovery and convergence evidence | 37 |
| `apps/web/e2e/discovery/*.spec.ts`, `docs/architecture/` | E2E and architecture | 38 |
| Phase 5 reports and gate | Independent closure review | 39 |

## Task order

| Task | Wave | Artifact | Acceptance focus |
| --- | --- | --- | --- |
| [14](task-14-search-wire-contracts.md) | 1 | Shared wire contracts and ports | Strict envelopes, decimal strings, server seed, optional error fields |
| [15](task-15-search-engine-artifact.md) | 1 | Engine artifact and ABI version 1 | Same bytes on two builds, runs without `node_modules`, same results as source |
| [16](task-16-search-ledger-tables.md) | 1 | Artifact and ledger tables | Referenced artifact kept, one active session, counter invariants, deferred accepted attempt |
| [17](task-17-search-coordination-tables.md) | 1 | Process and coordination tables | Permit bound to a process, dispatch dedup, notification uniqueness, capacity seed |
| [18](task-18-search-lifecycle-rules.md) | 1 | Pure lifecycle rules | Stop order, budget, rounds, failure streak, retry schedules |
| [19](task-19-candle-snapshot-codec.md) | 1 | Candle codec | Exact byte layout, digest, chunk checks |
| [20](task-20-worker-ledger-repository.md) | 2 | Worker ledger repository and `search_finish_session` | Ordered acceptance, budget, epoch fence, terminal discard, infrastructure count reset |
| [21](task-21-artifact-loader.md) | 2 | Artifact loader and registration | Digest check before import, Node major check, older artifact load |
| [22](task-22-liveness-and-permits.md) | 2 | Process liveness and permits | Self-fence in 15 s, exit fallback, fair permit grant, release only with proof |
| [23](task-23-search-thread-pool.md) | 2 | Search thread pool | Stop proof, timeout, `stopAll` |
| [24](task-24-worker-recovery-repository.md) | 2 | Worker recovery repository | Candidate retries, infrastructure recovery, lease scan |
| [25](task-25-session-coordinator.md) | 2 | Session coordinator step | Input publish, replay skip, admission, acceptance, drain, deadline |
| [26](task-26-dispatcher-and-queue.md) | 2 | Dispatcher and queue | Dispatch claim, claim expiry, `pg-boss` queues without retries, terminal hints |
| [27](task-27-evaluate-handler.md) | 2 | Evaluate handler | Permit wait, fence check, outcome mapping, permit release with proof |
| [28](task-28-coordinator-manager-and-bootstrap.md) | 2 | Coordinator manager and worker bootstrap | Lease scan, renewal, self-fence wiring, worker start |
| [29](task-29-api-write-repository.md) | 2 | API write repository | Reserve Start, operation keys, Retry, control, Paused expiry |
| [30](task-30-api-read-repository-and-cursor.md) | 2 | API read repository and cursor | Owner and expiry filter, Top-K, detail bundle, signed cursor |
| [31](task-31-api-service-and-core-routes.md) | 2 | API service and core routes | Preflight digest, Start, Retry, control, reads, errors, limits |
| [32](task-32-api-action-routes.md) | 2 | API action routes | Re-test, Save, notifications, audit, attempts, candle download |
| [33](task-33-search-websocket-and-bus.md) | 2 | Search WebSocket gateway and bus | Owner check, quota, close codes, hints after commit |
| [34](task-34-cleanup-and-account-deletion.md) | 2 | Cleanup and account deletion | Read denial at expiry, cleanup against Retry, artifact retention, permit quarantine |
| [35](task-35-web-client-and-sync.md) | 2 | Web client and sync | Shared schemas, preflight, revision merge, MSW replacement |
| [36](task-36-web-actions-and-history.md) | 2 | Web Re-test, Save, history, Retry, notifications | Draft handoff, Library match, unread notifications |
| [37](task-37-crash-race-and-convergence-tests.md) | 2 | Crash, race, and convergence tests | QA-23, QA-24, QA-25 measurements, ledger unchanged after terminal |
| [38](task-38-playwright-and-architecture.md) | 2 | Playwright E2E and architecture | Discovery to Re-test flow, architecture and ADR status |
| [39](task-39-independent-phase-review.md) | 2 | Independent phase review | Phase 5 exit gate |

## Verification gate

- Each Code task follows the scoped verification in Global Constraints.
- `pnpm check:exports` keeps the accepted baseline. Task 19 may add the exports of `apps/worker/src/search/candle-snapshot-codec.ts` until Task 20 imports them. Its report records each one.
- Run one Playwright spec file at a time with `--workers=1`. Do not run the full E2E suite.
- Phase 5 measures UI convergence (QA-23, QA-25) and recovery (QA-24) on the local host. Recovery includes the 30-second heartbeat proof. Throughput (QA-21, QA-22) belongs to Phase 6.
- Task 38 updates `21-database.md`, `20-state-machine.md`, and ADRs for the artifact store, heartbeat lease, and self-fence. These decisions change the Phase 4 text.
- An independent reviewer checks Phase 5 before the phase becomes `Done`.
