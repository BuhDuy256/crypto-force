import { executableStrategyDefinitionSchema } from '@crypto-force/shared';
import { z } from 'zod';

const limit = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

export const discoveryConfigSchema = z
  .object({
    method: z.enum(['random', 'domain', 'genetic']),
    candidates: limit(10, 10000),
    minutes: limit(1, 1440),
    stagnant: limit(1, 500),
  })
  .refine((value) => [value.candidates, value.minutes, value.stagnant].some((v) => v !== null), {
    message: 'Turn on at least one stop condition so the search can end on its own.',
    path: ['candidates'],
  });

export const discoveryCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  returnPct: z.number(),
  winRatePct: z.number(),
  maxDrawdownPct: z.number(),
  score: z.number(),
  trades: z.number().int(),
  rules: z.array(z.string()),
  definition: executableStrategyDefinitionSchema,
});
export const discoverySessionSchema = z.object({
  status: z.enum(['idle', 'running', 'paused', 'completed', 'stopped', 'failed']),
  config: discoveryConfigSchema,
  evaluated: z.number(),
  rounds: z.number(),
  minutes: z.number(),
  stagnant: z.number(),
  reason: z.string().nullable(),
  best: discoveryCandidateSchema.nullable(),
});
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;
export type DiscoveryCandidate = z.infer<typeof discoveryCandidateSchema>;
export type DiscoverySession = z.infer<typeof discoverySessionSchema>;
