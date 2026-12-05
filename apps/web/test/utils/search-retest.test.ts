/**
 * Faults changed copied settings and bypassed route validation.
 * Checks Search behavior with isolated in-memory fixtures.
 * Run the Web test command with this file path.
 * Expected results follow the Discovery task contract.
 */
import type { SearchRetestResponse } from '@crypto-force/shared';
import { expect, it } from 'vitest';
import { toSearchRetestDraft, readSearchRetestDraft } from '../../app/utils/search-retest';
const source: SearchRetestResponse = {
  sourceSessionId: '00000000-0000-4000-8000-000000000001',
  sourceCandidateId: '00000000-0000-4000-8000-000000000004',
  strategyName: 'RSI 14',
  rules: ['BUY when RSI(14) is at or below 30.', 'SELL when RSI(14) is at or above 70.'],
  libraryMatch: null,
  definition: {
    kind: 'rsi',
    period: 14,
    oversold: 30,
    overbought: 70,
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  },
  evaluation: {
    pair: 'BTCUSDT',
    timeframe: '1h',
    from: '2026-01-01',
    to: '2026-01-02',
    capitalUsd: 10000,
    feePercent: 0.1,
    slippageBps: 5,
  },
  versions: {
    generatorId: 'random',
    generatorVersion: '1.0.0',
    engineVersion: '1.1.0',
    buildDigest: 'b'.repeat(64),
    scoreVersion: 'sha256:' + 'b'.repeat(64),
    strategyVersions: { rsi: 'sha256:' + 'b'.repeat(64) },
  },
  candleDigest: 'a'.repeat(64),
  warningCode: 'SEARCH_RANGE_OVERLAP',
};

it('copies every source setting and keeps an unsaved draft', () => {
  const d = toSearchRetestDraft(source);

  expect(d).toEqual({
    sourceSessionId: source.sourceSessionId,
    sourceCandidateId: source.sourceCandidateId,
    warningCode: 'SEARCH_RANGE_OVERLAP',
    strategyName: 'RSI 14',
    strategyId: null,
    strategyVersion: null,
    unsavedDefinition: source.definition,
    unsavedRules: source.rules,
    evaluation: source.evaluation,
    versions: source.versions,
    candleDigest: source.candleDigest,
  });
  expect(readSearchRetestDraft(d)).toMatchObject({
    strategyName: 'RSI 14',
    strategyId: null,
    strategyVersion: null,
    warningCode: 'SEARCH_RANGE_OVERLAP',
    evaluation: source.evaluation,
    unsavedDefinition: source.definition,
    unsavedRules: source.rules,
  });
});
it('keeps the semver match and detaches the definition and rules', () => {
  const input = structuredClone(source);

  input.libraryMatch = { strategyId: '00000000-0000-4000-8000-000000000005', version: '1.0.2' };
  const d = toSearchRetestDraft(input);

  expect(d.strategyVersion).toBe('1.0.2');
  expect(d.strategyId).toBe(input.libraryMatch.strategyId);
  input.rules.push('Changed.');
  expect(d.unsavedRules).toEqual(source.rules);
  expect(d.unsavedDefinition).not.toBe(input.definition);
});
it('rejects an incomplete or forged route state', () => {
  expect(readSearchRetestDraft({ strategyName: 'RSI 14' })).toBeNull();
  expect(
    readSearchRetestDraft({ ...toSearchRetestDraft(source), evaluation: { pair: 'FOREIGN' } }),
  ).toBeNull();
});
