# Task 42: Search Artifact Throughput Benchmark

This report records compiled Search throughput and its failed latency gate on the measured host.

## Outcome

The benchmark implementation and measurement are complete. The engine latency gate failed (QA-18).
Seven of ten profiles with at most three blocks exceeded the `1000 ms` p95 limit.
The four-block profiles have separate results without that latency gate (QA-22).
All 280 measured evaluations returned identical metrics within each profile. No evaluation failed.
Phase 6 remains Active. The user authorized the remaining tasks after this measured failure.

## Changes

- Added `apps/api/perf/discovery/artifact-benchmark.mjs` and its helper tests.
- Added [manifest and raw samples](../../../../../testing/evidence/discovery/artifact-throughput-v1/).
- Updated the task checklist, implementation index, reports index, and evidence index.

The script obtains definitions from Random and Domain-guided streams in the compiled artifact.
It uses one persistent thread with the production Search request and response fields.
The benchmark adds a duration field. The timer surrounds `evaluateSearchCandidate` after artifact import.
Startup, import, and message transport are outside that timer.
An immutable copy pins artifact bytes. The original build digest stayed unchanged through the measurement.

## Measurement

The host ran Windows `10.0.26300`, Node `v22.23.5`, and pnpm `12.25.1`.
The CPU was `13th Gen Intel(R) Core(TM) i7-1355U` with 12 logical cores.
The host reported `16857645056` bytes of RAM.
The artifact digest was `fd02cbc7fba0c25495ec827fca49e89a9ef4a9fb07dc6707e133b43f1405cda6`.
Its engine version was `1.1.0` with ABI `1`.

Each profile used 100,000 deterministic closed `BTCUSDT` candles at `1m` with seed `20261206`.
Each profile ran five warm-up evaluations and twenty measured evaluations.
The summary retains every measured duration and result. Values below preserve the recorded precision.

| Profile | Blocks | p50 ms | p95 ms |
| --- | --- | --- | --- |
| ma_crossover | 1 | 667.5688000000009 | 791.0437000000002 |
| rsi | 1 | 563.9939999999988 | 718.6396999999997 |
| bollinger_bands | 1 | 804.8560999999972 | 1080.256899999993 |
| support_resistance | 1 | 799.9244000000035 | 1055.5194000000047 |
| random_2_majority | 2 | 739.0405000000028 | 918.1916000000056 |
| random_2_weighted | 2 | 1054.24010000001 | 1591.9997999999905 |
| random_3_majority | 3 | 1131.3569000000134 | 1652.416499999992 |
| random_3_weighted | 3 | 1010.7061000000103 | 1357.7900999999838 |
| domain_guided_3_majority | 3 | 996.9869999999937 | 1327.9335999999894 |
| domain_guided_3_weighted | 3 | 1099.4670000000042 | 1395.388100000011 |
| random_4_majority | 4 | 1145.8054999999877 | 1492.2168999999994 |
| random_4_weighted | 4 | 1024.4025000000256 | 1338.4939000000013 |
| domain_guided_4_majority | 4 | 1079.356700000004 | 1413.7568999999785 |
| domain_guided_4_weighted | 4 | 1676.367099999974 | 3276.203200000047 |

The gate returned `qa18UpTo3BlocksPassed: false`, `integrityPassed: true`, and `artifactUnchanged: true`.
The official command returned exit `1`. No later run replaced this evidence.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `node --test apps/api/perf/discovery/artifact-benchmark.test.mjs` before implementation | 1 | `ERR_MODULE_NOT_FOUND` for the missing benchmark. |
| Same test command before candidate generation | 1 | Missing `buildDiscoveryBenchmarkCandidates` export. |
| Same test command before the throughput gate | 1 | Missing `evaluateArtifactThroughputGate` export. |
| Same test command after implementation | 0 | Three cases passed. |
| `pnpm --filter @crypto-force/engine build` | 0 | Built artifact and digest metadata. |
| `pnpm --filter @crypto-force/worker build` | 0 | Built production Worker bundles. |
| `node apps/api/perf/discovery/artifact-benchmark.mjs` | 1 | Saved complete evidence. Latency gate failed. Integrity and digest checks passed. |
| Scoped ESLint for both benchmark files | 0 | No lint errors. |
| Scoped Prettier checks, including explicit JSON checks outside ignore rules | 0 | Files match formatter output. |
| `pnpm check:docs` after the header correction | 1 | The same 28 baseline errors. No task-owned error remains. |
| English and Vietnamese STE through `uv run python -I` | 0 | No hard violation in the task report, task plan, or evidence index. |
| Scoped `git diff --check` | 0 | No task-owned whitespace error. |

## Retries and decisions

- The edit hook first found two unused imports in the initial test. Removing premature imports fixed that error.
- Initial evidence formatting differed from Prettier. Formatting preserves the recorded numbers and samples.
- The first docs check found a shortened requirement path in the test header. The complete repository path fixed that error.
- The benchmark uses its own timed thread because the production thread does not expose engine duration.
- The task requires only benchmark files. No production source changed for this task.
- The measured failure triggered the task STOP condition. The orchestrator continued under the user's direct authorization.
- The executor omitted independent review under the user's instruction.

## Limits

This run uses synthetic candles and one local Windows laptop. It does not represent production traffic.
The host had concurrent work. One CPU snapshot showed `83%` total utilization.
A second snapshot at `2026-12-06T09:25:59.7670882Z` showed `59%` total utilization and eleven Node processes.
Those observations show host activity. They do not establish the cause of the failed latency gate.
The run has no per-profile CPU or thermal telemetry. It cannot separate engine cost from host scheduling delays.
The manifest records dirty paths and a hash of the Engine/Shared diff. The immutable artifact identifies the evaluated bytes.
This benchmark does not measure queue throughput, database commits, API isolation, or browser freshness.
Task 43 and Task 44 own the scaling and API measurements.
