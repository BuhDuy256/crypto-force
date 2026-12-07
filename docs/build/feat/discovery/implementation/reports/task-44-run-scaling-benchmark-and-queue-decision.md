# Task 44: Scaling Benchmark and Queue Decision

This report records the measured four-tier runs, the failed QA-21 and QA-03 gates, and the deferred queue migration.

## Outcome

Task 44 executed. Phase 6 remains Active. A complete four-tier run now exists and fails QA-21 and QA-03.
The retained policy value is `queueDecision: null`.
The operational decision keeps current pg-boss pending a passing isolation run and queue attribution.
It does not claim a `keep_pg_boss` policy pass or a Redis advantage.

## Measurements

The summary separates attempts. It does not combine their performance as one run.

| Concurrency | Attempt | Candidates | Wall ms | Candidates/min | Speedup | Scaling factor | Coordination ratio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | attempt-2 | 64 | 99574 | 38.56428384919758 | 1 | 1 | 0.9420324901222669 |
| 2 | attempt-2 | 64 | 52283 | 73.44643574393206 | 1.9045196335328882 | 1.0501335690039568 | 0.8763562365316431 |
| 4 | attempt-2 | Incomplete | Incomplete | Not measured | Not measured | Not measured | Not measured |
| 8 | attempt-5, prefix complete, controls incomplete | 64 | 221622 | 17.326799685951755 | No cross-attempt comparison | No cross-attempt comparison | 0.8828657999231732 |

The final tier-eight prefix contains 64 accepted candidates, 16 per account.
A separate ledger query recovered their timestamps and matched the retained thread tokens.
The retained prefix file preserves each timing sample.
The full control sequence did not finish.

- Valid detail reads: 348 responses, p95 `249.0451999999932 ms`, zero errors.
- Invalid Leaderboard requests: 348 responses with HTTP `400`. The fixture omitted required query fields.
- Raw combined reads: 696 responses, 348 errors. These raw errors remain visible.
- Control acknowledgements: five of eight, p95 `587.7073999999993 ms`, zero acknowledgement errors.
- Pause drain timed out. The final ledger still has one `pausing` session.
- The final ledger has zero duplicate sequences and zero candidate ownership violations.
- Cross-account HTTP denial checks did not complete. The complete integrity gate remains unverified.

The raw empty-tier booleans do not establish the requested workload gates.
`requestedFourTierRunComplete` and `requestedWorkloadIntegrityVerified` are both false.
`qa21Status` is inconclusive. The complete five-field observability workload is not verified.

## Complete four-tier run (v3)

The official command ran on a clean tree at HEAD `eef8e9d` with the built engine, API, and Worker.
It wrote `scaling-and-isolation-v3` and set `complete: true` with `failure: null`.
QA-22 passes with zero duplicates and zero ownership violations. QA-08 passes on 228 samples.
QA-21 fails at tier eight. QA-03 fails above tier one.

| Concurrency | Candidates | Wall ms | Candidates/min | Speedup | Scaling factor | API read p95, ms | Control ack p95, ms | Overhead policy | Overhead attribution | Max lock waits | Max ungranted locks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 64 | 139689 | 27.48963769516569 | 1 | 1 | Not measured | Not measured | 0.9435397194547331 | 0.9425366864655569 | 1 | 0 |
| 2 | 64 | 80240 | 47.85643070787637 | 1.7408898305084746 | 1.1488377753437995 | Not measured | Not measured | 0.8939887534943339 | 0.8582419420168953 | 2 | 1 |
| 4 | 64 | 115468 | 33.255967021166036 | 1.2097637440676206 | 3.3064307139431164 | Not measured | Not measured | 0.9264524074405821 | 0.5779780366275074 | 3 | 1 |
| 8 | 64 | 167162 | 22.971728024311744 | 0.8356504468718967 | 9.573380867498514 | 1365.0529999999562 | 755.5487999999896 | 0.9297478968702165 | 0.6821563440649816 | 7 | 6 |

Tier eight served 448 reads with zero errors and eight control acknowledgements with zero errors.
The Leaderboard path caused the read failure: 224 requests reached p95 `1647.9816000000574 ms`, and 69 of them passed `500 ms`.
The detail path served 224 requests at p95 `922.2245999999577 ms`.
Control acknowledgements stayed below one second at p95, so the control path passes.

Tier eight stage breakdown gives permit wait p95 `106213 ms`, queue dispatch wait p95 `22804 ms`, worker thread p95 `10844.107699999997 ms`, and DB commit p95 `5688 ms`.
Queue attribution gives admitted backlog p95 `16066 ms`, queue delivery p95 `11207 ms`, and handler SQL p95 `12086.527400000057 ms`.
Queue delivery is in the same order as worker thread time. The run cannot assign the cost to pg-boss alone.

