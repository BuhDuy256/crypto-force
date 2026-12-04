import { executableStrategyDefinitionSchema } from '@crypto-force/shared';
import type { ExecutableStrategyDefinition } from '@crypto-force/shared';

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;

  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

function normalizedWeights(weights: readonly number[]): number[] {
  // Decimal integer ratios keep scaled vectors equal despite binary floating-point sums.
  const decimals = weights.map((weight) => {
    const [mantissa = '0', exponent = '0'] = weight.toString().split('e');
    const [whole = '0', fraction = ''] = mantissa.split('.');

    return { coefficient: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
  });
  const minimumExponent = Math.min(...decimals.map((value) => value.exponent));
  const integers = decimals.map(
    (value) => value.coefficient * 10n ** BigInt(value.exponent - minimumExponent),
  );
  const total = integers.reduce((sum, value) => sum + value, 0n);
  const scale = Math.max(0, total.toString().length - 300);
  const numberAtScale = (value: bigint) => Number(`${value.toString()}e-${scale}`);

  return integers.map((value) => numberAtScale(value) / numberAtScale(total));
}

export function canonicalSearchIdentity(definition: ExecutableStrategyDefinition): string {
  const parsed = executableStrategyDefinitionSchema.parse(definition);

  if (parsed.kind !== 'composite') return canonicalJson(parsed);
  const weights =
    parsed.voteMethod === 'majority'
      ? parsed.weights.map(() => 1)
      : normalizedWeights(parsed.weights);
  const pairs = parsed.blocks
    .map((block, index) => ({ block, weight: weights[index] ?? 0 }))
    .sort((left, right) => {
      if (left.block.kind !== right.block.kind) return left.block.kind < right.block.kind ? -1 : 1;
      const a = canonicalJson(left.block);
      const b = canonicalJson(right.block);

      return a < b ? -1 : a > b ? 1 : left.weight - right.weight;
    });

  return canonicalJson({
    ...parsed,
    blocks: pairs.map((pair) => pair.block),
    weights: pairs.map((pair) => pair.weight),
  });
}
