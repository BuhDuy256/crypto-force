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

## Diagnosis

The orchestrator read these sources on 2026-12-04. Each executor must check its own sources again before it edits code.

| Source | Finding | Consequence |
| --- | --- | --- |
| `packages/shared/src/schemas/search.schema.ts` | `SearchConfiguration` and `SearchCandidate` exist. No wire schema exists | Add wire schemas beside them. Do not change these two schemas |
| `packages/engine/src/search/` | Generators expose `id`, `version`, `space`, and `next()`. Strategy plugins have no version field | The engine artifact digest identifies all engine code |
| `packages/engine/package.json` | The package exports TypeScript source and has no build | Task 15 adds an artifact build |
| `apps/api/src/database/schema/` and `apps/api/drizzle/` | Auth, Strategy, and Backtest tables exist. Three migrations exist | Search adds new schema files and new migrations |
| `apps/worker/src/index.ts` | `pg-boss`, thread pool, candle loader, progress bus, and orphan sweeper exist | Search reuses the candle loader. Search gets its own thread pool |
| `apps/worker/src/services/backtest-thread-runner.ts` (the function `finish`) | The pool puts a finished worker back to idle without an `exit` event. Otherwise it calls `void worker.terminate()` and resolves the result first | `exit` is not a usable stop proof for a reused thread |
| `apps/web/app/api/discovery.ts` | The client calls `/api/discovery/*` with local UI schemas | Phase 5 replaces the client and its MSW handlers. No alias route |
| `scripts/check-exports.mjs` | knip reports exports with no production importer | Re-export new shared and engine symbols from the package index |
| `docker-compose.yml` | PostgreSQL 17 | `ON DELETE SET NULL (column)` is available |

An independent review of the first draft found a High issue in the advisory-lock proof. It also found Medium issues in the source-digest manifest and the thread stop proof. The decisions below replace those drafts.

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
| Snapshot FK | `NO ACTION`, not deferrable. It gives the same protection as `RESTRICT`. Task 26 tests cleanup against a just-committed Retry. Task 32 corrects the FK wording in `21-database.md` |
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
| `apps/worker/src/search/artifact-loader.ts`, `apps/api/src/providers/search/artifact-registry.ts` | Artifact registration, verified load, Node major check | 21 |
| `apps/worker/src/search/process-liveness.ts`, `apps/worker/src/search/search-thread-pool.ts` | Heartbeat, self-fence, Search pool, stop proof | 22 |
| `apps/worker/src/search/` (coordinator, dispatcher, handlers) | Lease, scan, dispatch, evaluation, retry, bootstrap | 23 |
| `apps/api/src/repositories/search.repository.ts` | API transactions and owner-scoped reads | 24 |
| `apps/api/src/services/search.service.ts`, `apps/api/src/api/routes/search.route.ts` | Preflight, Start, Retry, control, reads, actions, errors, limits | 25, 26 |
| `apps/api/src/api/ws/search.ws.ts`, `apps/api/src/providers/search/` | Search WebSocket gateway, NOTIFY bus, queue adapter | 27 |
| `apps/web/app/api/discovery.ts`, `apps/web/app/hooks/useDiscovery.ts`, Discovery page | Real client, revision merge, hints, fallback | 29, 30 |

## Task order

| Task | Wave | Artifact | Acceptance focus |
| --- | --- | --- | --- |
| [14](task-14-search-wire-contracts.md) | 1 | Shared wire contracts and ports | Strict envelopes, decimal strings, server seed, optional error fields |
| [15](task-15-search-engine-artifact.md) | 1 | Engine artifact and ABI version 1 | Same bytes on two builds, runs without `node_modules`, same results as source |
| [16](task-16-search-ledger-tables.md) | 1 | Artifact and ledger tables | Referenced artifact kept, one active session, counter invariants, deferred accepted attempt |
| [17](task-17-search-coordination-tables.md) | 1 | Process and coordination tables | Permit bound to a process, dispatch dedup, notification uniqueness, capacity seed |
| [18](task-18-search-lifecycle-rules.md) | 1 | Pure lifecycle rules | Stop order, budget, rounds, failure streak, retry schedules |
| [19](task-19-candle-snapshot-codec.md) | 1 | Candle codec | Exact byte layout, digest, chunk checks |
| 20 | 2 | Worker Search repository | Ordered acceptance, fencing, budget, terminal discard, infrastructure count reset |
| 21 | 2 | Artifact registry and loader | Digest check before import, Node major check, replay with an older artifact |
| 22 | 2 | Process liveness and Search pool | Self-fence in 15 s, exit fallback, permit release only with proof |
| 23 | 2 | Worker coordinator and handlers | Lease, scan, dispatch, retries, bootstrap |
| 24 | 2 | API Search repository | Reserve Start, operations, control, Top-K, bundle snapshot |
| 25 | 2 | API service and core routes | Preflight digest, Start, Retry, control, reads, errors, rate limits |
| 26 | 2 | API action routes and cleanup race | Re-test, Save, notifications, audit, attempts, candle download, cleanup against Retry |
| 27 | 2 | Search WebSocket and bus | Owner check, quota, close codes, hints after commit |
| 28 | 2 | Expiry cleanup and account deletion | Read denial at expiry, 24-hour cleanup, artifact retention, permit quarantine |
| 29 | 2 | Web client and controls | Shared schemas, preflight, revision merge, MSW replacement |
| 30 | 2 | Web Re-test, Save, history, Retry, notifications | Draft handoff, Library match, unread notifications |
| 31 | 2 | Crash, race, and convergence tests | QA-23, QA-24, and QA-25 measurements, ledger unchanged after terminal |
| 32 | 2 | Playwright E2E and phase review | Discovery to Re-test flow, architecture status, independent review |

## Verification gate

- Each Code task follows the scoped verification in Global Constraints.
- `pnpm check:exports` keeps the accepted baseline. Task 19 may add the exports of `apps/worker/src/search/candle-snapshot-codec.ts` until Task 20 imports them. Its report records each one.
- Run one Playwright spec file at a time with `--workers=1`. Do not run the full E2E suite.
- Phase 5 measures UI convergence (QA-23, QA-25) and recovery (QA-24) on the local host. Recovery includes the 30-second heartbeat proof. Throughput (QA-21, QA-22) belongs to Phase 6.
- Task 32 updates `21-database.md`, `20-state-machine.md`, and ADRs for the artifact store, heartbeat lease, and self-fence. These decisions change the Phase 4 text.
- An independent reviewer checks Phase 5 before the phase becomes `Done`.
