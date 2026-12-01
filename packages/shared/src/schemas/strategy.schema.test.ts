import { describe, expect, it } from 'vitest';
import {
  createStrategyInputSchema,
  renameStrategyInputSchema,
  strategyLibraryItemSchema,
  strategyPreviewRequestSchema,
  updateStrategyInputSchema,
} from './strategy.schema';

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
});
