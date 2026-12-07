# Task 12: News Sentiment Backtest Worker Wiring and E2E

Read this report for the worker wiring, test evidence, and verification limits of Task 12.

## Changes

- The worker loads stored sentiment only for strategies with a `news_sentiment` block.
- The query includes the longest lookback before the first loaded candle.
- The repository filters asset and publication time. It selects the latest analysis per article.
- The thread runner sends news through both individual threads and the thread pool.
- The worker entry passes the news repository into the Backtest handler.
- Integration tests cover execution, composite replay, future news, query isolation, and history selection.
- Browser tests cover the feed, drawers, source persistence, Strategy Engine handoff, and sentiment Backtest.

Changed production files: `apps/worker/src/repositories/worker-news.repository.ts`, `apps/worker/src/jobs/backtest.handler.ts`,
`apps/worker/src/services/backtest-thread-runner.ts`, `apps/worker/src/services/backtest-worker-thread.ts`, and `apps/worker/src/index.ts`.

New tests: `apps/worker/test/news-sentiment-backtest.test.ts` and `apps/web/e2e/news-strategy-backtest.spec.ts`.

Test configuration changes: `apps/web/e2e/environment.ts`, `apps/web/e2e/support.ts`, `apps/web/e2e/server.ts`, and `apps/web/playwright.config.ts`.

## Scope corrections

The user authorized scope corrections without another approval request.

- Ports `5173` and `3000` had dev servers. The tests used `NEWS_BACKTEST_E2E=true` to preserve those processes.
- This mode uses Web port `5182`, API port `3006`, and database suffix `_e2e_news_backtest`.
- The executor selected Redis database `14` to isolate News queues from dev jobs. It was empty before the run.
- The candle stub uses port `3106`. The River stub uses port `3107`.
- This mode starts only the main E2E server. The default configuration keeps its two servers.
- The sign-in helper derives its Origin header from the selected E2E environment.
- The current Strategy Engine route is `/strategy`. The stored P/L column is `net_pnl_usd`.
- Concurrent UI work changed the handoff to require an asset selection. The test selects BTC.
- The test uses `inputMode: "prompt"`, as required by the shared API contract.
- The TDD skill was absent at the task's local path. The executor read `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.

The executor preserved concurrent News UI changes and Task 13 files.

## Verification

All commands ran from the repository root.

| Command | Exit code | Evidence |
| --- | --- | --- |
| `pnpm infra:up` | 0 | PostgreSQL and Redis were running. |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-sentiment-backtest.test.ts` | 0 | 5 tests passed after restoration of all mutants. |
| `pnpm --filter @crypto-force/worker exec vitest run test/backtest-worker.test.ts` | 0 | 9 existing tests passed. |
| `pnpm --filter @crypto-force/worker exec vitest run test/macd-extensibility.test.ts` | 0 | 2 existing tests passed. |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-pipeline.test.ts` | 0 | 13 existing tests passed. |
| `NEWS_BACKTEST_E2E=true` with the Playwright command below | 0 | 3 browser tests passed. |
| `pnpm --filter @crypto-force/web typecheck` | 0 | React Router type generation and TypeScript passed. |

```powershell
$env:NEWS_BACKTEST_E2E='true'
pnpm --filter @crypto-force/web exec playwright test e2e/news-strategy-backtest.spec.ts --workers=1
Remove-Item Env:NEWS_BACKTEST_E2E
```

## Failure evidence and retries

The first integration attempts failed on fixture SQL casts and column names. Those failures did not prove product behavior.
After fixture corrections, the three sentiment execution tests failed because no trades existed before news forwarding.
The RSI test already passed before implementation.

Two initial fault-runner attempts could not decode output on Windows.
The executor repeated them with UTF-8.

Each worker mutant below exited with code `1`. The executor restored each file before the next mutant.

| Fault | Observed failure |
| --- | --- |
| Select the oldest analysis | The history test received score `0.9` instead of `0.6`. |
| Query sentiment for RSI | The query spy received one call instead of zero calls. |
| Move the inserted future article into the past | Earlier trade entries changed. |
| Return no candles | The single-strategy test received status `failed` instead of `completed`. |

The first browser run failed on outdated selectors and an invalid fixture input mode.
The corrected run passed all three tests. These corrections did not weaken assertions.

Each browser fault below exited with code `1` in one run with three failed tests.
The executor restored the spec after the run.
A later clean run found News jobs in the shared Redis queue. The worker preload blocked outbound requests.
The test failed on `unexpectedHosts`. The executor then isolated the profile in Redis database `14`.

| Fault | Observed failure |
| --- | --- |
| A database trigger discarded source updates | The switch stayed on after the off action. |
| Browser storage discarded `cf.condition` | Strategy Engine retained the original prompt without the News condition. |
| The candle HTTP stub returned `503` | Backtest failed and the Completed assertion timed out. |

The documentation check exited with code `1` and reported 28 problems in
`docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
Those files had no changes in `git status`. No diagnostic named a Task 12 document.
The executor kept those files outside this change.

## Static checks and review

- Scoped ESLint passed on the eleven changed TypeScript files, with exit code `0`.
- Prettier passed on the eleven TypeScript files, task plan, report, implementation index, and changelog, with exit code `0`.
- Worker typecheck passed with exit code `0`.
- Web typecheck passed after the Redis profile change, with exit code `0`.
- `git diff --check` and `git diff --cached --check` passed with exit code `0`.
- English STE checks passed on the report and task plan. The Vietnamese STE check passed on the changelog.
- `graphify update .` passed with exit code `0`. It used local AST extraction.
- Independent review found no high or medium issue. It found one low issue in task status metadata.
- The executor checked Steps 6 and 7 and linked the report after review.

The final isolated E2E run passed all three tests in `2.8` minutes.
It completed the Backtest and observed no unexpected outbound hosts.

## Verification limits

Task 12 does not close Task 13 or the Phase 4 gate.
No live news feed, live River AI call, full repository check, or production deployment was part of this verification.
The executor did not change engine or shared contracts.
