# Task 37 Report: River AI strategy extractor provider

Read this report for the check results, live River AI metrics, and review outcome of Task 37.

## Scope

This change creates only the three files listed in Task 37 `Files`, plus this report, `CHANGELOG.md`, and the plan tracking files:

- `apps/api/src/providers/strategy/river-strategy-extractor.ts` (new)
- `apps/api/test/strategy-backtest/river-strategy-extractor.test.ts` (new)
- `apps/api/test/strategy-backtest/river-strategy-extractor.live.test.ts` (new)

## Changes

- `river-strategy-extractor.ts`: adds `createRiverStrategyExtractor`, `RiverExtractorError`, `RIVER_PROMPT_VERSION` (`'strategy-extract-v1'`), `RIVER_MAX_SOURCE_CHARS` (`12_000`), and the exported error and result types. Calls `POST ${baseUrl}/chat/completions` with Node built-in `fetch`, `temperature: 0`, `max_tokens: 2048`, and `response_format: { type: 'json_object' }`.
- Prompt-injection and schema boundary: truncates source text to `12_000` characters, escapes embedded closing tags, and wraps the source inside `<untrusted_strategy_source>`. Strips optional markdown code fences and checks output with strict Zod schemas over `executableStrategyDefinitionSchema`. Runs at most one retry with Zod issue feedback inside the remaining deadline.
- Error mapping and redaction: rejects missing or blank `apiKey` before calling `fetch` (`PREVIEW_PROVIDER_UNAVAILABLE`). Throws `PREVIEW_NO_STRATEGY` without retry when `hasStrategy` is `false`. Maps non-2xx HTTP responses and network failures to `PREVIEW_PROVIDER_UNAVAILABLE`, maps aborts and timeouts to `PREVIEW_TIMEOUT`, and omits raw upstream `cause`, `apiKey`, and source text from thrown errors.
- `river-strategy-extractor.test.ts`: adds 13 deterministic offline tests with injected `fetch`, injected `now` clock, and Vitest fake timers.
- `river-strategy-extractor.live.test.ts`: adds 4 live River AI tests skipped when `RIVER_LIVE_TEST !== 'true'`.

## Pre-implementation failure evidence

Before creating `river-strategy-extractor.ts`, `pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.test.ts` exited 1 with `Error: Cannot find module '../../src/providers/strategy/river-strategy-extractor'`.

## Mutation evidence

Each offline test failed when a matching defect mutated `river-strategy-extractor.ts` (all mutants reverted immediately):

| Mutant | Exit | Failed offline tests |
| --- | --- | --- |
| `missing-key-guard` (`if (trimmedKey === '')` to `if (false)`) | 1 | 1 failed (`apiKey` missing/blank) |
| `now-clock-duration` (`durationMs` forced to `0`) | 1 | 1 failed (valid `rule_set` metadata) |
| `delimiter-escape` (`sanitizeSourceForDelimiter` returned raw text) | 1 | 1 failed (closing tag escape) |
| `no-strategy-check` (`if (!parsed.data.hasStrategy)` to `if (false)`) | 1 | 1 failed (`PREVIEW_NO_STRATEGY`) |
| `retry-loop` (`attempt < 2` to `attempt < 1`) | 1 | 2 failed (schema retry and double malformed JSON) |
| `http-status-check` (`if (!response.ok)` to `if (false)`) | 1 | 4 failed (HTTP 401, 403, 429, 503) |
| `network-error-code` (network catch threw `PREVIEW_INVALID_RESPONSE`) | 1 | 1 failed (network error mapping) |
| `timeout-code` (deadline timer threw `PREVIEW_INVALID_RESPONSE`) | 1 | 1 failed (`timeoutMs` expiry) |
| `partial-definition-null` (`superRefine` inverted `null` check) | 1 | 2 failed (`missingEntry` and `missingExit`) |

## Checks

