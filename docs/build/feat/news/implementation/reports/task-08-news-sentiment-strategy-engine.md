# Task 8: NewsSentimentStrategy Engine and Shared Schema

Read this file to check the changes and verification evidence for Task 8.

## Changes

- Added strict news-item and strategy schemas in `packages/shared/src/schemas/engine.schema.ts` and exports in `packages/shared/src/index.ts`.
- Added `packages/engine/src/strategies/news-sentiment.strategy.ts` and registered the plugin in `packages/engine/src/strategies/registry.ts`.
- Added optional news context in `packages/engine/src/strategies/types.ts`, `packages/engine/src/combinations/combine-signals.ts`, and `packages/engine/src/backtesting/run-backtest.ts`.
- Added exports in `packages/engine/src/index.ts` and ten tests in `packages/engine/test/news-sentiment.strategy.test.ts`.
- Added the new kind to the label map in `apps/api/src/services/search-action.service.ts` and the description switch in `apps/web/app/pages/Discovery/components/SearchCandidateDialog.tsx`.
- Updated the Task 8 checklist, implementation index, and changelog. Kept concurrent Task 9 edits outside this change set.

The plugin filters confidence, sorts a copy by timestamp, score, and confidence, and advances an inclusive time window. It sums each eligible window in that fixed order. This avoids residual sums after expiry and input-order drift for equal timestamps. Empty news returns HOLD. Zero total confidence uses the simple mean. News does not change MA output.

## Verification

Commands ran from the repository root. Scoped ESLint and Prettier commands used the eleven code files listed above.

| Command or check | Exit | Result |
| --- | --- | --- |
| `graphify affected "singleStrategyDefinitionSchema"` and `graphify affected "executableStrategyDefinitionSchema"` | 0 | Located Engine, Shared, Web, API, and Worker consumers. |
| `pnpm --filter @crypto-force/engine exec vitest run test/news-sentiment.strategy.test.ts` before implementation | 1 | Nine tests failed on missing behavior. The invalid-strategy test passed because the kind was absent. |
| `pnpm --filter @crypto-force/engine test` after implementation and mutant restoration | 0 | 126 tests passed across 16 files, including the ten new tests and existing strategy/composite tests. |
| `pnpm --filter @crypto-force/shared test` | 0 | 273 tests passed across 15 files. |
| `pnpm --filter @crypto-force/web exec vitest run test/pages/Discovery/DiscoveryPage.test.tsx` | 0 | 14 tests passed. The suite printed its simulated network error. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | Shared types passed. |
| `pnpm --filter @crypto-force/engine typecheck` | 0 | Engine types passed. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Worker types passed. |
| `pnpm --filter @crypto-force/api typecheck` | 0 | API types passed after adding the label-map entry. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | Web types passed after adding the description branch. |
| Scoped ESLint with `--fix`, then scoped Prettier with `--write` | 0 | Applied static fixes and formatting. |
| `pnpm check:exports` | 1 | 36 existing findings. The check reported no new Task 8 export. The existing `runBacktestSummary` export remains reported. |
| `pnpm check:docs` after the report | 1 | 28 existing findings in `docs/knowledge/261125-market-data-deep-dive/`. Fixed one new test-comment path finding. |

### Failure-first evidence

Each new test failed on absent behavior or a product mutant. Tests use no external service or test double.

| Product mutant | Exit | Observed failure |
| --- | --- | --- |
| Admit news up to one hour after the candle | 1 | Six tests failed, including the check of every candle prefix. |
| Accept `buyThreshold: 0` in the shared schema | 1 | The invalid-strategy test failed. |
| Drop news context in `runBacktest` | 1 | Replay and composite tests failed. |
| Sort only by timestamp and omit score/confidence tie breaks | 1 | Replay failed on equal-timestamp items near the BUY threshold. |

Restored all mutants. Replay tests compare actual results against literal signals and require one distinct serialized output across input permutations.

### Browser check

`playwright-cli -s=news-task8 run-code --filename=C:/Users/Duy/AppData/Local/Temp/news-task8-browser.js` exited 0. A browser harness rendered the real `SearchCandidateDialog` with a sentiment definition through Vite at port 5188. It checked the title and all five sentiment parameters. At 390 by 844, the dialog bounds were x=16 and width=358. This was a component browser check, not an authenticated Search workflow or a News-page parity check.

## Retries and scope decisions

- The local TDD and codebase-design skill paths in the plan were absent. Read the installed skills under `C:/Users/Duy/.agents/skills/` instead.
- The first helper command used unavailable `python`. Retried with `uv run python -I`.
- The initial composite fixture expected MA crossover warm-up after one bar. Fixed the fixture to the existing two-bar warm-up contract.
- ESLint rejected product output in expected arguments. Kept literal signal expectations and expressed replay as equality across actual outputs.
- Typecheck found two consumers outside the task file list. Added the API label and Web description under the user's authority to expand scope.
- The first mutant reporter failed to print Unicode. It restored the product file. Retried with UTF-8 output.
- Browser setup first failed on Windows argument quoting, then on the Vite CommonJS default export. Used a temporary script and the default export. The browser setup needed no product change.

## Limits

Live news loading, Worker snapshots, authenticated News-to-Backtest E2E, and News visual parity remain later task scope. Search generators still use their existing supported kinds. This task does not add sentiment to the Search parameter space.

Final scoped ESLint, Prettier, and diff whitespace checks passed. English STE lint passed for the task plan, implementation index, and report.

Independent review found no engine, schema, test, or context defect. The reviewer found two documentation issues: missing index status and report link, and changelog changes without the new capability. Fixed both issues. Restored the earlier changelog bullets and split their semicolon sentences.
