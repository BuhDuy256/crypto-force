# Task 41: Generator Extensibility Proof

This report records a third generator through unchanged backtest, artifact, ledger, and ranking consumers.

## Changes

- Added `StratifiedGenerator` and its public Engine export.
- Added 13 Engine cases and two API integration fixtures.
- Added [raw evidence](../../../../../testing/evidence/discovery/extensibility-generator.json).
- Updated the task checklist, implementation index, reports index, and evidence index.

The generator divides finite ranks into strata. It visits each non-empty stratum in turn.
The seed selects the initial offset within each stratum. Each rank appears once.
The generator uses deterministic integer arithmetic without I/O or system clock reads.

The sinusoidal API fixture produces three equal scores of `98.8` with different drawdowns.
The required drawdown order gives candidate sequences `1, 3, 2`.
An alternating-price fixture produces equal score, drawdown, and return values.
The required sequence order gives candidate sequences `1, 2, 3`.
Both fixtures retain three candidates from four accepted evaluations.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/engine exec vitest run test/generator-extensibility.test.ts` before implementation | 1 | One case failed: `StratifiedGenerator is not a constructor`. |
| Same Engine command with the public export removed | 1 | All 13 cases failed. Invalid inputs produced `TypeError` instead of required `RangeError`. |
| `pnpm --filter @crypto-force/api exec vitest run test/search/generator-extensibility.test.ts` with the public export removed | 1 | Both fixtures failed at the missing constructor. |
| `pnpm --filter @crypto-force/engine build` | 0 | Built compiled Search artifact with digest `44d70a6ee64aadcc475a1f926e923d7b98bf7841cc5a3422e553d549b30442e1`. |
| `pnpm db:up` | 0 | PostgreSQL container running. |
| Engine extensibility command after restoration | 0 | 13 cases passed. |
| API extensibility command after restoration | 0 | Two fixtures passed. |
| `pnpm --filter @crypto-force/api exec vitest run test/search/search-read-repository.test.ts` | 0 | Ten existing cases passed, including return and sequence tie-breaks. |
| `pnpm --filter @crypto-force/engine typecheck` | 0 | Engine types passed. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API types passed. |
| Scoped ESLint | 0 | Four changed TypeScript files passed after fixes. |
| `pnpm check:exports` | 1 | 18 unused exports and 15 types in unchanged files. No task-owned export appears. |
| `pnpm check:docs` | 1 | The same 28 existing Knowledge errors. No changed file has an error. |
| Scoped Prettier checks | 0 | Four TypeScript files and evidence JSON passed. Repository configuration excludes Markdown. |
| English and Vietnamese STE scripts through `uv run python -I` | 0 | Task plan, indexes, report, and message strings passed with zero hard violations. |
| `graphify update .` | 0 | Updated the local code graph to 9733 nodes. |
| Scoped `git diff --check` | 0 | Task-owned tracked files have no whitespace errors. |

The exports baseline differs from the documented 16 exports and 16 types.
All reported export paths are outside task-owned changes.

The new suite contains `13 + 2 = 15` cases.
The existing ranking regression adds ten cases. The combined verification contains 25 cases.
The absent-export fault affected only the new 15 cases. The original export returned in a `finally` block.

## Scope proof

Task-owned production changes contain only:

- `packages/engine/src/search/stratified-generator.ts`
- `packages/engine/src/index.ts`

No task-owned production changes affect backtesting, combinations, evaluation, Worker execution, API ranking, or Web.
The working tree also contained concurrent changes outside this task.
The evidence JSON lists the observed concurrent paths separately.
An API ranking edit appeared during execution and disappeared before final checks. This executor did not change that file.

## Retries and decisions

No STOP event occurred. The user authorized task corrections without another approval.

- The first API fixture passed date keys into the strict artifact configuration. Explicit engine fields fixed that fixture.
- The original API timeout was five seconds. The real database flow exceeded that timeout. The test now permits 60 seconds.
- The original fixture used a candidate limit below the schema minimum of ten. The fixture now uses ten.
- A temporary assertion expected stored generator metadata to change. The existing Start repository derives that metadata from `configuration.method`.
- The proof supplies third-generator candidates to Worker repository interfaces. It does not change runtime generator selection or the UI enum.
- ESLint fixed statement spacing. The replay assertion now checks one serialized output across two executions.
- An exploratory CLI query failed because PowerShell removed quotes. A script through stdin read the fixture metrics successfully.
- The user authorized local task corrections. No scope question required another approval.
- The executor omitted independent review under the direct user instruction for Tasks 41 through 45.

## Limits

This proof establishes generator interoperability through existing consumers.
It does not add a third selectable Search method or prove runtime replay for that method.
Generated fixtures isolate drawdown and sequence tie-breaks. The existing repository regression covers the return tie-break.
No browser behavior changed. No browser test ran.
The evidence index still contains an older Phase 5 status. Task 45 owns that correction.