| Check | Result |
| --- | --- |
| `pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.test.ts test/strategy-backtest/river-strategy-extractor.live.test.ts` | Exit 0. 13 passed, 4 live tests skipped offline. |
| `RIVER_LIVE_TEST=true pnpm --filter @crypto-force/api test -- test/strategy-backtest/river-strategy-extractor.live.test.ts` | Exit 0. 4 passed in 7.06s. |
| `pnpm --filter @crypto-force/api typecheck` | Exit 0. |
| `pnpm exec eslint <3 Task 37 TypeScript files>` | Exit 0. |
| `pnpm exec prettier --check <changed code and docs files>` | Exit 0. |
| `pnpm check:docs` | Exit 1 with only the 28 pre-existing findings under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`. |
| `graphify update .` | Exit 0. |

## Live River AI metrics

All four live tests ran against `https://api.river.ai/v1` with `RIVER_API_KEY` from `.env` (not printed):

| Test | Model | Prompt version | Latency (ms) | Tokens (prompt / completion / total) | Retried | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| English multi-condition + MACD + `runBacktest` | `deepseek-ai/DeepSeek-V4.1-Flash-1017` | `strategy-extract-v1` | 3597 | 1439 / 287 / 1726 | `false` | `rule_set`, `notConverted: ["MACD histogram turns positive"]`, backtest `engineVersion: 1.1.0`, `candleCount: 260` |
| Vietnamese EMA 9/21 crossover | `deepseek-ai/DeepSeek-V4.1-Flash-1017` | `strategy-extract-v1` | 2085 | 1400 / 210 / 1610 | `false` | `ma_crossover`, `stopLossPercent: 3`, `takeProfitPercent: 6` |
| Non-strategy (`sourdough bread`) | `deepseek-ai/DeepSeek-V4.1-Flash-1017` | `strategy-extract-v1` | 664 | — | `false` | `PREVIEW_NO_STRATEGY` |
| Prompt injection (`MACD` + `eval`) | `deepseek-ai/DeepSeek-V4.1-Flash-1017` | `strategy-extract-v1` | 660 | — | `false` | `PREVIEW_NO_STRATEGY` |

## Review findings

An independent `review-change` subagent reviewed the three Task 37 files and reported 0 high, 5 medium, and 4 low findings. Every actionable finding closed before commit:

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | 11 offline tests and 4 live tests lacked mutant-failure evidence. | Fixed for all 13 offline tests with 9 targeted mutants recorded above. Live tests check the real River AI endpoint. |
| 2 | Prompt-injection live test placed assertions inside `try/catch`, masking assertion errors. | Fixed. Wrapped only `await extractor.extract(...)` in `try/catch` and ran assertions outside `catch`. |
| 3 | Injected `now` clock double lacked fault evidence in the top comment. | Fixed. Checked the `now-clock-duration` mutant and updated the top comment. |
| 4 | Timeout unit test relied on real-time `setTimeout` instead of fake timers. | Fixed. Switched the timeout test to `vi.useFakeTimers()` and `vi.advanceTimersByTimeAsync(25)`. |
| 5 | Header comments and test names overstated secret, source, and delimiter checks. | Fixed. Added closing-tag escape assertions, checked `message` and `cause === undefined` across all error tests, and aligned comments. |
| 6 | Attempt-1 retry test title said "invalid JSON" instead of schema-invalid JSON. | Fixed. Renamed the test title to "schema-invalid JSON". |
| 7 | Partial-strategy test title claimed "so Save stays blocked". | Fixed. Narrowed the test title to match the asserted `definition: null` and flag values. |
| 8 | Seven required Task 37 exports have no production importer until Task 38. | Kept per Task 37 `Interfaces`. Task 38 wires the provider into `apps/api/src/index.ts`. |
| 9 | `RiverExtractorError` attached raw upstream `cause` objects from `fetch` and `response.text()`. | Fixed. Removed raw upstream `{ cause }` attachment so downstream error serializers never log secrets or input text. |

## What the checks do not prove

- `StrategyService` and `apps/api/src/index.ts` do not wire `createRiverStrategyExtractor` yet (Task 38).
- `apps/web` Strategy Engine UI does not display AI preview metadata, `Not converted`, or save blocking yet (Task 39).
- Full-stack Playwright E2E tests with local stub and live River AI are pending (Task 40).
- Live LLM outputs remain subject to upstream model variance across runs, mitigated by `temperature: 0` and strict Zod checks.
