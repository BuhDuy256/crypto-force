import type { ExecutableStrategyDefinition } from '@crypto-force/shared';
// These pure tests check Search rule text for the five supported strategy kinds.
// No database, network, clock, or fake is used. Expected values follow the engine signal rules.
// Run: pnpm --filter @crypto-force/engine test -- test/candidate-labels.test.ts.
// The extra-rules fault adds an incorrect rule and makes these assertions fail.
import { expect, it } from 'vitest';
import { searchCandidateRules } from '../src/search/candidate-labels';
it('describes RSI threshold signals and risk', () => {
  expect(
    searchCandidateRules({
      kind: 'rsi',
      period: 14,
      oversold: 30,
      overbought: 70,
      allowShort: true,
      stopLossPercent: 2,
      takeProfitPercent: 5,
    }),
  ).toEqual([
    'BUY when RSI(14) is at or below 30.',
    'SELL when RSI(14) is at or above 70.',
    'SHORT entries: enabled.',
    'Stop loss: 2%.',
    'Take profit: 5%.',
  ]);
});

it('describes MA, Bollinger, support/resistance, and composite votes', () => {
  const risk = { allowShort: false, stopLossPercent: null, takeProfitPercent: null };
  const ma = {
    kind: 'ma_crossover' as const,
    maType: 'ema' as const,
    fastPeriod: 5,
    slowPeriod: 20,
    signalMode: 'crossover' as const,
    ...risk,
  };
  const rsi = { kind: 'rsi' as const, period: 14, oversold: 30, overbought: 70, ...risk };

  expect(searchCandidateRules(ma)).toEqual([
    'BUY when EMA(5) crosses above EMA(20).',
    'SELL when EMA(5) crosses below EMA(20).',
    'SHORT entries: disabled.',
    'Stop loss: disabled.',
    'Take profit: disabled.',
  ]);
  expect(
    searchCandidateRules({
      kind: 'bollinger_bands',
      period: 20,
      stdDevMultiplier: 2,
      mode: 'breakout',
      ...risk,
    }),
  ).toEqual([
    'BUY when close is at or above the upper Bollinger band (20, 2).',
    'SELL when close is at or below the lower Bollinger band (20, 2).',
    'SHORT entries: disabled.',
    'Stop loss: disabled.',
    'Take profit: disabled.',
  ]);
  expect(
    searchCandidateRules({
      kind: 'support_resistance',
      lookback: 20,
      tolerancePercent: 1,
      mode: 'reversion',
      ...risk,
    }),
  ).toEqual([
    'BUY when close reaches support (20, 1%).',
    'SELL when close reaches resistance (20, 1%).',
    'SHORT entries: disabled.',
    'Stop loss: disabled.',
    'Take profit: disabled.',
  ]);
  const composite: ExecutableStrategyDefinition = {
    kind: 'composite',
    voteMethod: 'weighted',
    blocks: [ma, rsi],
    weights: [2, 1],
    stopLossPercent: 2,
    takeProfitPercent: 5,
  };

  expect(searchCandidateRules(composite)).toContain(
    'Use weighted vote with weights 2, 1. A tied vote gives no signal.',
  );
  expect(searchCandidateRules(composite)).toContain(
    'Block 1: BUY when EMA(5) crosses above EMA(20).',
  );
  expect(searchCandidateRules(composite)).toContain(
    'Block 2: SELL when RSI(14) is at or above 70.',
  );
  expect(searchCandidateRules(composite)).toContain('Stop loss: 2%.');
  expect(searchCandidateRules(composite)).toContain('Take profit: 5%.');
});
