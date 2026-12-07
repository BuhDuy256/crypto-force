# Task 2: Draft Discovery Use Cases

Read this file to learn the steps of Task 2, which drafts observable Discovery behavior in `docs/UCs/discovery.md` and registers it in `docs/UCs/README.md`.

**Type:** Code

**Executor:** Main model (single session).

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `../README.md`
- `.agents/skills/write-use-case/SKILL.md`
- `docs/conventions/use-cases.md`
- `docs/conventions/docs.md`
- `docs/design/prototype/docs/requirements/discovery.md`
- `docs/UCs/sources/project-brief.md`
- `docs/UCs/sources/system-description.md`
- `docs/UCs/backtest.md` (structure and rule table format)
- `docs/open-questions.md`

**Files:**

- Create: `docs/UCs/discovery.md`
- Change: `docs/UCs/README.md` (add `discovery.md` row to the index table)
- Change: `docs/open-questions.md` (register unresolved Discovery gaps without resolving product decisions)

**Interfaces:**

- Uses: Confirmed rules from `docs/design/prototype/docs/requirements/discovery.md`, `docs/UCs/sources/project-brief.md`, and `docs/UCs/sources/system-description.md`.
- Produces: Draft `docs/UCs/discovery.md` with stable UC IDs (`UC-DI-01` onward), rule IDs (`DI-01` onward), and a Gap Analysis table for Phase 2.
- Status rules: Use `Confirmed` only for approved decisions. Use `Inferred` for prototype behavior, as the UC convention requires. Keep unresolved decisions in `docs/open-questions.md` and link them from the gap table.

**STOP when:**

- A contradiction appears between `docs/design/prototype/docs/requirements/discovery.md` and `docs/UCs/backtest.md` or `docs/UCs/strategy-engine.md` that cannot be recorded as an Open item.

**Forbidden:**

- Do not mark unconfirmed prototype behaviors or demo triggers as `Confirmed`.
- Do not resolve open product decisions in Phase 1. Record them as `Open` or `Proposed` for Phase 2.
- Do not describe internal mechanisms (queues, workers, database tables, MSW) in use case flows.

## Steps

- [x] **Step 1: Draft `docs/UCs/discovery.md` in Vietnamese**

Follow `.agents/skills/write-use-case/SKILL.md` and `docs/conventions/use-cases.md`. Cover these black-box use cases:

1. Configure search method and stop conditions (including validation and lock while active).
2. Start, pause, resume, stop, and retry a search session, plus automatic stop when the session reaches any enabled stop condition.
3. Monitor search activity progress and end-of-session banners.
4. Inspect and sort Top-K Leaderboard candidates (desktop and narrow screen) and open a candidate via **Re-test** in Backtest.
5. Reference embedded Composite Builder behavior in `docs/UCs/strategy-engine.md` without duplicating its flows.

Include:

- Actor table and scope boundary (isolated from manual `Backtest` run history and per-candidate notifications).
- Main, alternative, and exception flows written as observable behavior only.
- Rules table (`DI-01` onward) with explicit status (`Confirmed`, `Inferred`, or `Proposed`) and source citations. Use `Open` in the gap table, not the rule table.
- Gap analysis table comparing Discovery requirements against an independent baseline. List all open questions for Phase 2 (search space, parameter grids, Top-K cap, concurrency limits, failure and retry semantics, and retention).

- [x] **Step 2: Register `discovery.md` in `docs/UCs/README.md`**

Add a row for `[discovery.md](discovery.md)` to the file index table in `docs/UCs/README.md`.

- [x] **Step 3: Run formatting and documentation linters**

Run from repository root:

```bash
pnpm exec -- prettier --check docs/UCs/discovery.md docs/UCs/README.md docs/open-questions.md
pnpm check:docs
```

Format changed files before this step. Expected: `prettier --check` exits with code 0. `pnpm check:docs` reports no new errors in changed files. The baseline has 28 errors in unchanged knowledge files and exits with code 1. These existing errors do not stop Task 2.

- [x] **Step 4: Run `review-change` and write the report file**

Invoke the `review-change` skill on the Task 2 diff and fix any high or medium findings. Then complete `Write the report file and stop` in the Task protocol.
