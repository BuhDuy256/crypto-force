/**
 * Checks the Search candidate display name for every searchable strategy kind.
 * Runs in Vitest without I/O, mocks, a database, or real time. Inputs are literal definitions.
 * Run: pnpm --filter @crypto-force/engine test -- test/search-candidate-labels.test.ts
 * Source: docs/build/feat/discovery/implementation/plan/phase-5-wave-2-design.md, Candidate labels.
 */
import type {
  BollingerBandsStrategyDefinition,
  CompositeStrategyDefinition,
  MaCrossoverStrategyDefinition,
  MacdStrategyDefinition,
  RsiStrategyDefinition,
  SupportResistanceStrategyDefinition,
} from '@crypto-force/shared';
import { describe, expect, it } from 'vitest';
import { searchCandidateName } from '../src/index';

const risk = { allowShort: true, stopLossPercent: null, takeProfitPercent: null };

const ma: MaCrossoverStrategyDefinition = {
  kind: 'ma_crossover',
  maType: 'ema',
  fastPeriod: 5,
  slowPeriod: 15,
  signalMode: 'crossover',
  ...risk,
};
const rsi: RsiStrategyDefinition = {
  kind: 'rsi',
  period: 14,
  oversold: 30,
  overbought: 70,
  ...risk,
};
const bollinger: BollingerBandsStrategyDefinition = {
  kind: 'bollinger_bands',
  period: 20,
  stdDevMultiplier: 2,
  mode: 'reversion',
  ...risk,
};
const supportResistance: SupportResistanceStrategyDefinition = {
  kind: 'support_resistance',
  lookback: 50,
  tolerancePercent: 0.5,
  mode: 'breakout',
  ...risk,
};

describe('Search candidate names', () => {
  it('names a single strategy from its parameters', () => {
    expect(searchCandidateName(rsi)).toBe('RSI 14 30/70');
    expect(searchCandidateName(ma)).toBe('MA EMA 5/15 crossover');
    expect(searchCandidateName(bollinger)).toBe('Bollinger 20 x2 reversion');
    expect(searchCandidateName(supportResistance)).toBe('S/R 50 0.5% breakout');
  });

  it('names a composite from the vote method and its blocks', () => {
    const weighted: CompositeStrategyDefinition = {
      kind: 'composite',
      voteMethod: 'weighted',
      blocks: [rsi, ma],
      weights: [60, 40],
      stopLossPercent: null,
      takeProfitPercent: null,
    };

    expect(searchCandidateName(weighted)).toBe(
      'Weighted vote: RSI 14 30/70 + MA EMA 5/15 crossover',
    );
    expect(searchCandidateName({ ...weighted, voteMethod: 'majority' })).toBe(
      'Majority vote: RSI 14 30/70 + MA EMA 5/15 crossover',
    );
  });

  it('rejects a strategy kind outside the search space', () => {
    const macd: MacdStrategyDefinition = {
      kind: 'macd',
      fastPeriod: 12,
      slowPeriod: 26,
      signalPeriod: 9,
      signalMode: 'crossover',
      ...risk,
    };

    expect(() => searchCandidateName(macd)).toThrow('macd');
  });
});
