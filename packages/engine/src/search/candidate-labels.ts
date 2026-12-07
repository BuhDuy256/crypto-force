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
    case 'news_sentiment':
      return `News ${definition.lookbackHours}h ${definition.buyThreshold}/${definition.sellThreshold}`;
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

export function searchCandidateRules(definition: ExecutableStrategyDefinition): string[] {
  const d = definition;
  let signals: string[];

  switch (d.kind) {
    case 'rsi':
      signals = [
        `BUY when RSI(${d.period}) is at or below ${d.oversold}.`,
        `SELL when RSI(${d.period}) is at or above ${d.overbought}.`,
      ];
      break;
    case 'ma_crossover':
      signals = [
        `BUY when ${d.maType.toUpperCase()}(${d.fastPeriod}) ${d.signalMode === 'trend' ? 'is above' : 'crosses above'} ${d.maType.toUpperCase()}(${d.slowPeriod}).`,
        `SELL when ${d.maType.toUpperCase()}(${d.fastPeriod}) ${d.signalMode === 'trend' ? 'is below' : 'crosses below'} ${d.maType.toUpperCase()}(${d.slowPeriod}).`,
      ];
      break;
    case 'bollinger_bands':
      signals = [
        `BUY when close ${d.mode === 'breakout' ? 'is at or above the upper' : 'reaches the lower'} Bollinger band (${d.period}, ${d.stdDevMultiplier}).`,
        `SELL when close ${d.mode === 'breakout' ? 'is at or below the lower' : 'reaches the upper'} Bollinger band (${d.period}, ${d.stdDevMultiplier}).`,
      ];
      break;
    case 'support_resistance':
      signals = [
        `BUY when close ${d.mode === 'breakout' ? 'breaks above resistance' : 'reaches support'} (${d.lookback}, ${d.tolerancePercent}%).`,
        `SELL when close ${d.mode === 'breakout' ? 'breaks below support' : 'reaches resistance'} (${d.lookback}, ${d.tolerancePercent}%).`,
      ];
      break;
    case 'news_sentiment':
      signals = [
        `BUY when ${d.lookbackHours}h news sentiment is at or above ${d.buyThreshold} (min confidence ${d.minConfidence}, min ${d.minArticles} article${d.minArticles === 1 ? '' : 's'}).`,
        `SELL when ${d.lookbackHours}h news sentiment is at or below ${d.sellThreshold} (min confidence ${d.minConfidence}, min ${d.minArticles} article${d.minArticles === 1 ? '' : 's'}).`,
      ];
      break;
    case 'composite':
      signals = [
        d.voteMethod === 'majority'
          ? 'Use majority vote. A tied vote gives no signal.'
          : `Use weighted vote with weights ${d.weights.join(', ')}. A tied vote gives no signal.`,
        ...d.blocks.flatMap((b, i) => searchCandidateRules(b).map((r) => `Block ${i + 1}: ${r}`)),
      ];
      break;
    default:
      throw new Error('This strategy has no Search rules.');
  }

  return [
    ...signals,
    ...(d.kind === 'composite' ? [] : [`SHORT entries: ${d.allowShort ? 'enabled' : 'disabled'}.`]),
    `Stop loss: ${d.stopLossPercent === null ? 'disabled' : `${d.stopLossPercent}%`}.`,
    `Take profit: ${d.takeProfitPercent === null ? 'disabled' : `${d.takeProfitPercent}%`}.`,
  ];
}
