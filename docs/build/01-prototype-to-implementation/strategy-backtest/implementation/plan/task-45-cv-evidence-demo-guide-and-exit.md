# Task 45: Verified CV evidence, demo guide, and Phase 6 exit

Read this file to record measured Phase 6 evidence in `cv-goal.md`, write `demo-guide.md`, update stale docs, and close Phase 6.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 6 Decisions and Execution](../README.md#phase-6-decisions-and-execution) in `README.md`.
- `docs/conventions/docs.md`.
- `LESSONS.md` (rule `LL-007`).
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/cv-goal.md`.
- `docs/testing/evidence/strategy-backtest/extensibility-macd.json`.
- `docs/testing/evidence/strategy-backtest/engine-throughput-v1/manifest.json` and `summary.json`.
- `docs/testing/evidence/strategy-backtest/api-isolation-v1/summary.json`.
- `docs/architecture/11-strategy.md` and `docs/architecture/13-backtesting.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/cv-goal.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/demo-guide.md`.
- Change: `docs/architecture/11-strategy.md` (update Phase 6 MACD note from future to implemented).
- Change: `docs/architecture/13-backtesting.md` (update Phase 6 benchmark note from future to measured with link to evidence).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md` (link `demo-guide.md` and mark Phase 6 and Task 45 `Done`).

**Interfaces:**

- `cv-goal.md` (Vietnamese prose per `docs/conventions/docs.md`):
  - Replace planned placeholders (`{N}`, `{T}`, `{L}`, `{K}`, `chưa phải kết quả đã đạt`) with exact numbers read from the three evidence JSON files and fresh scoped Vitest runs.
  - Add section `## Kết quả đo kiểm chứng` with host environment, dataset spec, extensibility diff table (`QA-01`), engine CPU throughput table (`QA-18`), Baseline vs Under Load API isolation table (`QA-19`, `QA-04`, `QA-07`), and WebSocket progress latency.
  - State explicit test counts with scope and exclusions per `LL-007`.
  - Keep the controlled-benchmark disclaimer (local machine with deterministic kline stub, not production traffic).
- `demo-guide.md` (Vietnamese prose with English technical terms per `docs/conventions/docs.md`):
  - Start with `# Hướng dẫn Demo Strategy và Backtest` and one-sentence purpose line (`Đọc file này để ...`).
  - Cover four sections:
    1. Local setup and startup (`pnpm db:up`, `pnpm db:migrate`, `.env`, `pnpm dev`).
    2. Live UI walkthrough covering Strategy Engine, Strategy Library, Composite Builder, and Backtest. Show River AI extraction, `Not converted`, validation, library versioning, snapshot isolation, and voting modes. Show the WebSocket progress chip, active-run conflict dialog, cancel flow, Lightweight Charts equity, drawdown, trades, and cost breakdown.
    3. Extensibility proof walkthrough (`macdStrategy` diff check and test commands).
    4. Reproducible benchmark commands (`engine-benchmark.mjs`, `isolation-run.mjs`) and saved evidence paths.
  - Include `## References` with paper-style citations when the guide cites another file.
- `docs/architecture/11-strategy.md` and `docs/architecture/13-backtesting.md`:
  - Update only stale Phase 6 future-tense sentences so they match the implemented `macdStrategy` and measured benchmarks (`LL-007`). Keep all existing citations valid for `pnpm check:docs`.

**STOP when:**

- Any required evidence file (`extensibility-macd.json`, `engine-throughput-v1/summary.json`, or `api-isolation-v1/summary.json`) is missing.
- `pnpm check:docs` reports any new finding in changed files.
- The same step fails two times.

**Forbidden:**

- Invent, round upward, or estimate any benchmark number or test count.
- Edit any production source file under `apps/` or `packages/`.
- Leave stale future-tense Phase 6 claims in updated docs (`LL-007`).

- [ ] **Step 1: Collect exact current test counts and read all three evidence JSON files**

Run: `pnpm --filter @crypto-force/engine test`, `pnpm --filter @crypto-force/worker test`, and `pnpm --filter @crypto-force/api test -- test/strategy-backtest/`.
Expected: PASS with exit 0. Record exact passed and skipped counts with scope exclusions (`LL-007`).

Read `extensibility-macd.json`, `engine-throughput-v1/manifest.json`, `engine-throughput-v1/summary.json`, and `api-isolation-v1/summary.json`.

- [ ] **Step 2: Update `cv-goal.md`, `11-strategy.md`, `13-backtesting.md`, and create `demo-guide.md`**

Update `cv-goal.md` with exact measured metrics, verified CV bullets, and evidence links.
Create `demo-guide.md`.
Update stale Phase 6 sentences in `docs/architecture/11-strategy.md` and `docs/architecture/13-backtesting.md`.
Link `demo-guide.md` in `README.md`.

- [ ] **Step 3: Check formatting and documentation rules**

Run: `pnpm exec prettier --check docs/build/01-prototype-to-implementation/strategy-backtest/implementation/cv-goal.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/demo-guide.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md docs/architecture/11-strategy.md docs/architecture/13-backtesting.md`.
Expected: PASS with exit 0.

Run: `pnpm check:docs`.
Expected: exit 0, or exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. Zero findings in changed files.

- [ ] **Step 4: Review, report, mark Phase 6 Done, commit, and stop**

Mark Phase 6 and Task 45 as `Done` in `README.md`, then do the Phase 6 completion step in `README.md`.
