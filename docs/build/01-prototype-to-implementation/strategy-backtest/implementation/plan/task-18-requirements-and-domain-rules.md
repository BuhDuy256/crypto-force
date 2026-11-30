# Task 18: Requirements and domain rules

Read this file to execute Phase 2 for Strategy and Backtest requirements, quality targets, and gap analysis.

**Read first:**

- [Global Constraints](../README.md#global-constraints) in `README.md`
- `docs/UCs/strategy-engine.md`
- `docs/UCs/backtest.md`
- `docs/UCs/quality-attributes.md`
- `docs/open-questions.md`
- `docs/conventions/use-cases.md`
- `docs/conventions/docs.md`
- `.agents/skills/write-use-case/SKILL.md`

**Files:**

- Change: `docs/UCs/strategy-engine.md`
- Change: `docs/UCs/backtest.md`
- Change: `docs/UCs/quality-attributes.md`
- Change: `docs/open-questions.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-18-requirements-and-domain-rules.md`
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-18-requirements-and-domain-rules.md`

**STOP when:**

- A command output does not match `Expected`.
- A file does not match the structure in this task.
- A check reports a new error in a changed file.
- The same step fails two times.

**Forbidden:**

- Change a file outside the `Files` list.
- Delete or renumber an existing rule ID or open question ID.
- Fabricate benchmark results as measured values.

- [x] **Step 1: Run independent baseline gap analysis**

Launch an independent research subagent that does not read any repository file.
Collect observable requirements and failure cases for Composite Strategy Builder and the deterministic historical backtest engine.
Compare every baseline item against `docs/UCs/strategy-engine.md` and `docs/UCs/backtest.md`.

- [x] **Step 2: Audit delegated rules and resolve open blockers**

Audit the 2026-11-28 delegated rules in `docs/UCs/strategy-engine.md`, `docs/UCs/backtest.md`, and `docs/open-questions.md` for contradictions.
Promote the six Phase 1b `Proposed` rules (`SE-64`, `SE-65`, `SE-84`, `SE-85`, `SE-91`, `BT-104`) to `Confirmed` under product-owner delegation.
Add rules and gap rows for the new independent baseline findings (`SE-92` to `SE-98`, `BT-105` to `BT-120`).
Resolve `OQ-066`, `OQ-067`, `OQ-027`, and `OQ-028` in `docs/open-questions.md`, and add `QA-18` and `QA-19` to `docs/UCs/quality-attributes.md`.

- [x] **Step 3: Format and check changed documentation**

Run: `pnpm exec prettier --check docs/UCs/strategy-engine.md docs/UCs/backtest.md docs/UCs/quality-attributes.md docs/open-questions.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-18-requirements-and-domain-rules.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-18-requirements-and-domain-rules.md`
Expected: PASS. Exit code 0.

Run: `pnpm check:docs`
Expected: Zero errors in any changed file. Existing baseline findings outside the changed files stay unchanged.

Run: `python -I .agents/skills/asd-ste100/scripts/ste-lint.py docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-18-requirements-and-domain-rules.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-18-requirements-and-domain-rules.md`
Expected: PASS. Exit code 0.

- [x] **Step 4: Update plan tracking and write the task report**

Mark Phase 2 and Task 18 as `Done` in `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
Add Task 18 to `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-18-requirements-and-domain-rules.md`.
Update `CHANGELOG.md`, commit, and push per the user instruction.
