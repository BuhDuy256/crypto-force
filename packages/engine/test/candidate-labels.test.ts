// Search contracts use real Auth, PostgreSQL, HTTP, and the built artifact.
// Only the event bus is injected. Expected results: Discovery API and Security contracts.
// Run this file separately with the API test command in its task report.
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
