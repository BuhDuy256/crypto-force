# Phase 5 Wave 2 Design

Read this file for the decisions that two or more Wave 2 tasks (Tasks 20 to 39) use.

The [Phase 5 Execution Design](phase-5-design.md) owns the Phase 5 decisions, the module map, and the verification gate.
This file adds the Wave 2 decisions. A task file repeats each name that it uses or produces.

## Wave 1 acceptance

On 2026-12-04 the orchestrator accepted the reports of Tasks 14 to 19 as one wave.
Each report records passed scoped checks, mutation evidence, and an independent review with no open finding.
The accepted baselines are in Global Constraints of the [implementation plan](../README.md#global-constraints).
Wave 1 is closed. Phase 5 stays `Active` until Task 39 passes.

## Wave 2 task order

Each task file has a maximum of 15,000 bytes. Dispatcher and evaluate handler are separate tasks.

| Task | Artifact | Acceptance focus |
| --- | --- | --- |
| 20 | Worker ledger repository and `search_finish_session` | Ordered acceptance, budget, epoch fence, terminal discard, infrastructure count reset |
| 21 | Artifact loader and registration | Digest check before import, Node major check, older artifact load |
| 22 | Process liveness and permits | Self-fence in 15 s, exit fallback, fair permit grant, release only with proof |
| 23 | Search thread pool | Stop proof, timeout, `stopAll` |
| 24 | Worker recovery repository | Candidate retries, infrastructure recovery, lease scan |
| 25 | Session coordinator step | Input publish, replay skip, admission, acceptance, drain, deadline |
| 26 | Dispatcher and queue | Dispatch claim, claim expiry, `pg-boss` queues without retries, terminal hints |
| 27 | Evaluate handler | Permit wait, fence check, outcome mapping, permit release with proof |
| 28 | Coordinator manager and worker bootstrap | Lease scan, renewal, self-fence wiring, worker start |
| 29 | API write repository | Reserve Start, operation keys, Retry, control, Paused expiry |
| 30 | API read repository and cursor | Owner and expiry filter, Top-K, detail bundle, signed cursor |
| 31 | API service and core routes | Preflight digest, Start, Retry, control, reads, errors, limits |
| 32 | API action routes | Re-test, Save, notifications, audit, attempts, candle download |
| 33 | Search WebSocket gateway and bus | Owner check, quota, close codes, hints after commit |
| 34 | Cleanup and account deletion | Read denial at expiry, cleanup against Retry, artifact retention, permit quarantine |
| 35 | Web client and sync | Shared schemas, preflight, revision merge, MSW replacement |
| 36 | Web Re-test, Save, history, Retry, notifications | Draft handoff, Library match, unread notifications |
| 37 | Crash, race, and convergence tests | QA-23, QA-24, QA-25 measurements, ledger unchanged after terminal |
| 38 | Playwright E2E and architecture | Discovery to Re-test flow, architecture and ADR status |
| 39 | Independent phase review | Phase 5 exit gate |

## Wave 2 decisions

| Topic | Decision |
| --- | --- |
| Database access | Worker code uses `pg` with SQL text, as `apps/worker/src/repositories/worker-backtest.repository.ts` does. API repositories use the Drizzle `Database` from `apps/api/src/database/client.ts`, with `db.transaction` and `sql` templates for row locks |
| Lock order | `"user"` row `FOR KEY SHARE`, then `search_capacity`, then `search_account_schedule`, then `search_sessions` `FOR UPDATE`, then `search_snapshots`, then `search_candidates`, then `search_attempts`, then `search_permits`. A transaction skips a level that it does not use. It never locks a level before a level above it |
| Clock | SQL uses `statement_timestamp()`. TypeScript computes active time with `searchActiveMs` from `@crypto-force/engine` and the database time. Tests change time columns with SQL. Tests do not wait for real time |
| Terminal unit | One SQL function `search_finish_session(p_session_id uuid, p_status text, p_reasons jsonb, p_failure_code text) RETURNS uuid` from Task 20. The worker and the API call it while they hold the session lock. It returns the notification `event_id`. No other code writes a terminal status |
| Failure codes | Session `failure_code` values: `INPUT_LOAD_FAILED`, `ARTIFACT_UNAVAILABLE`, `REPLAY_MISMATCH`, `CANDIDATE_FAILURE_STREAK`, `INFRASTRUCTURE_RETRY_EXHAUSTED`, `PAUSED_EXPIRED` |
| Coordinator ownership | A worker scan runs each 1,000 ms. It takes the lease of each `running` or `pausing` session with `lease_until` null or in the past. The lease is 30 s. The owner renews it each 5 s. A `search.coordinate` job is only a wake hint for the scan |
| Dispatch | Only the worker sends jobs. The API writes `search_dispatch` rows and never calls `pg-boss`. The dispatcher polls each 250 ms, claims up to 50 due rows with `FOR UPDATE SKIP LOCKED`, and holds a claim for 30 s |
| Dispatch keys | `coordinate:<sessionId>:<commandRevision>`, `evaluate:<candidateId>:<attemptNo>`, `notify:<sessionId>` |
| Activity | `loading_input` from Reserve Start to input publish. `waiting_for_capacity` when a permit request waits and the session activity is null. `recovering` when recovery creates an infrastructure retry attempt. `startAttempt` sets activity to null when it is `waiting_for_capacity` or `recovering`. Each activity change adds 1 to `event_revision` |
| Failure kinds | Thread result `failure` with any code: `deterministic`. Thread exit without a result (`THREAD_CRASHED`): `transient`. Thread timeout: `timeout`. Snapshot decode error: `deterministic` with code `SNAPSHOT_INVALID`. Non-finite metrics: final failure with code `INVALID_METRICS` |
| Evaluation config | `{ pair, timeframe, capitalUsd, feePercent, slippageBps }` from `evaluation_json`, `warmupCount` from `search_snapshots.warmup_count`, `maxCandles: 500000`, `maxMissingRatio: 0.05` |
| Candidate labels | `packages/engine/src/search/candidate-labels.ts` holds `searchCandidateName` (Task 20) and `searchCandidateRules` (Task 32). Both are pure. They accept only `ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`, and `composite` |
| Artifact path | `packages/engine/package.json` exports `./search-engine-artifact.mjs` as `./dist/search-engine-artifact.mjs`. Apps resolve it with `import.meta.resolve('@crypto-force/engine/search-engine-artifact.mjs')` |
| Permit owner | `owner_account_digest` is the SHA-256 hex of the user ID |
| Permit fairness | A request waits when another account has `ready_since` in the last 5 s and an older `last_granted_at` (null is oldest, then user ID ascending). A wait sets `ready_since` of the account to the database time. A grant sets `last_granted_at` to the database time and `ready_since` to null |
| Bus | The worker publishes `changed` after each commit that adds to `event_revision`. The dispatcher publishes `terminal` for each `notify` row. The API publishes `changed` after each control commit. A failed publish does not roll back data |
| Retention | `expires_at = ended_at + 2592000000 ms` (`SEARCH_RETENTION_MS`). `paused_expires_at = paused_at + 604800000 ms` (`SEARCH_PAUSED_TTL_MS`) |
| Rate limit buckets | `search-preflight` 10/min, `search-start` 10/min (Start and Retry), `search-mutation` 60/min, `search-read` 300/min. Key prefix `api:search:<bucket>:` |
| Cursor | Task 30 decision: base64url of the JSON payload, `.`, then base64url of its HMAC-SHA256. Leaderboard keys use the position in the retained set, bound to `eventRevision` |
| Worker test database | `apps/worker/test/support/search-database.ts` (Task 20) builds `<POSTGRES_DB>_worker_search_test` from `apps/api/drizzle/*.sql` once for each test file |
| API test database | `apps/api/test/global-setup.ts` rebuilds `<POSTGRES_DB>_test`. API tests use `getTestDatabaseUrl()` from `apps/api/test/test-database.ts` |

## API decisions

| Topic | Decision |
| --- | --- |
| Mutation boundary | Invalid or missing Origin and non-JSON Content-Type return 400 INVALID_REQUEST. No separate Search code exists |
| Library version | Task 32 changes libraryMatch.version to the Library semver schema. no integer coercion |
| Registry | One API process shares one SearchConnectionRegistry for socket and download slots. Multi-instance deployment needs a shared adapter |
| Operation replay | Task 31 adds owner-scoped findOperation before fresh preflight. Reservation rechecks it under lock |
| Account deletion | Task 34 uses a BEFORE DELETE user trigger for atomic fencing and quarantine. It does not enable a new Auth endpoint |

## Terminal function

Task 20 creates `search_finish_session(p_session_id uuid, p_status text, p_reasons jsonb, p_failure_code text) RETURNS uuid` (`LANGUAGE plpgsql`) in a custom migration. Tasks 20, 24, 29, and 34 call it.

Raise an exception for a status outside `completed, stopped, failed`. Update only a session in `running, pausing, paused`. else return NULL. Set: the status. `activity`, `active_since`, `paused_at`, `paused_expires_at`, `coordinator_id`, `lease_until`, `infra_retry_at` to NULL. add the active segment to `active_ms`. `ended_at` to `statement_timestamp()`. `expires_at` to `ended_at + interval '30 days'`. `stop_reasons_json`, `failure_code`. add 1 to `command_revision`, `event_revision`, and `coordinator_epoch`. `reserved_count` to 0. Set candidates in `pending, completed` to `discarded` with `budget_reserved` false. Set attempts in `pending` to `cancelled`. Set the snapshot of the session to `failed` when it is `loading`. Set dispatch rows in `pending, claimed` to `cancelled`. Insert one notification (new `event_id`, new `event_revision`) and one dispatch `notify:<sessionId>`, each `ON CONFLICT DO NOTHING`. Return the `event_id`. Running attempts and permits do not change.

## Worker repository interface

Task 20 creates `apps/worker/src/repositories/worker-search.repository.ts` with this interface. Tasks 24 to 28 use it.

```ts
// packages/engine/src/search/candidate-labels.ts
export function searchCandidateName(definition: ExecutableStrategyDefinition): string;
// apps/worker/src/repositories/worker-search.repository.ts
export type SearchAttemptOutcomeInput =
  | { kind: 'success'; metrics: { score: number; netReturnPercent: number; maxDrawdownPercent: number; winRatePercent: number; totalTrades: number; profitFactor: number | null; sharpeRatio: number | null } }
  | { kind: 'failure'; failure: 'transient' | 'deterministic' | 'timeout' | 'permission'; code: string; message: string };
export interface SearchCoordinatorView {
  sessionId: string; userId: string; status: SearchStatus; activity: SearchActivity;
  commandRevision: bigint; eventRevision: bigint; coordinatorEpoch: bigint;
  configuration: SearchConfiguration; evaluation: SearchEvaluationContext;
  snapshotId: string; inputState: SearchInputState; buildDigest: string; nodeMajor: number;
  requiredWarmupBars: number; domainSize: bigint; emitted: number; acceptedSequence: number;
  unfinished: number; infraRetryCount: number;
}
export type SearchAdmissionResult =
  | { kind: 'admitted'; candidateId: string; attemptToken: string; dispatchId: string }
  | { kind: 'replayed' } | { kind: 'mismatch' } | { kind: 'fenced' }
  | { kind: 'rejected'; reason: 'stopped' | 'domain_exhausted' | 'budget' | 'safety_cap' | 'round_full' | 'input_not_ready' };
export interface StartedSearchAttempt {
  kind: 'started'; sessionId: string; userId: string; candidateId: string; attemptNo: number;
  coordinatorEpoch: bigint; deadlineAt: Date; definition: unknown; snapshotId: string;
  buildDigest: string; evaluation: SearchEvaluationContext; warmupCount: number; candleDigest: string;
}
export interface WorkerSearchRepository {
  acquireLease(input: { sessionId: string; coordinatorId: string }): Promise<{ kind: 'acquired'; coordinatorEpoch: bigint } | { kind: 'held' } | { kind: 'ended' }>;
  renewLease(input: { sessionId: string; coordinatorId: string; coordinatorEpoch: bigint }): Promise<'renewed' | 'lost'>;
  loadCoordinatorView(sessionId: string): Promise<SearchCoordinatorView | null>;
  publishInput(input: { sessionId: string; coordinatorEpoch: bigint; snapshot: EncodedCandleSnapshot; warmupCount: number }): Promise<'published' | 'fenced'>;
  failSession(input: { sessionId: string; coordinatorEpoch: bigint; failureCode: string }): Promise<'failed' | 'fenced'>;
  admitCandidate(input: { sessionId: string; coordinatorEpoch: bigint; candidate: { sequence: number; identity: string; definition: ExecutableStrategyDefinition } }): Promise<SearchAdmissionResult>;
  startAttempt(input: { attemptToken: string; coordinatorEpoch: bigint }): Promise<StartedSearchAttempt | { kind: 'fenced' }>;
  recordCompletion(input: { attemptToken: string; coordinatorEpoch: bigint; outcome: SearchAttemptOutcomeInput }): Promise<'recorded' | 'duplicate' | 'fenced'>;
  applyAcceptedPrefix(input: { sessionId: string; coordinatorEpoch: bigint }): Promise<{ applied: number; transition: SearchLoopTransition | { kind: 'fenced' } }>;
  settleSession(input: { sessionId: string; coordinatorEpoch: bigint; inputLoading: boolean }): Promise<'running' | 'pausing' | 'paused' | 'completed' | 'fenced'>;
}
export function createWorkerSearchRepository(pool: Pool): WorkerSearchRepository;
```

## Worker test fixtures

Task 20 creates the fixture module. Later worker tasks import it and do not change it.

```ts
export async function createSearchTestDatabase(): Promise<pg.Pool>;
export const SEARCH_TEST_ARTIFACT_DIGEST: string; // 'b'.repeat(64), bytes 'abc'
export async function insertSearchUser(pool: pg.Pool): Promise<string>;
export async function insertSearchSession(
  pool: pg.Pool,
  options?: {
    userId?: string;
    inputState?: 'loading' | 'ready';
    stopConditions?: { candidates: number | null; timeMinutes: number | null; stagnantRounds: number | null };
    domainSize?: string;
    buildDigest?: string;
  },
): Promise<{ userId: string; sessionId: string; snapshotId: string }>;
```

`insertSearchSession` inserts a `running` session. Its snapshot has `build_manifest_json = { abiVersion: 1, artifactDigest: <buildDigest>, nodeMajor: <major of process.versions.node> }`. With `inputState: 'ready'` (default), it also inserts a ready snapshot with `warmup_count = 1` and the chunks of five closed one-hour candles from `encodeCandleSnapshot`. Defaults: stop conditions `{ candidates: 100, timeMinutes: null, stagnantRounds: null }`, `domainSize: '1000'`, configuration from `createDefaultSearchConfiguration(7)` with the given stop conditions, evaluation `{ pair: 'BTCUSDT', timeframe: '1h', from: '2026-01-01', to: '2026-01-02', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5 }`.
