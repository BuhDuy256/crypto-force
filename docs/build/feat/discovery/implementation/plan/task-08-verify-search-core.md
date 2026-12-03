# Task 8: Check the Pure Search Core

Read this file to check Search integration and complete the Phase 3 exit gate.

**Type:** Code and design reconciliation.

**Read first:**

- Global Constraints and Task protocol in `../README.md`, plus Phase 3 Decisions in `README.md`.
- `docs/architecture/15-search.md`, `docs/architecture/README.md`, and `docs/UCs/discovery.md` (pure-core requirements).
- `docs/conventions/code.md`, `docs/conventions/testware.md`, `docs/conventions/docs.md`, and `docs/conventions/architecture.md`.
- `packages/engine/src/index.ts`, `packages/shared/src/schemas/search.schema.ts`, and `packages/engine/src/backtesting/run-backtest.ts` (`RunBacktestInput`).
- `C:/Users/Duy/.agents/skills/tdd/SKILL.md`, `.agents/skills/write-architecture-doc/SKILL.md`, `.agents/skills/review-change/SKILL.md`, and `.agents/skills/asd-ste100/SKILL.md`.

**Files:** Create `packages/engine/test/search-integration.test.ts`. Change `docs/architecture/15-search.md` and `docs/architecture/README.md` (current-state claims only).
The orchestrator can authorize corrections to the Phase 3 code files when a test reveals a defect. Record each correction in this report.

**Interfaces:** Consume `createSearchSpace`, `StrategyGenerator`, `RandomGenerator`, `DomainGuidedGenerator`, `canonicalSearchIdentity`, and existing `runBacktest` through the engine public API.

**STOP when:** A failed gate requires later-phase runtime infrastructure or a product requirement change.

**Forbidden:** Create a Search worker/API, change backtest/evaluation/ranking production code, or claim benchmark results.

- [x] **Step 1: Add the integration tests**

Add the Testware header and the complete test code below.

```ts
import { describe, expect, it } from 'vitest';
import { canonicalSearchIdentity, createSearchSpace, RandomGenerator, runBacktest } from '../src/index';
import type { StrategyGenerator } from '../src/index';

const rsiSpace = () => createSearchSpace({
  blocks: [{ kind: 'rsi', parameters: { period: [2, 3, 4], oversold: [25], overbought: [75] } }],
  voteMethods: ['majority'], risk: { allowShort: true, stopLossPercent: null, takeProfitPercent: null },
}, 'random');

function evaluateFirst(generator: StrategyGenerator) {
  const candidate = generator.next();
  if (!candidate) throw new Error('The test requires a candidate.');
  const candles = Array.from({ length: 80 }, (_, index) => {
    const price = 100 + (index % 10 < 5 ? index % 5 : 5 - index % 5);
    return { openTime: index * 60000, open: price, high: price + 1, low: price - 1, close: price, volume: 10, isClosed: true };
  });
  return runBacktest({ candles, strategy: candidate.definition, config: {
    pair: 'BTCUSDT', timeframe: '1m', capitalUsd: 10000, feePercent: 0.1, slippageBps: 5,
    warmupCount: 4, maxCandles: 500000, maxMissingRatio: 0,
  } });
}

describe('Search core integration', () => {
  it('pins algorithm version one to the exact seeded RSI order', () => {
    const generator = new RandomGenerator(rsiSpace(), 42);
    const periods = [];
    for (let candidate = generator.next(); candidate; candidate = generator.next()) {
      if (candidate.definition.kind !== 'rsi') throw new Error('The test requires RSI.');
      periods.push(candidate.definition.period);
    }
    expect(periods).toEqual([2, 4, 3]);
    expect(generator.version).toBe('1.0.0');
  });
  it('feeds an added generator into the same backtest consumer', () => {
    const space = rsiSpace();
    let emitted = false;
    const additional: StrategyGenerator = { id: 'fixed_test_generator', version: '1.0.0', space,
      next() {
        if (emitted) return null;
        emitted = true;
        const definition = space.at(0n);
        return { sequence: 1, definition, identity: canonicalSearchIdentity(definition) };
      },
    };
    const result = evaluateFirst(additional);
    expect(result.summary.totalTrades).toBeGreaterThan(0);
    expect(Number.isFinite(result.summary.score)).toBe(true);
    expect(result.warmupCount).toBe(4);
    expect(additional.next()).toBeNull();
  });
  it('replays candidate and engine output with the same seed and inputs', () => {
    const first = evaluateFirst(new RandomGenerator(rsiSpace(), 42));
    const second = evaluateFirst(new RandomGenerator(rsiSpace(), 42));
    expect(first).toEqual(second);
    expect(first.summary.totalTrades).toBeGreaterThan(0);
  });
});
```

- [x] **Step 2: Prove the tests detect defects**

Run `pnpm --filter @crypto-force/engine test -- test/search-integration.test.ts`.
Expected: exit 0 before mutation.
Temporarily change the generator to emit monotonically increasing ranks. Run the same command.
Expected: exit 1 at the golden-order assertion. Restore production code immediately.
Temporarily replace the return value of `rsiStrategy.generateSignals` in `packages/engine/src/strategies/rsi.strategy.ts` with `candles.map(() => 'HOLD')`.
Run the same command. Expected: exit 1 at both trade assertions. Restore production code immediately.
This temporary mutation is permitted for evidence only. It must leave no diff in the RSI plugin.
Use the orchestrator to approve mutation edits. Never retain mutant code.
Record the exact failing assertions and restored check result. Do not edit expected values to create red evidence.

- [x] **Step 3: Run the final scoped gate**

Run `pnpm --filter @crypto-force/shared test` and `pnpm --filter @crypto-force/engine test`.
Run `pnpm --filter @crypto-force/shared typecheck` and `pnpm --filter @crypto-force/engine typecheck`.
Run `pnpm exec eslint packages/shared/src/schemas/search.schema.ts packages/shared/src/index.ts packages/shared/test/search.schema.test.ts packages/engine/src/search packages/engine/src/index.ts packages/engine/test/search-space.test.ts packages/engine/test/search-generators.test.ts packages/engine/test/search-integration.test.ts`.
Run `pnpm check:exports`. Expected: only the unchanged export baseline in Global Constraints.
Run `graphify update .`. Expected: exit 0.
Inspect the diff and check zero production changes in existing backtest, evaluator, and ranking modules.
Do not infer worker recovery, API behavior, or performance from these checks.

- [x] **Step 4: Reconcile architecture and review the whole phase**

Update architecture current-state claims to match verified files and commands.
Keep runtime orchestration, snapshots in storage, HTTP/WS, and benchmarks as later-phase boundaries.
Ask the orchestrator to obtain an independent review of all Phase 3 changes.
Resolve all findings. Run changed-file Prettier, both STE linters on changed prose, and `pnpm check:docs`.
Expected: Prettier and STE exit 0. Docs has only the unchanged Global Constraints baseline.

- [x] **Step 5: Write the report file and stop**

Follow the Task protocol with `reports/task-08-verify-search-core.md`.
Map each Phase 3 exit condition to source files and verification evidence.
The orchestrator marks Phase 3 Done only after its independent review and gate verification.
