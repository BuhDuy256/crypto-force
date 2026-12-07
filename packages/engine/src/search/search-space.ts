import {
  searchMethodSchema,
  searchSpaceSchema,
  singleStrategyDefinitionSchema,
} from '@crypto-force/shared';
import type {
  ExecutableStrategyDefinition,
  SearchMethod,
  SearchSpaceInput,
  SingleStrategyDefinition,
} from '@crypto-force/shared';
import { defaultStrategyRegistry } from '../strategies/registry';
import type { StrategyRegistry } from '../strategies/registry';
import type { SearchSpace } from './types';

type BlockGrid = SearchSpaceInput['blocks'][number];

interface BlockVariants {
  kind: BlockGrid['kind'];
  variants: SingleStrategyDefinition[];
  rawSize: bigint;
}

interface Segment {
  blocks: BlockVariants[];
  voteMethod: 'majority' | 'weighted' | null;
  weights: number[][];
  size: bigint;
}

function parameterAxes(block: BlockGrid): [string, readonly (number | string)[]][] {
  switch (block.kind) {
    case 'ma_crossover':
      return [
        ['fastPeriod', block.parameters.fastPeriod],
        ['slowPeriod', block.parameters.slowPeriod],
        ['maType', block.parameters.maType],
        ['signalMode', block.parameters.signalMode],
      ];
    case 'rsi':
      return [
        ['period', block.parameters.period],
        ['oversold', block.parameters.oversold],
        ['overbought', block.parameters.overbought],
      ];
    case 'bollinger_bands':
      return [
        ['period', block.parameters.period],
        ['stdDevMultiplier', block.parameters.stdDevMultiplier],
        ['mode', block.parameters.mode],
      ];
    case 'support_resistance':
      return [
        ['lookback', block.parameters.lookback],
        ['tolerancePercent', block.parameters.tolerancePercent],
        ['mode', block.parameters.mode],
      ];
    case 'news_sentiment':
      return [
        ['lookbackHours', block.parameters.lookbackHours],
        ['buyThreshold', block.parameters.buyThreshold],
        ['sellThreshold', block.parameters.sellThreshold],
        ['minConfidence', block.parameters.minConfidence],
        ['minArticles', block.parameters.minArticles],
      ];
  }
}

function enumerateBlock(block: BlockGrid, risk: SearchSpaceInput['risk']): BlockVariants {
  const axes = parameterAxes(block);
  const rawSize = axes.reduce((size, [, values]) => size * BigInt(values.length), 1n);
  const variants: SingleStrategyDefinition[] = [];

  function visit(axis: number, parameters: Record<string, number | string>): void {
    const entry = axes[axis];

    if (!entry) {
      const result = singleStrategyDefinitionSchema.safeParse({
        kind: block.kind,
        ...parameters,
        ...risk,
      });

      if (result.success) variants.push(result.data);

      return;
    }
    const [name, values] = entry;

    for (const value of values) visit(axis + 1, { ...parameters, [name]: value });
  }

  visit(0, {});

  return { kind: block.kind, variants, rawSize };
}

function weightVectors(length: number): number[][] {
  const result: number[][] = [];

  function compose(prefix: number[], remaining: number): void {
    if (prefix.length === length - 1) {
      result.push([...prefix, remaining].map((value) => value / 10));

      return;
    }
    const slots = length - prefix.length - 1;

    for (let value = 1; value <= remaining - slots; value += 1) {
      compose([...prefix, value], remaining - value);
    }
  }

  compose([], 10);

  return result;
}

function hasDomainGroups(blocks: readonly { kind: string }[]): boolean {
  const kinds = new Set(blocks.map((block) => block.kind));

  return (
    kinds.has('ma_crossover') &&
    kinds.has('rsi') &&
    (kinds.has('bollinger_bands') || kinds.has('support_resistance'))
  );
}

export function createSearchSpace(
  input: SearchSpaceInput,
  method: SearchMethod,
  registry: StrategyRegistry = defaultStrategyRegistry,
): SearchSpace {
  const parsedMethod = searchMethodSchema.parse(method);
  const parsed = searchSpaceSchema.parse(input);

  if (parsedMethod === 'domain_guided' && !hasDomainGroups(parsed.blocks)) {
    throw new RangeError(
      'Domain-guided Search requires MA, RSI, and Bollinger or support/resistance.',
    );
  }
  const blocks = parsed.blocks
    .sort((left, right) => (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0))
    .map((block) => enumerateBlock(block, parsed.risk));
  const segments: Segment[] = [];
  let size = 0n;
  let rawSize = 0n;
  let requiredWarmupBars = 0;
  const eligibleBlocks = new Set<BlockVariants>();

  for (let mask = 1; mask < 2 ** blocks.length; mask += 1) {
    const subset = blocks.filter((_, index) => (mask & (1 << index)) !== 0);

    if (parsedMethod === 'domain_guided' && !hasDomainGroups(subset)) continue;
    const votes = subset.length === 1 ? [null] : parsed.voteMethods;

    for (const voteMethod of votes) {
      const weights =
        voteMethod === 'weighted' ? weightVectors(subset.length) : [subset.map(() => 1)];
      const factor = BigInt(weights.length);
      const segmentSize = subset.reduce(
        (count, block) => count * BigInt(block.variants.length),
        factor,
      );

      rawSize += subset.reduce((count, block) => count * block.rawSize, factor);
      size += segmentSize;
      segments.push({ blocks: subset, voteMethod, weights, size: segmentSize });

      for (const block of subset) eligibleBlocks.add(block);
    }
  }

  for (const block of eligibleBlocks) {
    const plugin = registry.require(block.kind);

    for (const variant of block.variants) {
      requiredWarmupBars = Math.max(requiredWarmupBars, plugin.getWarmupBars({ ...variant }));
    }
  }

  return Object.freeze({
    method: parsedMethod,
    size,
    excludedCount: rawSize - size,
    requiredWarmupBars,
    at(index: bigint): ExecutableStrategyDefinition {
      if (typeof index !== 'bigint' || index < 0n || index >= size) {
        throw new RangeError('Search index must be a bigint within the space.');
      }
      let rank = index;

      for (const segment of segments) {
        if (rank >= segment.size) {
          rank -= segment.size;
          continue;
        }
        const weights = segment.weights[Number(rank % BigInt(segment.weights.length))];

        rank /= BigInt(segment.weights.length);
        const selected: SingleStrategyDefinition[] = [];

        for (let axis = segment.blocks.length - 1; axis >= 0; axis -= 1) {
          const block = segment.blocks[axis];

          if (!block) throw new RangeError('Search block axis is absent.');
          const variant = block.variants[Number(rank % BigInt(block.variants.length))];

          if (!variant) throw new RangeError('Search block variant is absent.');
          selected.unshift({ ...variant });
          rank /= BigInt(block.variants.length);
        }

        if (segment.voteMethod === null) {
          const single = selected[0];

          if (!single) throw new RangeError('Search single strategy is absent.');

          return single;
        }

        if (!weights) throw new RangeError('Search weights are absent.');

        return {
          kind: 'composite',
          voteMethod: segment.voteMethod,
          blocks: selected.map((block) => ({
            ...block,
            stopLossPercent: null,
            takeProfitPercent: null,
          })),
          weights: [...weights],
          stopLossPercent: parsed.risk.stopLossPercent,
          takeProfitPercent: parsed.risk.takeProfitPercent,
        };
      }
      throw new RangeError('Search segment is absent.');
    },
  });
}
