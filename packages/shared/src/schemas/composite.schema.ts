import { z } from 'zod';

const compositeBlockSchema = z.enum(['MA', 'RSI', 'Bollinger Bands', 'Support / Resistance']);
const compositeVoteMethodSchema = z.enum(['majority', 'weighted']);

export const compositeInputSchema = z
  .strictObject({
    blocks: z.array(compositeBlockSchema).min(2).max(4),
    voteMethod: compositeVoteMethodSchema,
    weights: z.array(z.number().min(0).max(1)).min(2).max(4),
  })
  .superRefine((input, context) => {
    if (new Set(input.blocks).size !== input.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['blocks'],
        message: 'Choose each building block once.',
      });
    }
    if (input.weights.length !== input.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Give each building block one weight.',
      });
    }
    const total = input.weights.reduce((sum, weight) => sum + weight, 0);
    if (input.voteMethod === 'weighted' && total <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Weighted vote needs a weight above zero.',
      });
    }
  });

export type CompositeInput = z.infer<typeof compositeInputSchema>;
