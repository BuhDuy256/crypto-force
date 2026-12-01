# Task 35: Shared rule-set, preview, and River AI environment contracts

Read this file to extend the shared Zod contracts for `rule_set` strategies, AI preview responses, and River AI environment settings.

**Type:** Code

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 5b Decisions and Execution](../README.md#phase-5b-decisions-and-execution) in `README.md`.
- `docs/architecture/30-decisions.md` (sections `ADR-015`, `ADR-020`, and `ADR-021`).
- `packages/shared/src/schemas/engine.schema.ts`.
- `packages/shared/src/schemas/strategy.schema.ts`.
- `packages/shared/src/schemas/env.schema.ts`.
- `packages/shared/src/index.ts`.
- `.env.example`.
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.

**Files:**

- Change: `packages/shared/src/schemas/engine.schema.ts`.
- Change: `packages/shared/src/schemas/engine.schema.test.ts`.
- Change: `packages/shared/src/schemas/strategy.schema.ts`.
- Change: `packages/shared/src/schemas/strategy.schema.test.ts`.
- Change: `packages/shared/src/schemas/env.schema.ts`.
- Create: `packages/shared/src/schemas/env.schema.test.ts`.
- Change: `packages/shared/src/index.ts`.
- Change: `.env.example`.

**Interfaces:**

- `packages/shared/src/schemas/engine.schema.ts`:
  - Export `engineExitSignalSchema` (`'EXIT_LONG' | 'EXIT_SHORT' | 'EXIT_BOTH' | 'NONE'`) and type `EngineExitSignal`.
  - Export `ruleConditionLeafSchema` as a strict discriminated union on `kind`:
    - `ma_compare`: `{ kind: 'ma_compare', maType: 'sma' | 'ema', fastPeriod: int 1..500, slowPeriod: int 2..1000, operator: 'above' | 'below' | 'cross_above' | 'cross_below' }` with `fastPeriod < slowPeriod`.
    - `price_ma`: `{ kind: 'price_ma', maType: 'sma' | 'ema', period: int 1..500, operator: 'above' | 'below' | 'cross_above' | 'cross_below' }`.
    - `rsi_threshold`: `{ kind: 'rsi_threshold', period: int 2..500, operator: 'lt' | 'lte' | 'gt' | 'gte' | 'cross_above' | 'cross_below', threshold: number > 0 and < 100 }`.
    - `bollinger_band`: `{ kind: 'bollinger_band', period: int 2..500, stdDevMultiplier: number > 0 and <= 10, band: 'lower' | 'middle' | 'upper', operator: 'below_or_equal' | 'above_or_equal' | 'cross_below' | 'cross_above' }`.
    - `support_resistance`: `{ kind: 'support_resistance', lookback: int 2..500, tolerancePercent: number >= 0 and <= 10, condition: 'near_support' | 'break_below_support' | 'near_resistance' | 'break_above_resistance' }`.
  - Export `ruleGroupSchema`: `{ op: 'and' | 'or', conditions: array(leaf or innerGroup).min(1).max(6) }` where `innerGroup` contains only `ruleConditionLeafSchema` (`.min(1).max(6)`). This enforces max depth 2.
  - Export `ruleSetStrategySchema`: `{ kind: 'rule_set', entryLong: ruleGroupSchema.nullable(), entryShort: ruleGroupSchema.nullable(), exitLong: ruleGroupSchema.nullable(), exitShort: ruleGroupSchema.nullable(), allowShort: boolean, stopLossPercent: number (>0, <100) | null, takeProfitPercent: number (>0) | null }`.
  - Add `.superRefine` on `ruleSetStrategySchema`:
    - Require `entryLong !== null || (allowShort && entryShort !== null)` (`SE-41`).
    - When `entryLong !== null`, require `exitLong !== null || entryShort !== null || stopLossPercent !== null || takeProfitPercent !== null` (`SE-42`).
    - When `allowShort && entryShort !== null`, require `exitShort !== null || entryLong !== null || stopLossPercent !== null || takeProfitPercent !== null` (`SE-42`).
  - Add `ruleSetStrategySchema` to `executableStrategyDefinitionSchema`. Export `RuleConditionLeaf`, `RuleGroup`, and `RuleSetStrategyDefinition`.
- `packages/shared/src/schemas/strategy.schema.ts`:
  - Update `strategyPreviewResponseSchema`: change `rules` from `z.array(z.string().min(1)).min(1)` to `z.array(z.string().min(1))` with `.refine((v) => v.canSave === false || v.rules.length > 0)` so blocked previews (`SE-41`, `SE-42`) may have empty `rules` while saveable previews still need at least one rule. Change `shortRuleText` to `z.string()` with `.refine((v) => !v.hasShortExample || v.shortRuleText.trim().length > 0)`. Keep `strategyLibraryItemSchema.rules` and `createStrategyInputSchema.rules` at `.min(1)`.
  - Add optional fields so existing Phase 5 callers keep compiling: `longRules: z.array(z.string().min(1)).optional()`, `exitSummary: z.string().min(1).nullable().optional()`, `timeframeAssumed: z.boolean().optional()`, `pairsAssumed: z.boolean().optional()`, `notConverted: z.array(z.string().min(1)).optional()`, `canSave: z.boolean().optional()`.
- `packages/shared/src/schemas/env.schema.ts` and `.env.example`:
  - Add `RIVER_API_KEY: optionalString`, `RIVER_BASE_URL: z.url({ protocol: /^https?$/ }).default('https://api.river.ai/v1')`, and `RIVER_MODEL: z.string().trim().min(1).default('deepseek-ai/DeepSeek-V4.1-Flash-1017')` to `apiEnvSchema`.
  - Require `RIVER_API_KEY` inside `.superRefine` when `env.NODE_ENV === 'production'`.
  - Document the three River AI variables in `.env.example`.

**STOP when:**

- A downstream workspace fails typecheck because of a breaking change in `strategyPreviewResponseSchema`.
- The same step fails two times.

**Forbidden:**

- Change files outside Files.
- Delete, skip, or weaken an existing test or check.
- Add `eslint-disable`, `@ts-expect-error`, or warning comments.
- Run `pnpm check` without user permission.

- [x] **Step 1: Check shared symbol impact**

Run: `graphify affected "executableStrategyDefinitionSchema"` and `graphify affected "strategyPreviewResponseSchema"`.
Expected: exit 0. Record affected consumers in the task report.

- [x] **Step 2: Write failing schema tests**

Add tests before editing source schemas:

1. In `packages/shared/src/schemas/engine.schema.test.ts`:
   - Accept a `rule_set` with depth-2 AND/OR `entryLong` (RSI < 30 AND close <= lower BB) and dedicated `exitLong` (`allowShort: false`, `entryShort: null`).
   - Reject depth-3 nested `conditions`.
   - Reject a group with 7 conditions.
   - Reject a `rule_set` with no entry rule (`SE-41`).
   - Reject a LONG-only `rule_set` with `exitLong: null`, `entryShort: null`, `stopLossPercent: null`, `takeProfitPercent: null` (`SE-42`).
   - Reject `ma_compare` when `fastPeriod >= slowPeriod`.
   - Parse all four `engineExitSignalSchema` literals.
2. In `packages/shared/src/schemas/strategy.schema.test.ts`:
   - Accept a `StrategyPreviewResponse` with `hasShortExample: false`, `shortRuleText: ''`, `notConverted: ['MACD']`, `timeframeAssumed: false`, `pairsAssumed: true`, `canSave: true`, `exitSummary: 'Exit when RSI(14) > 60'`.
   - Accept `canSave: false` with `rules: []`, and reject `canSave: true` with `rules: []`.
   - Reject `hasShortExample: true` with blank `shortRuleText`.
3. Create `packages/shared/src/schemas/env.schema.test.ts`:
   - Accept `NODE_ENV=development` without `RIVER_API_KEY` and check default `RIVER_BASE_URL` and `RIVER_MODEL`.
   - Reject `NODE_ENV=production` without `RIVER_API_KEY`.
   - Accept `NODE_ENV=production` with `RIVER_API_KEY`, `RESEND_API_KEY`, and `EMAIL_FROM`.

Run: `pnpm --filter @crypto-force/shared test -- src/schemas/env.schema.test.ts`.
Expected: FAIL with exit 1 on missing `RIVER_API_KEY` validation.

- [x] **Step 3: Implement shared schemas, exports, and `.env.example`**

Update `engine.schema.ts`, `strategy.schema.ts`, `env.schema.ts`, `packages/shared/src/index.ts`, and `.env.example`.

- [x] **Step 4: Run scoped checks**

Run: `pnpm --filter @crypto-force/shared test`.
Expected: PASS with exit 0.

Run: `pnpm --filter @crypto-force/shared typecheck`, `pnpm --filter @crypto-force/engine typecheck`, `pnpm --filter @crypto-force/api typecheck`, `pnpm --filter @crypto-force/web typecheck`, and `pnpm --filter @crypto-force/worker typecheck`.
Expected: exit 0 for every workspace.

Run: `pnpm check:exports`.
Expected: exit 0 or only pre-existing unused exports outside Files.

Run: `pnpm exec eslint packages/shared/src/schemas/engine.schema.ts packages/shared/src/schemas/engine.schema.test.ts packages/shared/src/schemas/strategy.schema.ts packages/shared/src/schemas/strategy.schema.test.ts packages/shared/src/schemas/env.schema.ts packages/shared/src/schemas/env.schema.test.ts packages/shared/src/index.ts`.
Expected: exit 0.

Run: `graphify update .`.
Expected: exit 0.

- [x] **Step 5: Review, report, commit, and stop**

Do the Phase 5b completion step in `README.md`.
