# Phase 4 Execution Design

Read this file for the Phase 4 diagnosis, decisions, execution tasks, and acceptance gate.

## Primary goal

Define a durable Search design that preserves accepted results through controls and crashes.
Give Phase 5 executors complete persistence, HTTP, WebSocket, and security contracts.

The [implementation plan](../README.md) owns global constraints.
The [Phase 3 design](README.md) owns pure generation.
This phase changes documents only.
Backend code, migrations, UI integration, and benchmarks belong to later phases.

## Phase 0: Diagnosis

**How this serves the primary goal:** Check actual contracts before assigning design tasks.

The orchestrator performed this diagnosis on 2026-12-03.
The user reported no product bug.
A runtime reproduction loop is not applicable to this design phase.
Source inspection and a documentation baseline provide the feedback loop.

| Verified source                                         | Finding                                                                                                                                 | Design consequence                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `packages/shared/src/schemas/search.schema.ts`          | SearchConfiguration requires method, seed, space, stopConditions, and topK. SearchCandidate contains sequence, identity, and definition | Reuse these contracts. Design an evaluation context beside them                |
| `packages/engine/src/search/types.ts`                   | StrategyGenerator exposes id, version, space, and next. SearchSpace exposes bigint counts and warm-up                                   | Preserve seeded replay. Serialize large domain counts as decimal strings       |
| `apps/worker/src/index.ts`                              | Backtest handler, thread pool, candle loader, progress bus, and orphan sweeper already exist                                            | Reuse boundaries without importing app internals across workspaces             |
| `apps/api/src/database/schema/` and `apps/api/drizzle/` | Auth, Strategy, and Backtest schemas exist. Three migrations exist. No Search schema exists                                             | Clearly separate existing infrastructure from planned Search tables            |
| `apps/web/app/api/discovery.ts`                         | Stub calls use session and leaderboard paths with local UI schemas                                                                      | Define canonical real contracts and a Phase 5 replacement map                  |
| `docs/architecture/20-state-machine.md`                 | Search has no detailed lifecycle. Some Backtest implementation claims are stale                                                         | Define Search lifecycle. Correct only adjacent claims checked at source        |
| `docs/architecture/21-database.md`                      | Search has a retention policy but no schema                                                                                             | Define ownership, snapshots, ledger, indexes, and cleanup                      |
| Discovery UC and open questions                         | The UC closes domain decisions                                                                                                          | Apply approved rules. Resolve technical decisions under current user authority |

Commands: `git status --short` returned no edits.
Node returned `v22.23.5`. pnpm returned `12.25.1`.
Graphify located the cited Search and Backtest boundaries.
`pnpm check:docs` exited 1 with 28 existing knowledge-document problems.
Those problems are outside this phase.
The command checks documents, not runtime behavior.

## Delegated decision authority

The user authorized the orchestrator to resolve Phase 4 questions and execute tasks without another approval gate.
Record new decisions with reasons and trade-offs.
Do not describe agent decisions as separate human approvals.
This authority replaces conflicting task STOP rules for resolvable Phase 4 scope questions.
Escalate task discrepancies to the orchestrator, who records the resolution and continues.
Do not commit or push.
Do not change global configuration or shared memory configuration.

## Design decisions

The orchestrator accepts these technical directions under the user's delegation.
Each task must refine details without changing approved Discovery behavior.

| Topic              | Direction and reason                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Source of truth    | PostgreSQL owns state, candidate ledger, clock, and accepted counters. Queue delivery and NOTIFY are recoverable hints                        |
| Lifecycle          | Persist running, pausing, paused, completed, stopped, and failed. Idle means no session. Terminal sessions never resume                       |
| Serialization      | Serialize commands, admissions, and result acceptance on the session row. Use explicit revision checks and fencing tokens                     |
| Generator recovery | Retain an emitted prefix and candidate ledger. Regenerate the stream and skip that prefix. Do not equate emitted with accepted                |
| Parallel results   | Persist completion separately from acceptance. Apply results in generation order to preserve deterministic failure streaks and stop budgets   |
| Logical rounds     | Admit only the current logical round. Close it after every member has a final result. Pause does not close a partial round                    |
| Stop boundary      | Check all conditions before admission and acceptance. Terminal transitions reject late results and invalidate outstanding work                |
| Clock              | Use database timestamps and accumulated active time. Pausing, resource wait, and recovery consume time. The paused state does not             |
| Capacity           | Use durable admission permits across worker processes. Respect global and account limits. Design crash-safe release and fair allocation       |
| Snapshots          | Keep immutable input, concrete versions, and closed candles. Never invent engine or Score versions. Retry references retained immutable input |
| Top-K              | Select eligible successful results by Score first. Apply display sorting only to that retained set. Keep all attempted definitions for audit  |
| Delivery           | Persist terminal notifications with unique session identity. Reconnect reads authoritative REST state. WS cannot serve as a durable ledger    |
| Authorization      | Scope HTTP, candidate actions, exports, and WS to the authenticated owner. Reject expired access before physical cleanup                      |
| Existing ADRs      | Append new ADRs. Preserve accepted ADR-022 and ADR-023                                                                                        |

