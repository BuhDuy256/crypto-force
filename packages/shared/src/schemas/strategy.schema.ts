import { z } from 'zod';
import { backtestRunSchema } from './backtest.schema';
import { executableStrategyDefinitionSchema } from './engine.schema';

export const strategyKindSchema = z.enum(['strategy', 'composite']);
export const strategyInputModeSchema = z.enum(['prompt', 'url']);
export const strategySourceSchema = z.enum([
  'Written by you',
  'Imported from a link',
  'Built in Discovery',
]);

/** SE-94: at most 5 tags, each at most 24 characters. */
export const strategyTagsSchema = z.array(z.string().trim().min(1).max(24)).max(5);

export const strategyValidationCheckSchema = z.strictObject({
  title: z.string().min(1),
  detail: z.string().min(1),
  passed: z.boolean(),
});

export const strategyPreviewRequestSchema = z.discriminatedUnion('inputMode', [
  z.strictObject({
    inputMode: z.literal('prompt'),
    prompt: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({
    inputMode: z.literal('url'),
    url: z.string().regex(/^https?:\/\/[^\s/]+\.[^\s/]+/),
  }),
]);

export const strategyPreviewResponseSchema = z
  .strictObject({
    inputMode: strategyInputModeSchema,
    source: strategySourceSchema,
    rules: z.array(z.string().min(1)),
    longRules: z.array(z.string().min(1)).optional(),
    hasShortExample: z.boolean(),
    shortRuleText: z.string(),
    exitSummary: z.string().min(1).nullable().optional(),
    riskSummary: z.string().min(1),
    assumedTimeframe: z.string().min(1),
    assumedPairs: z.string().min(1),
    timeframeAssumed: z.boolean().optional(),
    pairsAssumed: z.boolean().optional(),
    assumptions: z.array(z.string().min(1)),
    notConverted: z.array(z.string().min(1)).optional(),
    canSave: z.boolean().optional(),
    definitionJson: z.string().min(2),
    checks: z.array(strategyValidationCheckSchema).min(1),
    suggestedName: z.string().trim().min(1).max(60),
    suggestedTags: strategyTagsSchema,
  })
  .refine((value) => value.canSave === false || value.rules.length > 0, {
    path: ['rules'],
    message: 'Saveable previews require at least one rule.',
  })
  .refine((value) => !value.hasShortExample || value.shortRuleText.trim().length > 0, {
    path: ['shortRuleText'],
    message: 'Short previews require a non-empty short rule.',
  });

export const strategyLibraryItemSchema = z.strictObject({
  id: z.string().min(1),
  kind: strategyKindSchema,
  name: z.string().trim().min(1).max(60),
  source: strategySourceSchema,
  inputMode: strategyInputModeSchema.nullable(),
  prompt: z.string().nullable(),
  url: z.string().nullable(),
  tags: strategyTagsSchema,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  revision: z.number().int().positive().optional(),
  isSignalSource: z.boolean().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  rules: z.array(z.string().min(1)).min(1),
  blocks: z.array(z.string().min(1)).nullable(),
  voteMethod: z.enum(['majority', 'weighted']).nullable(),
  weights: z.array(z.number().nonnegative()).nullable(),
  lastRunSummary: z.string().nullable(),
  executableDefinition: executableStrategyDefinitionSchema.nullable().optional(),
});

const strategyInputShape = {
  name: z.string().trim().min(1).max(60),
  inputMode: strategyInputModeSchema,
  prompt: z.string().nullable(),
  url: z.string().nullable(),
  tags: strategyTagsSchema,
  includeShortExample: z.boolean(),
  rules: z.array(z.string().min(1)).min(1),
  executableDefinition: executableStrategyDefinitionSchema.nullable().optional(),
};

const expectedRevisionSchema = z.number().int().positive().optional();

export const createStrategyInputSchema = z.strictObject(strategyInputShape);
export const updateStrategyInputSchema = z.strictObject({
  ...strategyInputShape,
  expectedRevision: expectedRevisionSchema,
});

export const renameStrategyInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  expectedRevision: expectedRevisionSchema,
});

export const strategyListResponseSchema = z.strictObject({
  items: z.array(strategyLibraryItemSchema),
  totalCount: z.number().int().nonnegative(),
});

export const deleteStrategyResponseSchema = z.strictObject({
  deletedId: z.string().min(1),
  undoExpiresAt: z.string().min(1),
});

export const strategyDetailResponseSchema = strategyLibraryItemSchema.extend({
  recentRuns: z.array(backtestRunSchema),
});

export type StrategyKind = z.infer<typeof strategyKindSchema>;
export type StrategyInputMode = z.infer<typeof strategyInputModeSchema>;
export type StrategySource = z.infer<typeof strategySourceSchema>;
export type StrategyValidationCheck = z.infer<typeof strategyValidationCheckSchema>;
export type StrategyPreviewRequest = z.infer<typeof strategyPreviewRequestSchema>;
export type StrategyPreviewResponse = z.infer<typeof strategyPreviewResponseSchema>;
export type StrategyLibraryItem = z.infer<typeof strategyLibraryItemSchema>;
export type StrategyListResponse = z.infer<typeof strategyListResponseSchema>;
export type DeleteStrategyResponse = z.infer<typeof deleteStrategyResponseSchema>;
export type StrategyDetailResponse = z.infer<typeof strategyDetailResponseSchema>;
export type CreateStrategyInput = z.infer<typeof createStrategyInputSchema>;
export type UpdateStrategyInput = z.infer<typeof updateStrategyInputSchema>;
export type RenameStrategyInput = z.infer<typeof renameStrategyInputSchema>;