The driver reached `110.418683446273` percent of one core at tier four, so `driverNotSaturated` is false and tier-four throughput is host-bound.
The Worker reached `295.2525724976614` percent of one core at tier eight.
The host ran Docker, the editor, and the agent during the run. Absolute values are lower than the v2 run on the same laptop.
Another session changed News, API, Worker, Web, and shared source files between 11:14 and 11:25 local time.
The manifest recorded a clean tree at 11:03 local time.
API and Worker dist hashes stayed equal, so the run used the bundles built before it started.
Load from that session is outside the benchmark control and can raise measured latency.

Artifact digest and compiled bundle hashes stayed equal before and after the run.
Process cleanup passed for all four attempted tiers. Ports 3014 and 3114 are free.

## Attempts and corrections

1. The first four-tier attempt completed tiers one and two. Its Worker exited during tier four.
   The original driver missed that exit and waited for its candidate timeout.
   Its Worker exit code is unknown. Connection timeout logs do not establish the cause.
2. A helper now detects child exit code or signal during prefix polling. The driver records child exits.
   The second four-tier attempt stalled at accepted sequences 27 and 33.
   Its heartbeat stopped while the process remained alive and near idle.
   The operator terminated only the owned Worker. The driver wrote evidence and cleaned its processes.
3. A fresh baseline-plus-eight attempt failed during candle snapshot setup.
4. A standalone-eight attempt hit auth HTTP429 before Search started.
   Auth allows three sign-ins within its ten-second window. The fixture shared that bucket.
   A bounded retry now honors Retry-After. Its fallback uses the configured ten-second window.
5. The final standalone-eight attempt reached real evaluation and HTTP load.
   Its control sequence stopped at Pause drain. No further runtime attempt followed.

The final Leaderboard URL correction has a focused helper test.
It includes `limit` and the detail snapshot `atEventRevision`.
The official rerun used the corrected builder, so v3 stores no HTTP400 fixture request.
The stored HTTP400 responses in v1 remain invalid fixture requests.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm db:up` | 0 | PostgreSQL ready. |
| Engine, API, Worker workspace builds | 0 | Compiled production artifacts. |
| Official `--tiers=1,2,4,8 --candidates-per-tier=64` | 1 | Retained two incomplete attempts. |
| `--tiers=1,8 --candidates-per-tier=64` | 1 | Retained snapshot setup failure. |
| Initial standalone `--tiers=8 --candidates-per-tier=64` | 1 | CLI initially required a baseline. Runner now reports null comparisons without one. |
| Standalone eight before auth correction | 1 | Retained HTTP429 setup failure. |
| Standalone eight after auth correction | 1 | Prefix complete, controls incomplete. |
| Official rerun `--tiers=1,2,4,8 --candidates-per-tier=64 --output=.../scaling-and-isolation-v3` | 1 | `complete: true`; QA-21 and QA-03 fail; `queueDecision: null`. |
| Metrics tests before each new helper | 1 | Missing process, retry-delay, and URL helpers each caused a red case. |
| `node --test apps/api/perf/discovery/scaling-metrics.test.mjs` | 0 | Eight cases passed. Five original plus three new cases. |
| Scoped ESLint | 0 | Three benchmark files passed. |
| Scoped Prettier | 0 | Benchmark files and final JSON passed. Markdown uses the repository ignore rules. |
| `pnpm check:docs` | 1 | Exactly 28 existing Knowledge errors. No changed file has an error. |
| English and Vietnamese STE through `uv run python -I` | 0 | Plan, report, indexes, and new ADR text passed. |
| `graphify update .` | 0 | Updated 10171 nodes and 17727 edges. |
| `node --check` and scoped `git diff --check` | 0 | Runner syntax and tracked whitespace passed. |

The API, Worker, and artifact hashes remained unchanged across the attempts.
The final attempt process cleanup passed. Ports 3014 and 3114 are free after the run.
The isolated failed-run ledger retains five held permits. This is not a permit-drain pass.
Earlier raw `processCleanupPassed` values counted planned tiers rather than started tiers.
The runner now records attempted tiers and counts cleanup against those tiers.
All retained attempts keep their original booleans.

## Files and limits

Changed the three benchmark files, ADR index, ADR-030, plan, implementation indexes, and evidence index.
Added manifest, summary, raw samples, retained attempt directories, and ledger/prefix diagnostics.
Evidence lives in [scaling-and-isolation-v1](../../../../../testing/evidence/discovery/scaling-and-isolation-v1/) and [scaling-and-isolation-v3](../../../../../testing/evidence/discovery/scaling-and-isolation-v3/).
`cv-goal.md` keeps the v1 tier table because Task 45 owns that file.

The ratio includes admitted backlog, snapshot loading, scheduling, and ledger acceptance delay.
It cannot identify pg-boss-specific cost. No Redis run exists.
The host is one local Windows laptop with concurrent work and synthetic candles.
The QA-21 failure includes that concurrent load. Task 44b must re-measure on an idle host before sizing the read path fix.
These bounded prefixes do not prove the full 10,000-candidate requirement.
No production source changed. The user waived independent review and authorized local scope corrections.
The first documentation check found four anchors with damaged Unicode. Explicit UTF8 input fixed the new text.
The final documentation check returned to the unchanged baseline.
