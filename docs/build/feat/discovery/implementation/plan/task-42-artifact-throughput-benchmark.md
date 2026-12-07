# Task 42: Search Artifact Throughput Benchmark

Read this file to measure pure Search candidate evaluation latency through the pinned ESM artifact and thread pool (`QA-18`, `QA-22`).

**Type:** Code

**Result:** Benchmark complete. The latency gate failed (QA-18). See [report](../reports/task-42-artifact-throughput-benchmark.md).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/UCs/quality-attributes.md` (`QA-18`, `QA-22`)
- `docs/architecture/15-search.md` (`Artifact replay và phiên bản thực thi`)
- `packages/engine/src/artifact/entry.ts`
- `apps/worker/src/search/search-thread-pool.ts`, `apps/worker/src/search/search-worker-thread.ts`, `apps/worker/src/search/candle-snapshot-codec.ts`
- `apps/api/perf/strategy-backtest/candles-fixture.mjs`, `apps/api/perf/strategy-backtest/engine-benchmark.mjs`
- `docs/testing/evidence/strategy-backtest/engine-throughput-v1/summary.json`
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`

**Files:**

- Create: `apps/api/perf/discovery/artifact-benchmark.mjs`
- Create: `apps/api/perf/discovery/artifact-benchmark.test.mjs`
- Create: `docs/testing/evidence/discovery/artifact-throughput-v1/manifest.json`
- Create: `docs/testing/evidence/discovery/artifact-throughput-v1/summary.json`
- Change: `docs/testing/evidence/README.md` (link `artifact-throughput-v1/`)

**Interfaces:**

- `apps/api/perf/discovery/artifact-benchmark.mjs`:
  - Export pure helpers `percentile(values, p)`, `buildDiscoveryBenchmarkCandidates(seed)`, and `evaluateArtifactThroughputGate(results)` for unit tests.
  - Run as a CLI script via `node apps/api/perf/discovery/artifact-benchmark.mjs`.
  - Load the built Search artifact (`packages/engine/dist/search-engine-artifact.mjs`) and its SHA-256 digest metadata.
  - Reuse deterministic `100,000`-candle OHLCV generation (`seed = 20261206`, `BTCUSDT`, `1m`, closed candles encoded as `Float64Array` in `[openTime, open, high, low, close, volume]` order).
  - Evaluate deterministic candidates from `RandomGenerator` and `DomainGuidedGenerator` inside a single persistent worker thread (`search-worker-thread.ts` protocol):
    - `1`-block single candidates (`ma_crossover`, `rsi`, `bollinger_bands`, `support_resistance`)
    - `2`-block composite candidate (`majority` and `weighted`)
    - `3`-block composite candidate (`majority` and `weighted`, checked against `QA-18` `< 1,000 ms` p95)
    - `4`-block composite candidate (`majority` and `weighted`, reported separately per `QA-22` without applying the `3`-block threshold)
  - Run `5` warm-up iterations and `20` measured iterations per candidate profile (agent-proposed counts matching `engine-throughput-v1` for direct comparison).
  - Measure per-candidate wall time inside the worker thread (`p50Ms`, `p95Ms`, `maxMs`, `candlesPerSecondP95`), determinism across iterations (`100%` identical metrics), and `0` failures.
  - Write `manifest.json` and `summary.json` before asserting gates. Record OS, CPU, logical cores, RAM, Node version, pnpm version, git HEAD, dirty paths, artifact digest, seed, candle count, and iteration counts in `manifest.json`.
  - Exit `1` if any `<= 3`-block profile exceeds `1,000 ms` at p95, fails determinism, or returns an evaluation failure.

**STOP when:**

- The built Search artifact is missing or fails digest check.
- Any `<= 3`-block candidate profile exceeds `1,000 ms` at p95. Keep raw evidence, report the failure, and do not fabricate a pass.
- Any candidate returns non-deterministic metrics across repeated runs.

**Forbidden:**

- Call `packages/engine` source directly instead of the compiled Search artifact.
- Extrapolate the `3`-block `QA-18` threshold to `4`-block candidates or hide `4`-block numbers (`QA-22`).
- Estimate or round benchmark numbers.

- [x] **Step 1: Write failing unit tests for benchmark helpers**

1. Create `apps/api/perf/discovery/artifact-benchmark.test.mjs` using `node:test` and `node:assert/strict`.
2. Test nearest-rank `percentile` calculation, deterministic candidate generation covering 1, 2, 3, and 4 blocks, and `evaluateArtifactThroughputGate`:
   - Pass when all `<= 3`-block profiles have `p95Ms < 1000`, `deterministic: true`, and `failures: 0`, even if a `4`-block profile exceeds `1000 ms`.
   - Fail when any `<= 3`-block profile has `p95Ms >= 1000`, `deterministic: false`, or `failures > 0`.
3. Run `node --test apps/api/perf/discovery/artifact-benchmark.test.mjs`.
   - Expected: FAIL with exit 1 because `artifact-benchmark.mjs` does not exist yet. Record the failing output.

- [x] **Step 2: Implement `artifact-benchmark.mjs` and pass unit tests**

1. Create `apps/api/perf/discovery/artifact-benchmark.mjs`.
2. Ensure the script loads the compiled artifact through a worker thread matching `apps/worker/src/search/search-worker-thread.ts`.
3. Run `node --test apps/api/perf/discovery/artifact-benchmark.test.mjs`.
   - Expected: PASS with exit 0.

- [x] **Step 3: Build artifact and run the official throughput measurement**

1. Run `pnpm --filter @crypto-force/engine build` and `pnpm --filter @crypto-force/worker build`.
2. Run `node apps/api/perf/discovery/artifact-benchmark.mjs`.
3. Observed: exit 1. The evidence files exist. The latency gate failed. Four-block metrics have separate results.
4. Link `artifact-throughput-v1/` in `docs/testing/evidence/README.md`.

- [x] **Step 4: Run scoped checks**

1. Run `pnpm exec eslint apps/api/perf/discovery/artifact-benchmark.mjs apps/api/perf/discovery/artifact-benchmark.test.mjs`.
2. Run `pnpm exec prettier --check` on all changed files.
3. Run `pnpm check:docs` and check that only the accepted baseline appears.
4. Omit independent review under the user instruction for Tasks 41 through 45.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol in `README.md`. Record the red test output, the green test output, the exact `p50`/`p95` table for 1–4 blocks, and what the benchmark does not prove.
