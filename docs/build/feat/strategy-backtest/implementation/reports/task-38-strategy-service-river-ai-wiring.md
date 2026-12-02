# Task 38 Report: Strategy service River AI wiring and HTTP contract tests

Read this report for the check results, pre-implementation failures, mutant evidence, and review outcome of Task 38.

## Scope

This change updates only the four files listed in Task 38 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `apps/api/src/services/strategy.service.ts`
- `apps/api/src/index.ts`
- `apps/api/test/strategy-backtest/strategy-service.test.ts`
- `apps/api/test/strategy-backtest/http-contracts.test.ts`

## Changes

- `strategy.service.ts`: exports the `StrategyAiExtractor` port, adds `strategyAiExtractor`, optional `previewTimeoutMs` (`60_000`), and optional `now` (`Date.now`) to `createStrategyService`, and deletes the Phase 5 regex preview helpers (`extractRisk`, `extractBlocks`, `buildDefinition`, `buildPreview`).
- Shared deadline and error mapping: `preview` enforces the `preview` rate limit, fetches and strips HTML for `inputMode: 'url'`, computes `remainingMs = previewTimeoutMs - (now() - startedAtMs)`, throws `504 PREVIEW_TIMEOUT` when `remainingMs <= 0`, and forwards `remainingMs` to `strategyAiExtractor.extract`. Maps `PREVIEW_NO_STRATEGY` to `422`, `PREVIEW_INVALID_RESPONSE` to `502`, `PREVIEW_PROVIDER_UNAVAILABLE` to `503`, and `PREVIEW_TIMEOUT` to `504`.
- Response assembly and logging: parses `StrategyPreviewResponse` with `strategyPreviewResponseSchema.parse`, sets `hasShortExample`, `shortRuleText`, `exitSummary`, `rules`, `longRules`, `notConverted`, `timeframeAssumed`, `pairsAssumed`, `checks` (`SE-41`, `SE-42`, `SE-37`), `canSave`, `definitionJson` (`'{}'` when blocked), and deduplicated `suggestedTags` (case-insensitive, max 5, max 24 chars). Emits `strategy.preview_ai` via `logger.info` with `userId`, `inputMode`, `model`, `promptVersion`, `durationMs`, `tokenUsage`, `strategyKind`, `notConvertedCount`, and `outcome`, omitting `apiKey`, prompt text, and HTML text.
- `index.ts`: constructs `riverStrategyExtractor: StrategyAiExtractor` via `createRiverStrategyExtractor` with `env.RIVER_API_KEY`, `env.RIVER_BASE_URL`, `env.RIVER_MODEL`, `globalThis.fetch`, and `Date.now`, then passes it to `createStrategyService` with `PREVIEW_TIMEOUT_MS`.
- `strategy-service.test.ts` and `http-contracts.test.ts`: add four service tests and four HTTP contract tests. They test `rule_set` previews, 60-second URL budget forwarding and expiry, `canSave: false` checks, error status mapping, and `strategy.preview_ai` logs without prompt or HTML leaks.

## Pre-implementation failure evidence

Before editing `strategy.service.ts` and `index.ts`:

- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts` exited 1 (4 failed, 5 passed): all four new preview tests failed because `createStrategyService` still ran regex extraction and ignored `strategyAiExtractor`.
- `pnpm --filter @crypto-force/api test -- test/strategy-backtest/http-contracts.test.ts` exited 1 (4 failed, 14 passed): all four new HTTP preview tests failed on regex output instead of `strategyAiExtractor`.

## Mutant and double-fault evidence

Each mutant or double fault reverted immediately after its failing run:

| Mutant or double fault | Target test file | Exit | Failed tests |
| --- | --- | --- | --- |
| `remaining-budget-ignore` (`timeoutMs: previewTimeoutMs`) | `strategy-service.test.ts` | 1 | 1 failed (URL budget forwarding, expected `47500`, got `60000`) |
| `budget-exhausted-guard` (`remainingMs <= 0` disabled) | `strategy-service.test.ts` | 1 | 1 failed (URL budget expiry resolved instead of `504`) |
| `can-save-always-true` (`canSave = true`) | `strategy-service.test.ts` | 1 | 1 failed (missing entry / missing exit check) |
| `extractor-error-map` (`PREVIEW_INVALID_RESPONSE` `502` to `500`) | `strategy-service.test.ts` | 1 | 1 failed (extractor error status mapping) |
| `ai-log-event-rename` (`strategy.preview_ai` to `strategy.preview`) | `strategy-service.test.ts` | 1 | 1 failed (prompt preview structured log assertion) |
| `createStrategyAiExtractorStub` default rejects `PREVIEW_PROVIDER_UNAVAILABLE` | `strategy-service.test.ts` | 1 | 1 failed (rate-limit preview test) |
| `extractorStub` default rejects `PREVIEW_PROVIDER_UNAVAILABLE` | `http-contracts.test.ts` | 1 | 2 failed (prompt preview and URL budget HTTP tests) |

## Checks

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/` | Exit 0. 10 passed, 1 skipped live file (137 passed, 4 skipped). |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint <4 Task 38 TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed code and docs files>` | Exit 0. |
| `pnpm check:exports` | Exit 1 with 30 pre-existing unused exports in untouched files. Found 0 unused exports in `strategy.service.ts` and `index.ts`. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. |
| `ste-lint.py` on new code strings and this report | Exit 0 (0 violations). |

## Review findings

An independent `review-change` subagent reviewed the Task 38 diff and reported 1 high, 3 medium, and 2 low findings. Every finding closed before commit:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | `strategy-service.test.ts` header claimed a `createStrategyAiExtractorStub` double fault broke both rate-limit and prompt preview tests without running it. | Fixed. Ran the default-reject double fault against `strategy-service.test.ts`, observed only the rate-limit test fail, and narrowed the header comment. |
| 2 | `http-contracts.test.ts` header overstated mutant coverage for the four new HTTP tests and pointed to an unwritten report. | Fixed. Narrowed the comment to pre-implementation failures plus the `extractorStub` double fault and created this report. |
| 3 | `strategy-service.test.ts` header referenced this report before it existed. | Fixed. Created this report before commit. |
| 4 | Working tree contained three unstaged `.gitkeep` deletions outside Task 38 `Files`. | Kept out of the Task 38 staging and commit. |
| 5 | Both test headers cited `SE-101` (prompt injection), which lives in `river-strategy-extractor.test.ts`. | Fixed. Narrowed both headers to `SE-99, SE-100`. |
| 6 | `StrategyAiExtractor` had no explicit production importer outside `strategy.service.ts`. | Fixed. Imported `type StrategyAiExtractor` in `apps/api/src/index.ts` to type `riverStrategyExtractor`. |

## What the checks do not prove

- Task 40 checks live River AI extraction through HTTP (`POST /api/strategies/preview`) under `RIVER_LIVE_TEST=true` with a running API, Worker, and browser.
- `apps/web` Strategy Engine UI does not yet render `Not converted`, conditional `(assumed)` labels, or save blocking (Task 39).
- The offline tests stub `StrategyAiExtractor` and `SafeUrlFetcher` HTTP transport, so they do not test upstream River AI latency or network failures over the internet.
