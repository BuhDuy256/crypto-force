# Task 3 Execution Report

Read this file for the Phase 2 decisions, verification evidence and limits.

## Scope

Phase 2 defines product requirements. It does not implement the Search engine or runtime.
The product owner delegated decisions, including new questions, on 2026-12-03.

## Sources

The author read repository sources at commit `f03ad9ea3b581c270ef86bbf3e1a669a68bdec56`.
Sources include the Project Brief, System Description, Discovery requirements, Discovery UC draft, Backtest and Strategy Engine use cases.
The author also read Quality Attributes, Open Questions, the current architecture decisions and the Task 2 independent baseline.
WCAG 2.2 is the W3C Recommendation dated 2024-12-12. The author read the primary source on 2026-12-03.

## Files Changed

- Completed `docs/UCs/discovery.md`.
- Added Discovery scenarios to `docs/UCs/quality-attributes.md`.
- Resolved Discovery questions and the Search pair handoff question in `docs/open-questions.md`.
- Moved the physical cleanup policy to `docs/architecture/21-database.md`. Updated its README driver matrix.
- Added Task 3 and this report. Updated the implementation README and report index.

## Decision Basis and Trade-offs

Random and Domain-guided are executable methods. Genetic remains an extension because the brief makes it optional.
Domain-guided combines complementary groups. It does not fall back to Random when its required groups are missing.
Custom finite grids, seeds and retained input data support experiments beyond fixed presets.

Top-K belongs to a session and uses Score. Other sort choices reorder that retained set.
This choice keeps bounded result views. It does not promise a global winner for every metric.
Session history and Library saving preserve useful results across searches.

Pause drains current evaluations. Stop and automatic limits reject results after the accepted boundary.
Logical rounds and candidate order do not depend on completion order.
Retries have limits. A new manual retry starts an independent session.

Search requires complete shared data and enough warm-up before evaluating candidates.
This requirement is stricter than manual Backtest handling of small data gaps.
It prevents comparisons across different trading periods.

Retention keeps definitions and summaries for all attempted candidates, but not their full trade lists.
The retained candle snapshot permits replay during the retention period.
Library copies survive Search expiry. Re-test discloses overlap with the search period.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm exec prettier --check` with the ten changed Markdown paths | 0 | All matched files use Prettier code style |
| `pnpm check:docs` | 1 | 28 problems in unchanged knowledge files, no problem in changed files |
| `uv run python -I` with `ste-lint.py` and the four English Markdown paths | 0 | 0 violations |
| Added Vietnamese lines from `git diff --unified=0` piped to `uv run python -I` with `ste-lint-vi.py` | 0 | 0 findings in changed text across six files |

The final verification run follows all review fixes. These results apply only to the checks and scope listed above.

## Independent Review

The separate reviewer used the diff and project conventions. It reported three medium findings.
The author replaced the ambiguous candidate-budget formula with successful results plus in-flight candidates bounded by the configured limit.
The author separated the accepted logical round size from the rejected simulation speed.
The author completed the report and task checklist before the final verification run.
The review found no additional problem in boundaries, citations, baseline coverage or test changes.
The reviewer checked the final diff again. It checked all three fixes and reported no new finding.

A later independent review found the physical cleanup deadline in the UC source column.
The author moved that policy to the Database architecture document. The UC keeps the access expiry requirement.
The Database document now owns the physical cleanup deadline. This change fixes document ownership without adding runtime code or a new lesson.
An independent reviewer checked the final diff and reported no new finding.

The author also clarified Pausing transitions, candidate identity, missing metrics and saving exact candidate parameters.
New questions OQ-113 through OQ-116 record decisions that followed from the original questions.
There are 27 resolved questions in this phase: 22 Discovery questions, one cross-feature pair question and four new questions.
All 14 existing gap rows map the 16 independent baseline scenarios to target rules.
Existing IDs remain. New IDs are DI-51 through DI-130 and QA-20 through QA-25.
A separate document audit exited 0. It checked existing IDs, 130 DI entries, 14 closed gaps, 27 resolved questions and six new quality scenarios.

## Numeric Decisions

Each value below is an agent decision under the product owner's delegation. The UC gives the reason and source for each value.

| Concern | Value | Reason and change |
| --- | --- | --- |
| Grids | 1–20 values per parameter | Custom finite experiments replace the unspecified search space |
| Weights | Positive steps of 0.1, sum 1 | Finite space includes the brief's weighted examples without zero-weight duplicates |
| Seed | Unsigned 32-bit integer | Repeated experiments use the same candidate order |
| Safety cap | 100,000 attempts per session | Bounds large spaces from the brief even when users disable the candidate stop condition |
| Logical round | At most 25 candidates | Keeps the prototype group size without its simulation timing |
| Default stops | 500 candidates, 60 minutes, 50 stagnant rounds | Uses all three budget types from the brief |
| Top-K | Default 10, range 1–100 | Keeps the brief's default example and bounds the retained view |
| Concurrency | One active session per account, two evaluations per account, eight globally | Supports parallel work with account sharing |
| Retention | 30 days after completion | Preserves experiments while bounding storage |
| Paused expiry | Seven days | Releases inactive account capacity |
| Candidate retry | Two retries, delays of 1 and 4 seconds | Handles short interruptions with a finite retry budget |
| Infrastructure retry | Three retries, delays of 5, 15 and 30 seconds | Bounds recovery after shared infrastructure faults |
| Consecutive failures | Ten candidates | Stops a broken search space before it consumes the entire budget |
| Candidate timeout | Ten minutes | Reuses the manual Backtest timeout |
| Physical expiry cleanup | See the Database document | The architecture document owns this internal policy |
| API and UI targets | Read p95 below 500 ms, control p95 below 1 second, updates p95 below 2 seconds | Preserves interactive use under Search load |
| Recovery target | 60 seconds after infrastructure recovery | Allows fault detection and bounded recovery |

The default indicator grids and their reasons are in the Discovery UC. The brief gives no complete parameter grid.
These grids are research inputs. They do not claim investment returns or measured performance.

## Retries and Limits

The first English STE check found two hard wording problems. The first Vietnamese check found five semicolon problems.
The author fixed the wording. Both checks then exited 0.
The later full Vietnamese scan also found existing problems in unchanged text in the changelog and architecture files.
The author checked the added Vietnamese lines separately. That scoped check exited 0 without suppressions.
The `correct` skill classified the review findings as local document corrections, without a proven repeated mistake class.
No enforcement code, convention or lesson changed.


The initial `python -I phase2-edit.py` command failed because `python` was absent from PATH.
The next command used `uv run python -I phase2-edit.py` and exited 0.
An exploratory search used two incorrect architecture filenames and exited 2. The author found and read the existing files.
The checks cover documents, links and requirement consistency. They do not prove runtime behavior or performance.
No application code changed. No application tests or benchmarks ran.
