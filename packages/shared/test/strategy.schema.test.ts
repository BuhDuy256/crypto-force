/**
 * Verifies shared Strategy Engine and Strategy Library Zod contracts for preview requests,
 * preview responses, library items, and create/update/rename inputs.
 * Environment: pure Vitest unit test with no external dependencies.
 * Run: `pnpm --filter @crypto-force/shared test`
 * Expected results: derived from docs/UCs/strategy-engine.md (SE-01, SE-02, SE-05, SE-07,
 * SE-35, SE-39, SE-41, SE-42, SE-94) and ADR-021.
 */
import { describe, expect, it } from 'vitest';
import {
  createStrategyInputSchema,
  renameStrategyInputSchema,
  strategyLibraryItemSchema,
  strategyPreviewRequestSchema,
  strategyPreviewResponseSchema,
  updateStrategyInputSchema,
} from '../src/schemas/strategy.schema';

describe('strategy schemas', () => {
  it('accepts a valid prompt preview request and rejects blank or overlong prompts', () => {
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'prompt',
        prompt: 'Go LONG when RSI is below 30. Stop loss 2%, take profit 4%.',
      }).success,
    ).toBe(true);
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'prompt',
        prompt: '   ',
      }).success,
    ).toBe(false);
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'prompt',
        prompt: 'a'.repeat(1001),
      }).success,
    ).toBe(false);
  });

  it('accepts a valid http or https strategy URL and rejects non-URL input', () => {
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'url',
        url: 'https://www.tradingview.com/script/abc123/',
      }).success,
    ).toBe(true);
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'url',
        url: 'ftp://example.com/strategy',
      }).success,
    ).toBe(false);
    expect(
      strategyPreviewRequestSchema.safeParse({
        inputMode: 'url',
        url: 'not-a-link',
      }).success,
    ).toBe(false);
  });

  it('validates strategy name length up to 60 characters on create and rename', () => {
    const base = {
      name: 'RSI_BB_LB_LONG_SL2_TP4',
      inputMode: 'prompt' as const,
      prompt: 'When RSI < 30 go LONG.',
      url: null,
      tags: ['RSI', 'Long'],
      includeShortExample: true,
      rules: ['LONG when RSI(14) is below 30'],
    };

    expect(createStrategyInputSchema.safeParse(base).success).toBe(true);
    expect(createStrategyInputSchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
    expect(createStrategyInputSchema.safeParse({ ...base, name: 'x'.repeat(61) }).success).toBe(
      false,
    );
    expect(renameStrategyInputSchema.safeParse({ name: 'x'.repeat(60) }).success).toBe(true);
    expect(renameStrategyInputSchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
  });

  const baseItem = {
    id: 'st-1',
    kind: 'strategy' as const,
    name: 'RSI_BB_LB_LONG_SL2_TP4',
    source: 'Written by you' as const,
    inputMode: 'prompt' as const,
    prompt: 'When RSI < 30 go LONG.',
    url: null,
    tags: ['RSI'],
    version: '1.0.0',
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    rules: ['LONG when RSI(14) is below 30'],
    blocks: null,
    voteMethod: null,
    weights: null,
    lastRunSummary: null,
  };

  it('enforces a cap of 5 tags and 24 characters per tag', () => {
    expect(
      strategyLibraryItemSchema.safeParse({
        ...baseItem,
        tags: ['one', 'two', 'three', 'four', 'five'],
      }).success,
    ).toBe(true);
    expect(
      strategyLibraryItemSchema.safeParse({
        ...baseItem,
        tags: ['one', 'two', 'three', 'four', 'five', 'six'],
      }).success,
    ).toBe(false);
    expect(
      strategyLibraryItemSchema.safeParse({ ...baseItem, tags: ['x'.repeat(24)] }).success,
    ).toBe(true);
    expect(
      strategyLibraryItemSchema.safeParse({ ...baseItem, tags: ['x'.repeat(25)] }).success,
    ).toBe(false);
  });

  const createInput = {
    name: 'RSI_BB_LB_LONG_SL2_TP4',
    inputMode: 'prompt' as const,
    prompt: 'When RSI < 30 go LONG.',
    url: null,
    tags: ['RSI'],
    includeShortExample: true,
    rules: ['LONG when RSI(14) is below 30'],
  };

  const executableDefinition = {
    kind: 'ma_crossover' as const,
    maType: 'sma' as const,
    fastPeriod: 20,
    slowPeriod: 50,
    signalMode: 'trend' as const,
    allowShort: true,
    stopLossPercent: null,
    takeProfitPercent: null,
  };

  it('accepts an optional executable definition on create and update', () => {
    expect(
      createStrategyInputSchema.safeParse({ ...createInput, executableDefinition }).success,
    ).toBe(true);
    expect(
      updateStrategyInputSchema.safeParse({ ...createInput, executableDefinition: null }).success,
    ).toBe(true);
    expect(
      createStrategyInputSchema.safeParse({
        ...createInput,
        executableDefinition: { ...executableDefinition, fastPeriod: 60 },
      }).success,
    ).toBe(false);
  });

  it('validates revision, signal source, and the optional expected revision on edits', () => {
    expect(
      strategyLibraryItemSchema.safeParse({ ...baseItem, revision: 2, isSignalSource: true })
        .success,
    ).toBe(true);
    expect(strategyLibraryItemSchema.safeParse({ ...baseItem, revision: 0 }).success).toBe(false);
    expect(strategyLibraryItemSchema.safeParse({ ...baseItem, revision: 1.5 }).success).toBe(false);

    expect(updateStrategyInputSchema.safeParse(createInput).success).toBe(true);
    expect(
      updateStrategyInputSchema.safeParse({ ...createInput, expectedRevision: 2 }).success,
    ).toBe(true);
    expect(
      updateStrategyInputSchema.safeParse({ ...createInput, expectedRevision: 0 }).success,
    ).toBe(false);
    expect(
      updateStrategyInputSchema.safeParse({ ...createInput, expectedRevision: 1.5 }).success,
    ).toBe(false);
    expect(renameStrategyInputSchema.safeParse({ name: 'RSI', expectedRevision: 3 }).success).toBe(
      true,
    );
    expect(renameStrategyInputSchema.safeParse({ name: 'RSI', expectedRevision: -1 }).success).toBe(
      false,
    );
  });

  const basePreview = {
    inputMode: 'prompt' as const,
    source: 'Written by you' as const,
    rules: ['LONG when RSI(14) < 30', 'Exit when RSI(14) > 60'],
    longRules: ['LONG when RSI(14) < 30'],
    hasShortExample: false,
    shortRuleText: '',
    exitSummary: 'Exit when RSI(14) > 60',
    riskSummary: 'No stop loss or take profit.',
    assumedTimeframe: '4h',
    assumedPairs: 'All USDT spot pairs',
    timeframeAssumed: false,
    pairsAssumed: true,
    assumptions: ['Pairs assumed to be all USDT spot pairs.'],
    notConverted: ['MACD'],
    canSave: true,
    definitionJson: '{"kind":"rule_set"}',
    checks: [{ title: 'Entry rule', detail: 'Found LONG entry rule.', passed: true }],
    suggestedName: 'RSI_LONG_EXIT60',
    suggestedTags: ['RSI', 'Long'],
  };

  it('accepts AI preview responses with optional metadata and empty shortRuleText when no short rule exists', () => {
    expect(strategyPreviewResponseSchema.safeParse(basePreview).success).toBe(true);
  });

  it('allows empty rules only when canSave is false and rejects blank shortRuleText when hasShortExample is true', () => {
    expect(
      strategyPreviewResponseSchema.safeParse({
        ...basePreview,
        rules: [],
        canSave: false,
      }).success,
    ).toBe(true);

    expect(
      strategyPreviewResponseSchema.safeParse({
        ...basePreview,
        rules: [],
        canSave: true,
      }).success,
    ).toBe(false);

    const { canSave: _omitted, ...legacyPreview } = basePreview;

    expect(
      strategyPreviewResponseSchema.safeParse({
        ...legacyPreview,
        rules: [],
      }).success,
    ).toBe(false);

    expect(
      strategyPreviewResponseSchema.safeParse({
        ...basePreview,
        hasShortExample: true,
        shortRuleText: 'SHORT when RSI(14) > 70',
      }).success,
    ).toBe(true);

    expect(
      strategyPreviewResponseSchema.safeParse({
        ...basePreview,
        hasShortExample: true,
        shortRuleText: '   ',
      }).success,
    ).toBe(false);

    expect(
      strategyLibraryItemSchema.safeParse({
        ...baseItem,
        rules: [],
      }).success,
    ).toBe(false);

    expect(
      createStrategyInputSchema.safeParse({
        ...createInput,
        rules: [],
      }).success,
    ).toBe(false);
  });
});
