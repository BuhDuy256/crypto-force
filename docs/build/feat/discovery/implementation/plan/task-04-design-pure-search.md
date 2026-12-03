# Task 4: Design Pure Search

Read this file to define the contracts and mechanisms for the pure Search core.

**Type:** Design. This task changes documents only.

**Read first:**

- Global Constraints and Task protocol in `../README.md`, plus Phase 3 Decisions in `README.md`.
- `docs/UCs/discovery.md` (Search space, default grids, and reproducibility rules).
- `docs/UCs/quality-attributes.md` (Modifiability and Discovery scenarios).
- `docs/conventions/architecture.md`, `docs/conventions/docs.md`, and `docs/conventions/mermaid.md`.
- `.agents/skills/write-architecture-doc/SKILL.md` and `.agents/skills/asd-ste100/SKILL.md`.
- `docs/architecture/15-search.md`, `docs/architecture/30-decisions.md` (existing ADR subjects), and `docs/architecture/README.md`.
- `packages/engine/src/strategies/types.ts`, `packages/engine/src/strategies/registry.ts`, and `packages/engine/src/backtesting/run-backtest.ts` (`RunBacktestInput`, `runBacktest`).
- `packages/shared/src/schemas/engine.schema.ts` (single and composite definitions).

**Files:** Change `docs/architecture/15-search.md`, `docs/architecture/30-decisions.md`, and `docs/architecture/README.md`.

**Interfaces:** Document the Phase 3 Decisions in `../README.md`. Do not implement them in this task.

**STOP when:** Task protocol only.

**Forbidden:** Change product code, UC rules, accepted ADR decision text, or later-phase designs.

- [x] **Step 1: Check the source and list drivers**

Run `graphify query "How do StrategyRegistry, runBacktest, and executableStrategyDefinitionSchema connect?"` before source exploration.
Read the returned source paths. Record source locations for current-state claims.
List drivers for finite grids, domain groups, non-repetition, exact size, shared warm-up, identity, and reproducibility.
Include generator extension and engine reuse from the Modifiability scenarios.

- [x] **Step 2: Write the component design**

Add a Drivers table and a component view to `15-search.md`.
Show Shared contracts, SearchSpace, StrategyGenerator, and existing execution/evaluation boundaries.
Add a sequence from valid configuration through indexed generation to existing backtest and evaluation.
Explain per-block variant tables, subset segments, integer weight compositions, mixed-radix lookup, and sparse sampling.
Explain invalid scalar rejection versus invalid cross-parameter tuple exclusion.
Explain canonical identity, detached outputs, versioned seeded ordering, and maximum warm-up metadata.
Describe planned components as planned. Task 8 updates current-state claims after implementation.
State the handoff to later phases: candle loading, storage, accepted-result accounting, stop enforcement, retries, and recovery.
Do not define endpoint, database, or worker lifecycle contracts.

- [x] **Step 3: Record trade-offs and update the matrix**

Append new ADRs with the next unused IDs before References.
Record an ADR for indexed finite spaces instead of full Cartesian materialization or duplicate-rejection generation.
Record an ADR for versioned pure generators and canonical identities instead of coupling generation to evaluation or I/O.
Use `Accepted (2026-12-03)` for decisions authorized by the Phase 3 plan.
Include alternatives, reasons, risks, and conditions for reconsideration.
Update the Architecture README driver matrix and its statement that `15-search.md` only contains a module scope.
Link to UC rule content instead of copying product limits into architecture prose.

- [x] **Step 4: Check and obtain an independent review**

Run `pnpm exec prettier --check docs/architecture/15-search.md docs/architecture/30-decisions.md docs/architecture/README.md`.
Expected: exit 0.
Run `pnpm check:docs`. Expected: the unchanged baseline described in Global Constraints, with no new problem.
Run Vietnamese STE lint on added Vietnamese prose with `uv run python -I C:/Users/Duy/.agents/skills/asd-ste100/scripts/ste-lint-vi.py`.
Expected: exit 0 for changed text. Preserve existing text outside the task scope.
Ask the orchestrator for the independent review required by `.agents/skills/review-change/SKILL.md`.
Resolve findings within this task's file scope.

- [x] **Step 5: Write the report file and stop**

Use `reports/task-04-design-pure-search.md` relative to the implementation folder.
Follow the Task protocol. Report driver coverage and the new ADR IDs.
