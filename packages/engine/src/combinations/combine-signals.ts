import type { CompositeStrategyDefinition, EngineCandle, EngineSignal } from '@crypto-force/shared';
import type { StrategyRegistry } from '../strategies/registry';

import type { StrategyExecutionContext } from '../strategies/types';

const WEIGHTED_SIGNAL_THRESHOLD = 0.3;

export function normalizeCompositeWeights(weights: readonly number[]): number[] {
  if (weights.length === 0) {
    throw new RangeError('Composite weights must not be empty.');
  }
  let total = 0;

  for (const weight of weights) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError('Each composite weight must be a finite non-negative number.');
    }
    total += weight;
  }

  if (total <= 0) {
    throw new RangeError('Composite weights total must be greater than zero.');
  }

  return weights.map((weight) => weight / total);
}

export function combineSignalAtBar(
  signals: readonly EngineSignal[],
  voteMethod: 'majority' | 'weighted',
  normalizedWeights?: readonly number[],
): EngineSignal {
  if (signals.length === 0) {
    return 'HOLD';
  }

  if (voteMethod === 'majority') {
    let buyCount = 0;
    let sellCount = 0;
    let holdCount = 0;

    for (const signal of signals) {
      if (signal === 'BUY') {
        buyCount += 1;
      } else if (signal === 'SELL') {
        sellCount += 1;
      } else {
        holdCount += 1;
      }
    }

    const maxCount = Math.max(buyCount, sellCount, holdCount);
    const winners =
      (buyCount === maxCount ? 1 : 0) +
      (sellCount === maxCount ? 1 : 0) +
      (holdCount === maxCount ? 1 : 0);

    // Ties always resolve to HOLD (BT-65).
    if (winners > 1) {
      return 'HOLD';
    }

    if (buyCount === maxCount) {
      return 'BUY';
    }

    if (sellCount === maxCount) {
      return 'SELL';
    }

    return 'HOLD';
  }

  if (!normalizedWeights || normalizedWeights.length !== signals.length) {
    throw new RangeError('Weighted voting requires one normalized weight per signal.');
  }

  let weightedSum = 0;

  for (let i = 0; i < signals.length; i += 1) {
    const signal = signals[i];
    const weight = normalizedWeights[i] ?? 0;
    const numeric = signal === 'BUY' ? 1 : signal === 'SELL' ? -1 : 0;

    weightedSum += weight * numeric;
  }

  if (weightedSum >= WEIGHTED_SIGNAL_THRESHOLD) {
    return 'BUY';
  }

  if (weightedSum <= -WEIGHTED_SIGNAL_THRESHOLD) {
    return 'SELL';
  }

  return 'HOLD';
}

export interface CompositeEvaluationResult {
  signals: EngineSignal[];
  requiredWarmup: number;
  normalizedWeights: number[] | null;
}

export function evaluateCompositeSignals(
  candles: readonly EngineCandle[],
  composite: CompositeStrategyDefinition,
  registry: StrategyRegistry,
  context?: StrategyExecutionContext,
): CompositeEvaluationResult {
  if (composite.blocks.length < 2) {
    throw new RangeError('Composite strategy requires at least two building blocks.');
  }

  if (composite.weights.length !== composite.blocks.length) {
    throw new RangeError('Composite strategy requires one weight per building block.');
  }

  const normalizedWeights =
    composite.voteMethod === 'weighted' ? normalizeCompositeWeights(composite.weights) : null;

  const childSeries: EngineSignal[][] = [];
  let requiredWarmup = 0;

  for (const block of composite.blocks) {
    const plugin = registry.require(block.kind);
    const warmup = plugin.getWarmupBars(block);

    if (warmup > requiredWarmup) {
      requiredWarmup = warmup;
    }
    childSeries.push(plugin.generateSignals(candles, block, context));
  }

  const signals: EngineSignal[] = new Array<EngineSignal>(candles.length).fill('HOLD');
  const barSignals: EngineSignal[] = new Array<EngineSignal>(childSeries.length).fill('HOLD');

  for (let i = requiredWarmup; i < candles.length; i += 1) {
    for (let b = 0; b < childSeries.length; b += 1) {
      barSignals[b] = childSeries[b]?.[i] ?? 'HOLD';
    }
    signals[i] = combineSignalAtBar(
      barSignals,
      composite.voteMethod,
      normalizedWeights ?? undefined,
    );
  }

  return { signals, requiredWarmup, normalizedWeights };
}
