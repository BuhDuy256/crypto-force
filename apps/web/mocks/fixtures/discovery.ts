import { toCompositeStrategyDefinition } from '@crypto-force/shared';
import { discoveryCandidateSchema } from '../../app/utils/discovery';

export function seedDiscoveryCandidates() {
  return Array.from({ length: 10 }, (_, index) => {
    const blocks =
      index % 2 === 0
        ? (['MA', 'RSI', 'Support / Resistance'] as const)
        : (['MA', 'Bollinger Bands'] as const);

    return discoveryCandidateSchema.parse({
      id: `candidate-${index + 1}`,
      name: index === 0 ? 'MA + RSI + S/R' : `Discovery composite ${index + 1}`,
      returnPct: 24.2 - index * 1.3,
      winRatePct: 52 + index,
      maxDrawdownPct: -(7.1 + index * 0.4),
      score: 84 - index * 2.1,
      trades: index === 1 ? 32 : 81 + index * 4,
      rules: [
        `${blocks.join(', ')} each vote BUY, SELL or HOLD on every candle`,
        'Majority vote decides the signal; ties hold',
      ],
      definition: toCompositeStrategyDefinition({
        blocks: [...blocks],
        voteMethod: 'majority',
        weights: blocks.map(() => 1),
      }),
    });
  });
}
