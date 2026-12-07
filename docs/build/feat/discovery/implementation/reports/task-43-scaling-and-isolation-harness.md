# Task 43: Scaling and API Isolation Harness

This report records the scaling harness, its calculation tests, and its isolated smoke runs.

## Changes

- Added `apps/api/perf/discovery/scaling-metrics.mjs` with five calculation interfaces.
- Added five tests in `apps/api/perf/discovery/scaling-metrics.test.mjs`.
- Added `apps/api/perf/discovery/scaling-harness.mjs` with isolated production processes and real evaluation.
- Updated the task checklist and implementation indexes.

The harness uses a separate database with the `_perf_discovery` suffix.
It checks ports `3014` and `3114` before startup.
The local stub serves 100,000 deterministic closed candles with seed `20261206`.
Each session has four configured blocks and a 10,000-candidate stop condition.
The selected batch uses equal sequence prefixes per account. Extra evaluated candidates remain outside that batch.

A preload observes `pg-boss` handlers and production thread messages.
`AsyncLocalStorage` carries the real attempt token into each thread request.
The preload does not replace evaluation, rate limits, or permit enforcement.
The harness records PostgreSQL telemetry every 500 ms and process CPU/RSS samples approximately every second.

## Smoke results

The final command was:

```text
node apps/api/perf/discovery/scaling-harness.mjs --tiers=1,2 --candidates-per-tier=4 --dry-run
```

It returned exit `0`. Its output directory was:

```text
node_modules/.cache/discovery-scaling/882264d2-26a8-4ab9-a1c9-7794cc09d1c2/
```

| Concurrency | Accounts | Measured candidates | Wall ms | Coordination ratio | Driver peak CPU percent |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 4 | 5807 | 0.7261820180872149 | 38.37180746561886 |
| 2 | 1 | 4 | 6999 | 0.6173215202717607 | 44.29374389051809 |

CPU percentages use one logical CPU as `100%`.
The driver saturation check uses an agent-proposed `80%` threshold to detect a driver CPU bottleneck.
Both tiers had complete timing samples and 100,000 candles per observed thread request.
Both tiers had zero duplicate sequences and zero ownership violations.
The sampled observability fields passed. Artifact bytes stayed unchanged.
All started API, Worker, and monitor processes stopped. Evaluation permits drained before Worker shutdown.

These tiny smoke batches do not establish scaling performance.
The official four-tier measurement belongs to Task 44.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `node --test apps/api/perf/discovery/scaling-metrics.test.mjs` before the helper file | 1 | `ERR_MODULE_NOT_FOUND`. |
| Same command before scaling calculation | 1 | `computeScalingSummary is not a function`. |
| Same command before stage, decision, and freshness helpers | 1 | Three missing-function failures. |
| Same command after implementation | 0 | Five tests passed. |
| `pnpm db:up` | 0 | PostgreSQL was running. |
| `pnpm --filter @crypto-force/engine build` | 0 | Built the compiled Search artifact. |
| `pnpm --filter @crypto-force/api build` | 0 | Built the production API bundle. |
| `pnpm --filter @crypto-force/worker build` | 0 | Built production Worker and thread bundles. |
| Scoped ESLint | 0 | All three benchmark files passed. |
| Scoped Prettier check | 0 | All three benchmark files passed. |
| `node --check apps/api/perf/discovery/scaling-harness.mjs` | 0 | Runner syntax passed. |
| `pnpm check:docs` | 1 | Exactly 28 existing Knowledge errors. No changed file has an error. |
| English STE through `uv run python -I` | 0 | Report and plan have zero hard violations. Error strings have zero hard violations and two passive advisories. |
| `graphify update .` | 0 | Updated the code graph to 9888 nodes and 17444 edges. |
| Scoped `git diff --check` | 0 | Task-owned tracked files have no whitespace errors. |

The tests check nearest-rank boundaries, equal-batch scaling, stage denominators, queue policy branches, and field freshness.
Literal examples supply the expected results.

## Retries and decisions

- The first smoke completed tier one in `43488 ms`. Tier two failed with `INPUT_LOAD_FAILED`.
- Its retained cache is `node_modules/.cache/discovery-scaling/7dad6b03-1ac5-476e-8e41-147da41c41ad/`.
- The coordinator does not expose that underlying exception. The first failure remains unexplained.
- Benchmark-only SQL and fetch observers now retain future failures.
- A diagnostic retry passed both tiers in `5963 ms` and `7260 ms`.
- Its cache is `node_modules/.cache/discovery-scaling/d9b1de8f-bbb3-4a8e-a691-2c8436f817fd/`.
- The final smoke added permit drainage and process summaries. The earlier smoke files remain intact.
- ESLint rejected throws directly inside `finally`. A separate cleanup assertion fixed that error.
- An exploratory database command used the wrong environment path. The fixed command read only failure status.
- The user authorized local scope decisions. The executor did not request additional approval.
- The executor omitted independent review under the user's instruction.

## Timing limits

Throughput starts at first admission after candle publication. It ends at acceptance of the last selected prefix candidate.
Tier eight retains Pause/Resume intervals in its wall time. The summary records those intervals separately.
The worker interval starts before `postMessage` and ends at its matching response.
That interval includes thread startup, import, transport, and host scheduling.

The coordination ratio keeps the precommitted formula: total turnaround minus thread time, divided by total turnaround.
Turnaround starts at admission and ends at ledger acceptance.
Its remainder includes intentional backlog, artifact/snapshot loading, queue dispatch, permits, and coordinator scheduling.
The `dbCommitMs` interval also includes coordinator scheduling. It does not isolate database CPU time.
These measurements cannot establish that `pg-boss` is the bottleneck.
A migration policy trigger does not prove a Redis advantage.

The smoke wrote no official evidence directory. This smoke did not exercise tier-eight HTTP load or control latency.
No production source file changed for this task.
