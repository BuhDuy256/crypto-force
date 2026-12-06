# Task 42: Search Artifact Throughput Benchmark

This report records the original failed Search measurement and the verified summary-path correction.

## Current outcome

The corrected artifact passed the latency gate in [throughput-v2](../../../../../testing/evidence/discovery/artifact-throughput-v2/).
All ten profiles with at most three blocks have p95 below `1000 ms` (QA-18).
The largest p95 in that group is `659.3172999999952 ms`.
All fourteen profiles have identical metrics across twenty measured iterations, with zero evaluation failures.
All fourteen metric objects exactly match the retained v1 result objects.
The four-block profiles remain separate reports without the three-block latency threshold (QA-22).
The original failed evidence remains intact. This correction does not close the other Phase 6 gates.

The new artifact digest is `f8a696ac014feaa4b55a3b52bc8f9ba7ddf8480472b7cd587b9392cbd26f03d9`.
The artifact digest stayed unchanged through the complete run.
The CLI returned exit `0` with all four verdicts true: `passed`, `qa18UpTo3BlocksPassed`, `integrityPassed`, and `artifactUnchanged`.

## Correction and regression evidence

A Node inspector profile sampled eight evaluations of the original Random three-block weighted profile.
It recorded `2073` samples, including `499` garbage-collector samples.
The `validateCandles` call tree contained `549` samples. Composite signal calculation contained `296` samples.
The full-output path also parsed and copied every equity point after computing a summary.
Search returned only summary metrics and discarded the parsed trade and equity arrays.

The correction keeps one `computeBacktest` implementation for both entry points.
Manual Backtest still validates the complete output through `runBacktest`.
Search calls `runBacktestSummary`, which validates the summary without copying the full output arrays.
Both paths retain the same configuration, strategy, and candle validation.
Indicator, simulation, fee, slippage, drawdown, and ranking formulas did not change.
The summary helper has a production consumer in the artifact. The package index does not expose it.

The new regression baseline pins metrics from the original artifact for nineteen cases.
The cases cover six strategy kinds, both composite votes, zero trades, insufficient indicator warm-up, and bankruptcy.
Both the full Backtest path and Search must match those pinned values.
Three more cases validate non-finite prices, inconsistent OHLC values, and candle ordering.
Adding one to the artifact score made all nineteen metric cases fail.
Replacing validation error codes with `ENGINE_ERROR` made all three invalid-data cases fail.
The executor removed both mutations. All twenty-two regression cases passed after restoration.
The JSON `benchmark` field keeps the original harness identifier, `discovery-artifact-throughput-v1`.
The `artifact-throughput-v2` directory identifies this separate retained run.

| Correction command | Exit | Result |
| --- | --- | --- |
| Targeted Engine tests across six files | 0 | 55 passed, including the new regression and existing golden, property, artifact, and generator cases. |
| New regression after both mutation restorations | 0 | 22 passed. |
| `pnpm --filter @crypto-force/engine build` | 0 | Built the new pinned artifact. |
| `node apps/api/perf/discovery/artifact-benchmark.mjs --output-dir=docs/testing/evidence/discovery/artifact-throughput-v2` | 0 | 280 measured samples retained. All gates passed. |
| Exact comparison of v1 and v2 metric objects | 0 | All fourteen objects matched. |

| Profile | Blocks | v2 p50 ms | v2 p95 ms |
| --- | --- | --- | --- |
| ma_crossover | 1 | 138.9106999999999 | 327.53999999999996 |
| rsi | 1 | 105.79880000000048 | 292.65639999999985 |
| bollinger_bands | 1 | 122.70589999999902 | 214.09590000000026 |
| support_resistance | 1 | 139.84979999999996 | 226.09189999999944 |
| random_2_majority | 2 | 208.04620000000068 | 304.0154000000002 |
| random_2_weighted | 2 | 311.78190000000177 | 521.659599999999 |
| random_3_majority | 3 | 285.4047999999966 | 481.4997000000003 |
| random_3_weighted | 3 | 238.27210000000196 | 529.5285000000003 |
| domain_guided_3_majority | 3 | 220.59420000000682 | 337.0601999999999 |
| domain_guided_3_weighted | 3 | 359.36989999999787 | 659.3172999999952 |
| random_4_majority | 4 | 322.27290000001085 | 511.3436000000074 |
| random_4_weighted | 4 | 208.85779999999795 | 330.1843999999983 |
| domain_guided_4_majority | 4 | 313.75560000000405 | 620.3255000000063 |
| domain_guided_4_weighted | 4 | 275.9621000000043 | 449.3677000000025 |

## Original outcome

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
The original command returned exit `1`. The separate v2 directory preserves this failed evidence.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `node --test apps/api/perf/discovery/artifact-benchmark.test.mjs` before implementation | 1 | `ERR_MODULE_NOT_FOUND` for the missing benchmark. |
| Same test command before candidate generation | 1 | Missing `buildDiscoveryBenchmarkCandidates` export. |
| Same test command before the throughput gate | 1 | Missing `evaluateArtifactThroughputGate` export. |
| Same test command after implementation | 0 | Three cases passed. |
| `pnpm --filter @crypto-force/engine build` | 0 | Built artifact and digest metadata. |
| `pnpm --filter @crypto-force/worker build` | 0 | Built production Worker bundles. |
| `node apps/api/perf/discovery/artifact-benchmark.mjs` | 1 | Saved complete evidence. Latency gate failed. Integrity and digest validation passed. |
| Scoped ESLint for both benchmark files | 0 | No lint errors. |
| Scoped Prettier runs, including explicit JSON formatting outside ignore rules | 0 | Files match formatter output. |
| `pnpm check:docs` after the header correction | 1 | The same 28 baseline errors. No task-owned error remains. |
| English and Vietnamese STE through `uv run python -I` | 0 | No hard violation in the task report, task plan, or evidence index. |
| Scoped `git diff --check` | 0 | No task-owned whitespace error. |

## Retries and decisions

- The edit hook first found two unused imports in the initial test. Removing premature imports corrected that error.
- Initial evidence formatting differed from Prettier. Formatting preserves the recorded numbers and samples.
- The first docs run found a shortened requirement path in the test header. The complete repository path corrected that error.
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
The original artifact ran in `304.9951000000001` to `524.8761999999999 ms` during the later eight-evaluation profile.
Those fresh timings differ from the original run under the current host load.
They do not establish how much of the original failure came from host contention.
The v1-to-v2 latency difference is not an isolated speedup measurement because host load changed between runs.
