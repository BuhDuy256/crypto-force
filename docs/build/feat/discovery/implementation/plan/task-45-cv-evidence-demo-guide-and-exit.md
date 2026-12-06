# Task 45: Verified CV Evidence, Demo Guide, and Phase 6 Exit

Read this file to record verified Phase 6 metrics in `cv-goal.md`, write `demo-guide.md`, reconcile architecture docs, and record the Phase 6 exit status.

**Type:** Doc

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints)
- `docs/conventions/docs.md`
- `LESSONS.md` (`LL-007`)
- `docs/build/feat/discovery/implementation/cv-goal.md`
- `docs/build/feat/strategy-backtest/implementation/cv-goal.md` (reference layout for verified CV evidence)
- `docs/build/feat/strategy-backtest/implementation/demo-guide.md` (reference layout for demo guide)
- `docs/testing/evidence/discovery/phase-5-convergence/summary.json`
- `docs/testing/evidence/discovery/extensibility-generator.json`
- `docs/testing/evidence/discovery/artifact-throughput-v1/manifest.json` and `summary.json`
- `docs/testing/evidence/discovery/scaling-and-isolation-v1/manifest.json` and `summary.json`
- `docs/architecture/15-search.md` and `docs/architecture/30-decisions.md`

**Files:**

- Change: `docs/build/feat/discovery/implementation/cv-goal.md`
- Create: `docs/build/feat/discovery/implementation/demo-guide.md`
- Change: `docs/architecture/15-search.md` (update Phase 6 throughput and `pg-boss` vs. Redis status from future to measured with links to `ADR-030` and evidence)
- Change: `docs/build/feat/discovery/implementation/README.md` (link `demo-guide.md`, mark Task 45 documentation `Done` and keep Phase 6 `Active` while gates remain open, and update `Next revision`)

**Interfaces:**

- `docs/build/feat/discovery/implementation/cv-goal.md` (Vietnamese prose per `docs/conventions/docs.md`):
  - Replace `**Chưa đo (Planned).**` with section `## Kết quả đo kiểm chứng` backed strictly by the four retained evidence files.
  - Include the controlled-benchmark disclaimer (local Windows host, deterministic synthetic candles, local kline stub, bounded candidate batches, not production traffic).
  - Include host environment, dataset specification, generator extensibility (`QA-02`, `QA-20`), and Search artifact throughput (`QA-18`, `QA-22` 3-block vs. 4-block).
  - Include multi-account scaling and API isolation (`QA-03`, `QA-08`, `QA-21`, `QA-22`), Phase 5 convergence (`QA-23`, `QA-24`, `QA-25`), and the `pg-boss` vs. Redis decision (`ADR-030`).
  - Include fresh scoped automated test counts across `shared`, `engine`, `api`, `worker`, and `web` (including Playwright E2E) with explicit scope and exclusions per `LL-007`.
  - Add section `## Mẫu dòng trong CV` with 1–2 concise English bullets (Action → Context → End result) matching the verified evidence verbatim.
- `docs/build/feat/discovery/implementation/demo-guide.md` (Vietnamese prose with English technical terms per `docs/conventions/docs.md`):
  - Start with `# Hướng dẫn Demo Discovery, Leaderboard và Continuous Loop` and one-sentence purpose line (`Đọc file này để ...`).
  - Cover four sections:
    1. Local setup and startup (`pnpm db:up`, `pnpm db:migrate`, `pnpm --filter @crypto-force/engine build`, `pnpm dev`).
    2. Live `/discovery` UI walkthrough: Search settings (`Random`, `Domain-guided`), stop conditions, embedded Composite Builder, live progress, and Pause/Resume/Stop. Also walk through Leaderboard sorting, detail dialog, Save to Library, and Re-test handoff to `/backtest`.
    3. Generator extensibility proof walkthrough (`StratifiedGenerator` diff check and test commands).
    4. Reproducible benchmark commands (`artifact-benchmark.mjs`, `scaling-harness.mjs`, `convergence-runner.ts`) and saved evidence paths.
  - Include `## References` with paper-style citations for every cited file.
- `docs/architecture/15-search.md`:
  - Update only stale Phase 6 future-tense sentences so they reference the measured throughput evidence and `ADR-030` (`LL-007`).

**Execution correction:** The user authorized scope corrections. Record failed gates without claiming a Phase 6 pass. Correct stale Discovery test fixtures when necessary.

**STOP when:**

- Any required evidence JSON file (`phase-5-convergence/summary.json`, `extensibility-generator.json`, `artifact-throughput-v1/summary.json`, or `scaling-and-isolation-v1/summary.json`) is missing.
- Any scoped Discovery test suite fails.
- `pnpm check:docs` reports any new finding in changed files.

**Forbidden:**

- Invent, round upward, or estimate any benchmark number or test count.
- Edit any production source file under `apps/` or `packages/`.
- Leave stale future-tense Phase 6 claims in updated docs (`LL-007`).

- [x] **Step 1: Collect fresh scoped Discovery test counts and read all four evidence summaries**

1. Run `pnpm db:up`.
2. Run scoped Discovery test suites one workspace at a time:
   - `pnpm --filter @crypto-force/shared exec vitest run test/search.schema.test.ts test/search-wire.schema.test.ts`
   - `pnpm --filter @crypto-force/engine exec vitest run test/search-space.test.ts test/search-generators.test.ts test/search-integration.test.ts test/search-artifact.test.ts test/search-lifecycle-rules.test.ts test/candidate-labels.test.ts test/generator-extensibility.test.ts`
   - `pnpm --filter @crypto-force/api exec vitest run test/search/` (run one file at a time per Global Constraints)
   - `pnpm --filter @crypto-force/worker exec vitest run test/search/` (run one file at a time per Global Constraints)
   - `pnpm --filter @crypto-force/web exec vitest run test/utils/search-measurement.test.ts` and the Web Discovery component tests
   - `pnpm --filter @crypto-force/web exec playwright test --config playwright.discovery.config.ts e2e/discovery/search-flow.spec.ts --workers=1` and `e2e/discovery/search-access.spec.ts --workers=1`
   - `node --test apps/api/perf/discovery/artifact-benchmark.test.mjs apps/api/perf/discovery/scaling-metrics.test.mjs`
3. Record exact passed and skipped counts with explicit exclusions (`LL-007`).
4. Read all four evidence JSON files under `docs/testing/evidence/discovery/`.

- [x] **Step 2: Update `cv-goal.md`, `15-search.md`, `README.md`, and create `demo-guide.md`**

1. Update `docs/build/feat/discovery/implementation/cv-goal.md` with verified metrics, test counts, and CV bullets.
2. Create `docs/build/feat/discovery/implementation/demo-guide.md`.
3. Update stale Phase 6 sentences in `docs/architecture/15-search.md`.
4. Update `docs/build/feat/discovery/implementation/README.md` to link `demo-guide.md` and mark Task 45 documentation `Done` and keep Phase 6 `Active` while gates remain open.

- [x] **Step 3: Check formatting, documentation rules, and independent review**

1. Run `pnpm exec prettier --check docs/build/feat/discovery/implementation/cv-goal.md docs/build/feat/discovery/implementation/demo-guide.md docs/build/feat/discovery/implementation/README.md docs/architecture/15-search.md`.
2. Run `pnpm check:docs` and check that only the accepted 28 baseline problems appear.
3. Omit independent review under the user instruction. Check each claim against retained evidence.

- [x] **Step 4: Write the report file and stop**

Follow the Task protocol in `README.md`. Record exact test counts, evidence paths verified, review outcome, and Phase 6 exit status.
