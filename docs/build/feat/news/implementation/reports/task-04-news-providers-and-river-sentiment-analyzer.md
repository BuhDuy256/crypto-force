# Task 4 Execution Report

Read this file for the News provider adapters, River sentiment analyzer, and verification evidence.

## Changes

- Added four default source seeds in `packages/shared/src/constants/news.ts` and exports in `packages/shared/src/index.ts`.
- Added `news-normalizer.ts`, `rss-news-provider.ts`, `json-api-news-provider.ts`, and `river-sentiment-analyzer.ts` in `apps/worker/src/news/`.
- Added `apps/worker/test/news-providers.test.ts` and `apps/worker/test/river-sentiment-analyzer.test.ts`.
- Updated `apps/worker/package.json` and `pnpm-lock.yaml` for XML parsing and validation.
- Updated the Task 4 checklist, implementation README, and root changelog.

## Failure-First Evidence

- Before implementation, targeted Vitest exited 1 because both test suites could not import the new modules.
- A query-value regression test failed on `?next=/`. The normalizer changed the query to `?next=`. The corrected normalizer preserves query values.
- Injected normalizer faults caused 18 provider tests to fail. The faults returned unchanged URLs, an invalid hash, and an unsupported asset.
- Injected transport failures caused six provider tests to fail. Injected empty results caused ten provider tests to fail.
- Removing HTTP status checks caused both RSS and JSON HTTP-error tests to fail. Each HTTP-error fixture contains a valid feed body.
- An injected River transport failure caused all nine analyzer tests to fail. An injected successful result also caused all nine tests to fail.
- Each mutation run exited 1. The mutation script restored the original files in a `finally` block.
- After restoration, targeted Vitest exited 0 with 32 tests: 23 provider tests and nine analyzer tests.

## Verification

| Command and scope | Exit | Result |
| --- | --- | --- |
| `pnpm --filter @crypto-force/worker add fast-xml-parser` | 0 | Installed `5.12.1`. |
| `pnpm --filter @crypto-force/worker add fast-xml-validator` | 0 | Installed `1.4.4`. |
| `pnpm --filter @crypto-force/worker exec vitest run test/news-providers.test.ts test/river-sentiment-analyzer.test.ts` | 0 | 32 tests passed after mutation restoration. |
| `pnpm --filter @crypto-force/shared typecheck` | 0 | Shared types passed. |
| `pnpm --filter @crypto-force/worker typecheck` | 0 | Worker types passed. |
| Scoped `pnpm exec eslint` with `--fix` | 0 | Eight changed TypeScript files passed. |
| Scoped `pnpm exec prettier --write` | 0 | Formatted changed TypeScript files and Worker manifest. |
| `pnpm check:docs` | 1 | Reported 28 problems in unchanged Knowledge files. No Task 4 file appeared. |
| `pnpm check:exports` | 1 | Listed 19 exports and 15 types outside Task 4, matching the Task 2 report. No Task 4 file appeared. |
| STE lint on extracted production text | 0 | No violations in prompt and error strings. The extraction excluded code syntax. |
| `graphify update .` | 0 | Updated the code graph after implementation. |

## Review and Corrections

An independent `review-change` review found one production defect, one weak HTTP-error fixture, and missing mutation evidence.

- Restricted trailing-slash removal to the URL pathname. The regression test failed before the correction and passed after the correction.
- Replaced invalid HTTP-error bodies with valid RSS and JSON bodies. Removing the status checks now fails both cases.
- Ran boundary fault mutations and added the results to test headers and this report.
- ESLint rejected deprecated XML validation APIs in `fast-xml-parser`. Added `fast-xml-validator` and used its `SyntaxValidator` API.
- The first STE command included TypeScript syntax and reported code semicolons. The corrected command checks extracted text literals only.

The author resolved the review findings. No second independent review ran.

## Unverified Scope

- No live news source or River AI request ran. All provider tests used local HTTP servers. Analyzer tests used an injected fetch stub.
- Database storage, Redis queues, worker composition, and API wiring belong to later tasks. These adapter tests did not start PostgreSQL or Redis.
- No UI or browser check ran because Task 4 changes no UI behavior.
- The full repository check did not run. The export and documentation checks remain unsuccessful because of findings outside this task.
