# Task 14: Composite use cases and phase exit

Read this file to execute composite use cases and phase exit for Phase 1b.

**Read first:**

- [Global Constraints](../README.md#global-constraints).
- `docs/UCs/strategy-engine.md`.
- `docs/UCs/backtest.md`.
- `docs/UCs/README.md`.
- `docs/conventions/docs.md`.
- `docs/conventions/use-cases.md`.
- `.agents/skills/write-use-case/SKILL.md`.
- `docs/design/prototype/screens/Discovery.dc.html (lines 167-235 and 250-275 and 344-365)`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.

**Files:**

- Change: `docs/UCs/strategy-engine.md` (Composite Builder flows and scope).
- Change: `docs/UCs/backtest.md` (Composite Builder handoff and phase scope).
- Change: `docs/UCs/README.md` (use case index).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-14-composite-use-cases-and-exit.md`.
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`.
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-14-composite-use-cases-and-exit.md`.

**Interfaces:**

- Keep the existing Strategy Engine and Library rule IDs.
- Add Composite Builder rules with the next unused SE numbers. Declare a new prefix only with its source group.
- Retain composite voting and normalization rules in backtest.md. Link to them instead of copying their definitions.

**STOP when:**

- A command differs from its Expected result. The document baseline exception below is an expected result.
- A source file differs from the task description.
- The task needs an unspecified decision.
- The same step fails twice.

**Forbidden:**

- Change files outside Files.
- Delete, skip, or weaken a test or check.
- Add comments, lint-disable directives, or `@ts-expect-error` to bypass checks.
- Write temporary implementations, probes, or throwaway tests to discover expected results.
- Change expected results to match implementation output.
- Implement the engine, API server, database, or Discovery Search.
- Commit or push before verification and independent review pass.

- [x] **Check observable behavior against the source matrix**

Use the Prototype coverage table in the implementation README.
Read the completed task reports before writing behavior claims.
Do not run the app or create probe code to discover requirements.
Compare each matrix row with the documented main, alternative, and exception flows.

- [x] **Update use cases in Vietnamese**

Include Builder entry, supported and unsupported blocks, Quick picks, vote controls, weights, save, edit, draft recovery, and Backtest handoff.
Keep backend, combiner computation, Discovery embedding, and stored notifications outside Phase 1b.
Document illustrative signal behavior without claiming computed results.
Cite prototype code for observed interactions. Cite the implementation decision for scope changes.
Use Inferred for prototype-derived behavior. Use Proposed for new plan decisions until the user approves them.
Do not promote proposed behavior merely because a test passes.
Keep account draft isolation and Sign out rules intact. Their full Auth integration remains Phase 5.
Do not claim Phase 1b checks Sign out cleanup.
Update the index with Composite Builder under Strategy Engine.

- [x] **Audit the phase exit**

Each prototype matrix row must link to a task report with evidence, or state the approved exclusion.
Review expected-result sources and pre-implementation test failures in reports.
Mark Phase 1b Done only after Tasks 10 to 13 pass their gates and this document review passes.
Leave Phase 2 Pending. Do not generate later phase tasks.

| Signal                                    | Action                                        |
| ----------------------------------------- | --------------------------------------------- |
| Observable rule appears in prototype code | Cite code and retain Inferred status          |
| Existing approved voting rule             | Link to backtest.md                           |
| Behavior comes only from this plan        | Keep Proposed until user approval             |
| No row matches                            | Add the item to the report. Do not change it. |

- [x] **Verification**

Run: `pnpm check:docs`.
Expected: exit 0. Separate pre-existing failures from changed-file failures.

Run: `uv run python -I .agents/skills/asd-ste100/scripts/ste-lint-vi.py docs/UCs/strategy-engine.md docs/UCs/backtest.md docs/UCs/README.md`.
Expected: exit 0 for changed text. Report pre-existing findings without weakening checks.

Run `pnpm exec prettier --ignore-path /dev/null --check` with the exact Files paths that exist after this task. Expected: exit 0.
Run `pnpm check:docs`. Expected: exit 0. Report existing unrelated failures separately. Do not suppress them.

- [x] **Review, report, commit, and stop**

1. Invoke `$review-change`. Supply scoped check results and pre-implementation failure evidence.
2. Use a new reviewer with no inherited context. Do not edit files during review.
3. Fix findings within Files. Repeat affected checks. STOP for findings outside Files.
4. Write `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-14-composite-use-cases-and-exit.md`. Start with a purpose sentence after H1.
5. Record changed files, commands, exit codes, failure evidence, review findings, and verification limits.
6. Mark this task Done in the implementation README. Link the report. Update the report index.
7. Mark this task's completed checkboxes. Check report formatting and document links.
8. Invoke `$commit-push`. Include only this task's reviewed files. Never force push or stage unrelated work.
9. Report the commit ID and push result in the response. Do not start the next task without user approval.

A failed push leaves delivery incomplete. Report the failure. Never claim remote delivery from a local commit alone.

## Document baseline exception

For `pnpm check:docs`, accept exit 0 with no findings.
Also accept exit 1 with exactly 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
This exception applies to every check:docs step in this task.
STOP for another count, another path, or any finding in changed files.
Record baseline failures as unresolved existing errors. Do not call the full document check passed.
