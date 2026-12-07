import { z } from 'zod';
import {
  executableStrategyDefinitionSchema,
  searchEvaluationContextSchema,
  searchVersionsSchema,
  strategyLibraryItemSchema,
  type SearchRetestResponse,
} from '@crypto-force/shared';
const searchRetestDraftSchema = z.strictObject({
  sourceSessionId: z.uuid(),
  sourceCandidateId: z.uuid(),
  warningCode: z.literal('SEARCH_RANGE_OVERLAP'),
  strategyName: z.string().min(1),
  strategyId: z.uuid().nullable(),
  strategyVersion: strategyLibraryItemSchema.shape.version.nullable(),
  unsavedDefinition: executableStrategyDefinitionSchema,
  unsavedRules: z.array(z.string().min(1)),
  evaluation: searchEvaluationContextSchema,
  versions: searchVersionsSchema,
  candleDigest: z.string().min(1),
});

export type SearchRetestDraft = z.infer<typeof searchRetestDraftSchema>;
export function toSearchRetestDraft(response: SearchRetestResponse): SearchRetestDraft {
  return searchRetestDraftSchema.parse({
    sourceSessionId: response.sourceSessionId,
    sourceCandidateId: response.sourceCandidateId,
    warningCode: response.warningCode,
    strategyName: response.strategyName,
    strategyId: response.libraryMatch?.strategyId ?? null,
    strategyVersion: response.libraryMatch?.version ?? null,
    unsavedDefinition: response.definition,
    unsavedRules: response.rules,
    evaluation: response.evaluation,
    versions: response.versions,
    candleDigest: response.candleDigest,
  });
}
export function readSearchRetestDraft(value: unknown): SearchRetestDraft | null {
  const result = searchRetestDraftSchema.safeParse(value);

  return result.success ? result.data : null;
}
