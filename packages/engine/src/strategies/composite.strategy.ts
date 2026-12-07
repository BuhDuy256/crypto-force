import {
  compositeStrategyDefinitionSchema,
  type CompositeStrategyDefinition,
  type EngineSignal,
} from '@crypto-force/shared';
import {
  DEFAULT_WEIGHTED_SIGNAL_THRESHOLD,
  combineSignalAtBar,
  defaultSignalCombinerRegistry,
  evaluateCompositeSignals,
  normalizeCompositeWeights,
  type SignalCombinerRegistry,
} from '../combinations/combine-signals';
import type {
  StrategyExecutionContext,
  StrategyIndicatorValues,
  StrategyOverlaySeries,
  StrategyPlugin,
  StrategyPluginLookup,
  StrategySignalExplanation,
} from './types';

function resolveLookup(
  context: StrategyExecutionContext | undefined,
  fallbackLookup: StrategyPluginLookup | undefined,
): StrategyPluginLookup {
  const lookup = context?.registry ?? fallbackLookup;

  if (!lookup) {
    throw new Error('Composite strategy requires a strategy registry in context.');
  }

  return lookup;
}

export function createCompositeStrategy(
  fallbackLookup?: StrategyPluginLookup,
  combinerRegistry: SignalCombinerRegistry = defaultSignalCombinerRegistry,
): StrategyPlugin<CompositeStrategyDefinition> {
  return {
    kind: 'composite',
    definitionSchema: compositeStrategyDefinitionSchema,
    // Composite always supports LONG on BUY and SHORT on SELL (BT-71).
    defaultAllowShort: true,

    getWarmupBars(definition, context) {
      const lookup = resolveLookup(context, fallbackLookup);
      const childContext: StrategyExecutionContext = { ...context, registry: lookup };
      let maxWarmup = 0;

      for (const block of definition.blocks) {
        const warmup = lookup.require(block.kind).getWarmupBars(block, childContext);

        if (warmup > maxWarmup) {
          maxWarmup = warmup;
        }
      }

      return maxWarmup;
    },

    getRequiredNewsLookbackHours(definition, context) {
      const lookup = resolveLookup(context, fallbackLookup);
      const childContext: StrategyExecutionContext = { ...context, registry: lookup };
      let maxLookback: number | null = null;

      for (const block of definition.blocks) {
        const hours =
          lookup.require(block.kind).getRequiredNewsLookbackHours?.(block, childContext) ?? null;

        if (hours !== null && (maxLookback === null || hours > maxLookback)) {
          maxLookback = hours;
        }
      }

      return maxLookback;
    },

    generateSignals(candles, definition, context) {
      const lookup = resolveLookup(context, fallbackLookup);

      return evaluateCompositeSignals(candles, definition, lookup, context, combinerRegistry)
        .signals;
    },

    getOverlays(candles, definition, context) {
      const lookup = resolveLookup(context, fallbackLookup);
      const childContext: StrategyExecutionContext = { ...context, registry: lookup };
      const byId = new Map<string, StrategyOverlaySeries>();

      for (const block of definition.blocks) {
        const overlays = lookup.require(block.kind).getOverlays?.(candles, block, childContext);

        if (!overlays) continue;

        for (const series of overlays) {
          if (!byId.has(series.id)) {
            byId.set(series.id, series);
          }
        }
      }

      return [...byId.values()];
    },

    explainSignals(candles, definition, context) {
      const lookup = resolveLookup(context, fallbackLookup);
      const childContext: StrategyExecutionContext = { ...context, registry: lookup };
      const normalizedWeights =
        definition.voteMethod === 'weighted' ? normalizeCompositeWeights(definition.weights) : null;
      const threshold = definition.weightedThreshold ?? DEFAULT_WEIGHTED_SIGNAL_THRESHOLD;
      const childSeries = definition.blocks.map((block) =>
        lookup.require(block.kind).generateSignals(candles, block, childContext),
      );
      const requiredWarmup = this.getWarmupBars(definition, childContext);
      const explanations: (StrategySignalExplanation | null)[] =
        new Array<StrategySignalExplanation | null>(candles.length).fill(null);

      for (let i = requiredWarmup; i < candles.length; i += 1) {
        const barSignals: EngineSignal[] = childSeries.map((series) => series[i] ?? 'HOLD');
        const combined = combineSignalAtBar(
          barSignals,
          definition.voteMethod,
          normalizedWeights ?? undefined,
          definition.weightedThreshold,
          combinerRegistry,
        );

        if (combined === 'HOLD') continue;

        const votes: Record<string, number | string | null> = {};

        for (let b = 0; b < definition.blocks.length; b += 1) {
          const block = definition.blocks[b];

          if (block) {
            votes[`block_${b + 1}_${block.kind}`] = barSignals[b] ?? 'HOLD';
          }
        }

        if (normalizedWeights) {
          let weightedScore = 0;

          for (let b = 0; b < barSignals.length; b += 1) {
            const numeric = barSignals[b] === 'BUY' ? 1 : barSignals[b] === 'SELL' ? -1 : 0;

            weightedScore += (normalizedWeights[b] ?? 0) * numeric;
          }
          votes.weightedScore = Number(weightedScore.toFixed(4));
          votes.threshold = threshold;
        }

        const indicators: StrategyIndicatorValues = votes;
        const summary = definition.blocks
          .map((block, idx) => `${block.kind}:${barSignals[idx] ?? 'HOLD'}`)
          .join(', ');

        explanations[i] = {
          signal: combined,
          reason: `Composite (${definition.voteMethod}) => ${combined} [${summary}]`,
          indicators,
        };
      }

      return explanations;
    },
  };
}
