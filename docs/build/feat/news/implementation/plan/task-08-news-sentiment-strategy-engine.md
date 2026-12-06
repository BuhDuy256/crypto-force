# Task 8: NewsSentimentStrategy Engine and Shared Schema

Read this file to learn the steps of Task 8, which adds `NewsSentimentStrategy` to `packages/shared` and `packages/engine` with zero look-ahead bias.

**Type:** Code

**Parallelism:** This task touches only `packages/shared` and `packages/engine`. An executor can run it in parallel with Tasks 9 and 10.

**Read first:**

- [Global Constraints and Task protocol](../README.md#global-constraints) in `docs/build/feat/news/implementation/README.md`
- `docs/UCs/news.md` (rules `NW-02`, `NW-05`, `NW-06`, `NW-44`)
- `docs/architecture/16-news-sentiment.md` (section `Biên engine cho NewsSentimentStrategy`)
- `packages/shared/src/schemas/engine.schema.ts`
- `packages/shared/src/index.ts`
- `packages/engine/src/strategies/types.ts`
- `packages/engine/src/strategies/rsi.strategy.ts`
- `packages/engine/src/strategies/registry.ts`
- `packages/engine/src/combinations/combine-signals.ts`
- `packages/engine/src/backtesting/run-backtest.ts`
- `packages/engine/src/index.ts`
- `.agents/skills/tdd/SKILL.md`
- `.agents/skills/codebase-design/SKILL.md`

**Files:**

- Change: `packages/shared/src/schemas/engine.schema.ts` (add `engineNewsSentimentItemSchema`, `newsSentimentStrategySchema`, update `singleStrategyDefinitionSchema`, `executableStrategyDefinitionSchema`, and exported types)
- Change: `packages/shared/src/index.ts` (export `engineNewsSentimentItemSchema`, `EngineNewsSentimentItem`, `NewsSentimentStrategyDefinition`)
- Change: `packages/engine/src/strategies/types.ts` (add `StrategyExecutionContext` and optional `context` parameter on `StrategyPlugin`)
- Create: `packages/engine/src/strategies/news-sentiment.strategy.ts`
- Change: `packages/engine/src/strategies/registry.ts` (register `newsSentimentStrategy` in `createDefaultStrategyRegistry`)
- Change: `packages/engine/src/combinations/combine-signals.ts` (pass optional `context` in `evaluateCompositeSignals`)
- Change: `packages/engine/src/backtesting/run-backtest.ts` (accept optional `newsItems` on `RunBacktestInput`, validate built-in `news_sentiment` schema, and pass `context` to strategy evaluation)
- Change: `packages/engine/src/index.ts` (export `newsSentimentStrategy` and `StrategyExecutionContext`)
- Test: `packages/engine/test/news-sentiment.strategy.test.ts`

**Interfaces:**

- Produces in `packages/shared/src/schemas/engine.schema.ts`:
  - `engineNewsSentimentItemSchema`: strict object with `publishedAtMs` (non-negative integer), `score` (`-1` to `1`), and `confidence` (`0` to `1`)
  - `newsSentimentStrategySchema`: strict object with `kind: z.literal('news_sentiment')`, `lookbackHours` (integer `1` to `168`, default `24`), `buyThreshold` (number `> 0` and `<= 1`, default `0.2`), `sellThreshold` (number `>= -1` and `< 0`, default `-0.2`), `minConfidence` (number `0` to `1`, default `0.5`), `minArticles` (integer `1` to `100`, default `1`), plus `riskParamsShape` (`allowShort`, `stopLossPercent`, `takeProfitPercent`)
  - Types `EngineNewsSentimentItem` and `NewsSentimentStrategyDefinition`
- Produces in `packages/engine/src/strategies/types.ts`:
  - `export interface StrategyExecutionContext { readonly newsItems?: readonly EngineNewsSentimentItem[] | undefined; }`
  - `generateSignals(candles: readonly EngineCandle[], definition: TDef, context?: StrategyExecutionContext): EngineSignal[]`
  - `generateExitSignals?(candles: readonly EngineCandle[], definition: TDef, context?: StrategyExecutionContext): EngineExitSignal[]`
- Produces in `packages/engine/src/strategies/news-sentiment.strategy.ts`:
  - `export const newsSentimentStrategy: StrategyPlugin<NewsSentimentStrategyDefinition>`
- Produces in `packages/engine/src/backtesting/run-backtest.ts`:
  - `RunBacktestInput.newsItems?: readonly EngineNewsSentimentItem[] | undefined`

**STOP when:**

- Existing tests in `packages/engine` or `packages/shared` fail because of the new `news_sentiment` kind in `singleStrategyDefinitionSchema`.

**Forbidden:**

- Perform any network, database, file-system, or `Date.now()` call inside `packages/engine`.
- Read any news item with `publishedAtMs > candle.openTime` when computing the signal for `candle`.
- Mutate the caller `newsItems` array in place.

- [ ] **Step 1: Inspect affected callers of `singleStrategyDefinitionSchema` and `executableStrategyDefinitionSchema`**

Run: `graphify affected "singleStrategyDefinitionSchema"`
Expected: PASS. Exit code 0. Record any exhaustive switch statements that require a `news_sentiment` branch. If a caller outside `packages/shared` and `packages/engine` fails typecheck, stop and report it.

- [ ] **Step 2: Write the failing test file `packages/engine/test/news-sentiment.strategy.test.ts`**

Add these concrete test cases:

- `returns all HOLD when newsItems is missing or empty`: input 10 candles and `context: undefined` or `context: { newsItems: [] }`, expect 10 `'HOLD'` signals and `runBacktest` succeeds with 0 trades and no `NaN`.
- `emits BUY, SELL, and HOLD from confidence-weighted average in lookback window`: input 6 hourly candles, `lookbackHours: 24`, `buyThreshold: 0.25`, `sellThreshold: -0.25`, `minConfidence: 0.5`, `minArticles: 2`, and news items spanning positive, negative, low-confidence (`0.3`), and stale (`> 24h` old) timestamps. Expect low-confidence and stale items ignored, `BUY` when weighted average `>= 0.25` with `>= 2` items, `SELL` when `<= -0.25`, and `HOLD` otherwise.
- `prevents look-ahead bias across all candle prefixes (NW-06)`: input 20 candles and a baseline set of news items. For every bar index `k` from `0` to `19`, run `generateSignals` again after adding high-magnitude (`+1.0` and `-1.0`) future items with `publishedAtMs = candles[k].openTime + 1` and `candles[k].openTime + 3600000`. Expect signals `[0..k]` to equal the baseline signals `[0..k]` strictly.
- `produces identical signals and backtest output regardless of newsItems input order (NW-44)`: input the same 20 candles and the same news items in ascending and reversed order. Expect `generateSignals` and `runBacktest` outputs to match deeply, and expect the input array order to remain unchanged.
- `works inside composite strategies and leaves non-news strategies unchanged (NW-05)`: run `runBacktest` with a `composite` strategy combining `ma_crossover` and `news_sentiment` plus `newsItems`, expect valid trades/output. Run `ma_crossover` alone with and without `newsItems`, expect identical `EngineBacktestOutput`.
- `rejects invalid news_sentiment schema values`: input `buyThreshold: 0`, `sellThreshold: 0.1`, or `lookbackHours: 0` into `executableStrategyDefinitionSchema.safeParse`, expect `success: false`.

- [ ] **Step 3: Run the test and make sure that it fails**

Run: `pnpm --filter @crypto-force/engine exec vitest run test/news-sentiment.strategy.test.ts`
Expected: FAIL. Exit code non-zero because `newsSentimentStrategy` does not exist yet.

- [ ] **Step 4: Add shared schemas and exports**

Update `packages/shared/src/schemas/engine.schema.ts` and `packages/shared/src/index.ts` with `engineNewsSentimentItemSchema`, `newsSentimentStrategySchema`, and types. Add `newsSentimentStrategySchema` to `singleStrategyDefinitionSchema` and `executableStrategyDefinitionSchema`.

- [ ] **Step 5: Implement `newsSentimentStrategy` and wire engine context**

Implement `packages/engine/src/strategies/news-sentiment.strategy.ts`:

- `getWarmupBars` returns `0`.
- `generateSignals(candles, definition, context)` filters items with `confidence >= definition.minConfidence` into a copied array sorted by `publishedAtMs` ascending.
- Advance a sliding window `[windowStart, windowEnd)` as `candle.openTime` increases, where `windowStartTime = candle.openTime - definition.lookbackHours * 3_600_000`. Include only items with `publishedAtMs >= windowStartTime && publishedAtMs <= candle.openTime`.
- When window item count `< definition.minArticles`, emit `'HOLD'`.
- Compute weighted score `sum(score * confidence) / sum(confidence)`. When `sum(confidence) === 0`, compute simple mean `sum(score) / count`.
- Emit `'BUY'` when score `>= definition.buyThreshold`, `'SELL'` when score `<= definition.sellThreshold`, else `'HOLD'`.

Wire `StrategyExecutionContext` into `types.ts`, `registry.ts`, `combine-signals.ts`, `run-backtest.ts`, and `index.ts`. In `run-backtest.ts`, include `'macd'` and `'news_sentiment'` in the built-in kinds list so `executableStrategyDefinitionSchema` validates `news_sentiment` definitions.

- [ ] **Step 6: Run scoped verification**

Run: `pnpm --filter @crypto-force/engine exec vitest run test/news-sentiment.strategy.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/engine exec vitest run test/strategies-and-composite.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/shared typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm --filter @crypto-force/engine typecheck`
Expected: PASS. Exit code 0.

Run: `pnpm exec eslint packages/shared/src/schemas/engine.schema.ts packages/shared/src/index.ts packages/engine/src/strategies/types.ts packages/engine/src/strategies/news-sentiment.strategy.ts packages/engine/src/strategies/registry.ts packages/engine/src/combinations/combine-signals.ts packages/engine/src/backtesting/run-backtest.ts packages/engine/src/index.ts packages/engine/test/news-sentiment.strategy.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm exec prettier --check packages/shared/src/schemas/engine.schema.ts packages/shared/src/index.ts packages/engine/src/strategies/types.ts packages/engine/src/strategies/news-sentiment.strategy.ts packages/engine/src/strategies/registry.ts packages/engine/src/combinations/combine-signals.ts packages/engine/src/backtesting/run-backtest.ts packages/engine/src/index.ts packages/engine/test/news-sentiment.strategy.test.ts`
Expected: PASS. Exit code 0.

Run: `pnpm check:exports`
Expected: PASS. Exit code 0, or only pre-existing unused exports outside News and Engine.

Run: `graphify update .`
Expected: PASS. Exit code 0.

- [ ] **Step 7: Write the report file and stop**

Do the step `Write the report file and stop` of the Task protocol.
