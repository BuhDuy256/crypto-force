# Task 38: Strategy service River AI wiring and HTTP contract tests

Read this file to replace regex preview extraction in `StrategyService` with `StrategyAiExtractor`, wire `createRiverStrategyExtractor` in `apps/api/src/index.ts`, and test HTTP contracts.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 5b Decisions and Execution](../README.md#phase-5b-decisions-and-execution) in `README.md`.
- `docs/architecture/22-api-endpoints.md` (section `Endpoint Strategy Library và Composite Builder` and `Trường log observability cho Backtest`).
- `docs/architecture/30-decisions.md` (section `ADR-021`).
- `apps/api/src/services/strategy.service.ts`.
- `apps/api/src/providers/strategy/river-strategy-extractor.ts`.
- `apps/api/src/index.ts`.
- `apps/api/test/strategy-backtest/strategy-service.test.ts`.
- `apps/api/test/strategy-backtest/http-contracts.test.ts`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `apps/api/src/services/strategy.service.ts`.
- Change: `apps/api/src/index.ts`.
- Change: `apps/api/test/strategy-backtest/strategy-service.test.ts`.
- Change: `apps/api/test/strategy-backtest/http-contracts.test.ts`.

**Interfaces:**

- `apps/api/src/services/strategy.service.ts`:
  - Export port `StrategyAiExtractor` owned by `strategy.service.ts` (to satisfy `app-boundaries/provider-layers`):
    - `extract(input: { inputMode: 'prompt' | 'url'; text: string }, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<StrategyAiExtractionOutput>`.
  - Update `createStrategyService` parameters to accept `strategyAiExtractor: StrategyAiExtractor`, optional `previewTimeoutMs = 60_000`, and optional `now = Date.now`.
  - Remove the Phase 5 regex helpers (`extractRisk`, `extractBlocks`, `buildDefinition`, `buildPreview`).
  - Inside `preview(userId, request, signal)`:
    1. Enforce `rateLimitService.assertWithinLimit('preview', userId)`.
    2. Record `startedAtMs = now()`. For `inputMode: 'url'`, fetch and strip HTML through `safeUrlFetcher.fetchText(request.url, signal)`.
    3. Compute `remainingMs = previewTimeoutMs - (now() - startedAtMs)`. When `remainingMs <= 0`, throw `AppError(504, 'PREVIEW_TIMEOUT', ...)`.
    4. Call `strategyAiExtractor.extract({ inputMode: request.inputMode, text }, { signal, timeoutMs: remainingMs })`.
    5. Map extractor error codes: `PREVIEW_NO_STRATEGY` to HTTP `422`, `PREVIEW_INVALID_RESPONSE` to HTTP `502`, `PREVIEW_PROVIDER_UNAVAILABLE` to HTTP `503`, `PREVIEW_TIMEOUT` to HTTP `504`.
    6. Assemble `StrategyPreviewResponse` and parse it with `strategyPreviewResponseSchema.parse`:
       - Map `hasShortExample = result.shortRules.length > 0`, `shortRuleText = result.shortRules.join(' · ')` (`''` when empty), `exitSummary = result.exitRules.length > 0 ? result.exitRules.join(' · ') : null`, and `rules = [...result.longRules, ...result.shortRules, ...result.exitRules]`.
       - Populate `longRules`, `riskSummary`, `assumedTimeframe`, `timeframeAssumed`, `assumedPairs`, `pairsAssumed`, `assumptions`, `notConverted`, and `definitionJson` (`'{}'` when blocked).
       - Populate `checks` (entry `SE-41`, exit `SE-42`, supported indicators `SE-37`), `canSave` (`!missingEntry && !missingExit && definition !== null`), `suggestedName`, and `suggestedTags` (deduplicated case-insensitively, max 5 tags, max 24 chars).
    7. Emit `logger.info` with `event: 'strategy.preview_ai'`, `userId`, `inputMode`, `model`, `promptVersion`, `durationMs`, `tokenUsage`, `strategyKind`, `notConvertedCount`, `outcome`. Never log `apiKey`, raw prompt, or webpage text.
- `apps/api/src/index.ts`:
  - Construct `riverStrategyExtractor = createRiverStrategyExtractor({ apiKey: env.RIVER_API_KEY, baseUrl: env.RIVER_BASE_URL, model: env.RIVER_MODEL, fetch: globalThis.fetch, now: Date.now })` and pass it to `createStrategyService`.

**STOP when:**

- Any pino log record in tests contains `RIVER_API_KEY`, raw prompt text, or fetched HTML text.
- The same step fails two times.

**Forbidden:**

- Keep regex fallback rules when River AI fails or lacks an API key.
- Import `providers/strategy/river-strategy-extractor.ts` inside `strategy.service.ts` (use the port interface per `app-boundaries/provider-layers`).
- Change files outside Files.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.

- [x] **Step 1: Write failing service and HTTP contract tests**

Update `apps/api/test/strategy-backtest/strategy-service.test.ts` and `apps/api/test/strategy-backtest/http-contracts.test.ts` to test:
1. Prompt preview calls `strategyAiExtractor` and returns `rule_set` `definitionJson`, `longRules`, `exitSummary`, `notConverted`, `timeframeAssumed: false`, `pairsAssumed: true`, `canSave: true`.
2. URL preview calls `safeUrlFetcher` then passes the remaining 60-second budget to `strategyAiExtractor`, and throws `504 PREVIEW_TIMEOUT` when URL fetch consumes the full 60 seconds.
3. Missing entry or missing exit returns `200` with `canSave: false` and failing `checks` (`SE-41`, `SE-42`).
4. Extractor errors map to exact HTTP statuses: `422 PREVIEW_NO_STRATEGY`, `502 PREVIEW_INVALID_RESPONSE`, `503 PREVIEW_PROVIDER_UNAVAILABLE`, `504 PREVIEW_TIMEOUT`.
5. Structured log assertion proves `strategy.preview_ai` records `model`, `promptVersion`, `durationMs`, and `outcome`, and omits prompt text and HTML body.

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/strategy-service.test.ts`.
Expected: FAIL with exit 1 because `createStrategyService` still uses regex extraction and lacks `strategyAiExtractor`.

- [x] **Step 2: Implement `StrategyService` AI wiring and `apps/api/src/index.ts`**

Update `apps/api/src/services/strategy.service.ts` and `apps/api/src/index.ts`.

- [x] **Step 3: Run scoped checks**

Run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/api typecheck`.
Expected: exit 0.

Run: `pnpm exec eslint apps/api/src/services/strategy.service.ts apps/api/src/index.ts apps/api/test/strategy-backtest/strategy-service.test.ts apps/api/test/strategy-backtest/http-contracts.test.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 4: Review, report, commit, and stop**

Do the Phase 5b completion step in `README.md`.
