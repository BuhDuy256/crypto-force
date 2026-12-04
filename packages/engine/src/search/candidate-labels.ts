import type { ExecutableStrategyDefinition } from '@crypto-force/shared';

const COMPOSITE_PREFIX = {
  majority: 'Majority vote: ',
  weighted: 'Weighted vote: ',
} as const;

function blockName(definition: ExecutableStrategyDefinition): string {
  switch (definition.kind) {
    case 'ma_crossover':
      return `MA ${definition.maType.toUpperCase()} ${definition.fastPeriod}/${definition.slowPeriod} ${definition.signalMode}`;
    case 'rsi':
      return `RSI ${definition.period} ${definition.oversold}/${definition.overbought}`;
    case 'bollinger_bands':
      return `Bollinger ${definition.period} x${definition.stdDevMultiplier} ${definition.mode}`;
    case 'support_resistance':
      return `S/R ${definition.lookback} ${definition.tolerancePercent}% ${definition.mode}`;
    default:
      throw new Error(`Strategy kind ${definition.kind} has no Search candidate label.`);
  }
}

/** Short display name for a Search candidate. Supports the five searchable strategy kinds. */
export function searchCandidateName(definition: ExecutableStrategyDefinition): string {
  if (definition.kind === 'composite') {
    return (
      COMPOSITE_PREFIX[definition.voteMethod] +
      definition.blocks.map((block) => blockName(block)).join(' + ')
    );
  }
  return blockName(definition);
}