## Phase 1: Lifecycle and recovery

**How this serves the primary goal:** Preserve progress and stop boundaries through controls and worker failure.

Execute [Task 9](task-09-design-search-lifecycle.md).
Own transitions, clock, ordered acceptance, logical rounds, retry, capacity, and recovery.
Record ADR-024 with alternatives, risks, and reconsideration conditions.

## Phase 2: Persistence and Top-K

**How this serves the primary goal:** Keep results, input snapshots, and ranking durable and owner scoped.

Execute [Task 10](task-10-design-search-persistence.md).
Own concrete tables, columns, constraints, indexes, transaction boundaries, and retention.
Record ADR-025.

## Phase 3: HTTP and WebSocket

**How this serves the primary goal:** Give clients reliable commands, snapshots, and reconnect behavior.

Execute [Task 11](task-11-design-search-contracts.md).
Own concrete requests, responses, errors, job envelopes, and event envelopes.
Record ADR-026.

## Phase 4: Security and integration review

**How this serves the primary goal:** Prevent cross-account access and remove contradictions between the design documents.

Execute [Task 12](task-12-design-search-security.md).
Own trust boundaries, resource abuse controls, expiry, deletion races, and the driver matrix.
Record ADR-027 for security boundaries. Keep operational values in the Security document.
Update domain handoff links without repeating contracts.

## Phase 5: Independent verification

**How this serves the primary goal:** Find unresolved design gaps before Phase 5 implementation starts.

Execute [Task 13](task-13-verify-search-design.md) in a fresh context.
Review all changes against conventions and approved requirements.
Return findings before any design correction.
The original task author corrections findings within its task.
The reviewer then checks corrections.

## Allowed APIs and patterns

| Source                     | Allowed reuse                                                               |
| -------------------------- | --------------------------------------------------------------------------- |
| Shared Search schema       | SearchConfiguration and SearchCandidate                                     |
| Engine Search types        | StrategyGenerator.next and SearchSpace counts                               |
| Worker bootstrap           | Existing pg-boss, candle loading, thread execution, and progress boundaries |
| API Backtest queue adapter | Small queue payloads that reference durable application records             |
| Architecture API contract  | Existing error envelope and authenticated WebSocket conventions             |
| Discovery UC               | Approved stop, retry, capacity, retention, ranking, and ownership rules     |

Names introduced for future Search ports must carry a planned label.
Do not claim a future method exists in pg-boss.
Check external API usage in installed source if a concrete library call is necessary.
Do not add runtime code during this phase.

## Verification gate

- Run Prettier on changed Markdown files.
- Run English STE lint on task files, reports, and execution design.
- Run Vietnamese STE lint on changed architecture documents.
- Compare existing STE findings with HEAD. Preserve unchanged baseline text.
- Require zero hard STE findings in added or changed text.
- Run `pnpm check:docs`. Permit only the same 28 existing knowledge-document problems.
- Review start retries, stale controls, pause drain, stop races, and duplicate results.
- Review worker loss before enqueue, during evaluation, and after commit before acknowledgement.
- Review ordered failure streaks, partial rounds, clock deadlines, and finite exhaustion.
- Review numeric sorting, stable ties, zero-trade exclusion, and retained candidate access.
- Review snapshot expiry, independent Library copies, notification deduplication, and account deletion.
- Require an independent reviewer with no unresolved high or medium finding.
- Mark only Discovery Phase 4 complete. Do not create Phase 5 execution tasks.
- Do not run application tests, typecheck, ESLint, or graph updates for document-only changes.
- Do not run `pnpm check`.

## Acceptance

Tasks 9 through 13 are complete.
Each task used a separate subagent. The orchestrator performed the initial diagnosis and assigned the tasks sequentially.
The independent reviewer found two medium issues and one low issue.
The Task 12 author corrected all three issues. The reviewer checked each correction.
No unresolved finding remains in the [independent report](../reports/task-13-verify-search-design.md).
The orchestrator accepts the Phase 4 design gate.
Phase 5 remains Pending. No Phase 5 execution task exists.
Runtime behavior, recovery latency, UI convergence, and throughput still require implementation and measurement.
