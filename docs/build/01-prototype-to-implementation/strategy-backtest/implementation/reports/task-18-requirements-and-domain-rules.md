# Task 18 Report: Requirements and domain rules

Read this file to see the Phase 2 rule audit, independent baseline gap analysis, resolved open questions, and verification results.

## Scope and delegation

On 2026-11-30, the product owner authorized the agent to execute Phase 2.
The authorization covers proposing and resolving open questions without approval, skipping `review-change`, and running `commit-push` on completion.
This task covers `docs/UCs/strategy-engine.md`, `docs/UCs/backtest.md`, `docs/UCs/quality-attributes.md`, `docs/open-questions.md`, and the Phase 2 tracking files.

## Audit of 2026-11-28 delegated rules

The audit checked all 2026-11-28 delegated rules in `docs/UCs/strategy-engine.md`, `docs/UCs/backtest.md`, and `docs/open-questions.md` (`OQ-001` to `OQ-099`).
No contradiction appeared across scoring (`BT-64`), composite voting (`BT-65`, `BT-66`, `BT-95`, `BT-100`), trade execution (`BT-67` to `BT-76`, `BT-93`, `BT-94`, `BT-99`), limits (`BT-77` to `BT-82`, `BT-97`), cancellation (`BT-20`, `BT-85`, `BT-86`), or Strategy Engine and Library rules (`SE-37` to `SE-56`, `SL-23` to `SL-28`).
All 2026-11-28 delegated rules remain `Confirmed`.

Under 2026-11-30 delegation, the agent promoted six Phase 1b `Proposed` rules to `Confirmed`: `SE-64`, `SE-65`, `SE-84`, `SE-85`, `SE-91`, and `BT-104`.
The agent accepted the proposed owners in the Cross-Feature Dependencies table of `README.md` under the same delegation.

## Independent baseline gap analysis

An independent research subagent wrote 20 requirements for Composite Strategy Builder and 20 domain rules for the backtest engine.
The subagent did not read any repository file.
Comparison against the existing use cases produced twelve new gaps.

| Area              | New rules added      | Gap rows added       | Disposition                                                                |
| ----------------- | -------------------- | -------------------- | -------------------------------------------------------------------------- |
| Composite Builder | `SE-92`, `SE-93`     | `SE-95` to `SE-98`   | Three gaps closed (`SE-95` to `SE-97`). One gap accepted as N/A (`SE-98`). |
| Strategy Library  | `SE-94`              | None                 | Resolves `OQ-027` (free-form tags, max 10 per item, max 24 chars per tag). |
| Backtest Engine   | `BT-105` to `BT-112` | `BT-113` to `BT-120` | All eight gaps closed (`BT-113` to `BT-120`).                              |

## Resolved open questions and quality targets

All High and Medium blockers for Phase 3 (`OQ-001` to `OQ-010`, `OQ-021` to `OQ-026`, `OQ-066`, `OQ-067`) are now resolved.
The two remaining Low questions under Strategy Library (`OQ-027`, `OQ-028`) are also resolved.

- `OQ-066` resolved via `QA-18`. A single backtest on 100,000 fixed candles targets under 1,000 ms at p95 (at least 100,000 candles per second).
- `OQ-067` resolved via `QA-19`: 8 concurrent jobs (100,000 candles each), API p95 under 500 ms, event-loop lag under 50 ms, zero errors, 15 seconds total.
- `OQ-027` resolved via `SE-94`. Tags accept free text, trim whitespace, deduplicate case-insensitively, and cap at 10 tags per item and 24 characters per tag.
- `OQ-028` resolved. Composite saves keep the auto-generated unique name (`SE-69`) and rename in Library (`SL-06`).

## Files changed

- `docs/UCs/strategy-engine.md`
- `docs/UCs/backtest.md`
- `docs/UCs/quality-attributes.md`
- `docs/open-questions.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-18-requirements-and-domain-rules.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md`
- `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-18-requirements-and-domain-rules.md`
- `CHANGELOG.md`

## Verification

| Check                                  | Result                                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `pnpm exec prettier --check <files>`   | Exit 0 on all eight changed documentation files.                                                                |
| `pnpm check:docs`                      | Zero findings in any changed file. Exit 1 from 28 pre-existing findings in `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `ste-lint.py` on Task 18 plan & report | Exit 0, zero hard violations.                                                                                   |

## What the checks do not prove

- Quality targets `QA-18` and `QA-19` remain unmeasured targets until Phase 6 runs reproducible benchmarks.
- The agent skipped `review-change` per explicit product-owner instruction.
