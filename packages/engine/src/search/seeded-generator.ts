import { executableStrategyDefinitionSchema, searchSeedSchema } from '@crypto-force/shared';
import type { SearchMethod } from '@crypto-force/shared';
import { canonicalSearchIdentity } from './canonical-identity';
import type { SearchSpace, StrategyGenerator } from './types';

export function createSeededGenerator(
  space: SearchSpace,
  seed: number,
  id: SearchMethod,
  version: string,
): StrategyGenerator {
  let state = searchSeedSchema.parse(seed);

  if (space.method !== id) throw new RangeError('Search space method must match the generator ID.');
  let remaining = space.size;
  let sequence = 0;
  const swaps = new Map<bigint, bigint>();

  function nextWord(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let word = state;

    word = Math.imul(word ^ (word >>> 15), word | 1);
    word ^= word + Math.imul(word ^ (word >>> 7), word | 61);

    return (word ^ (word >>> 14)) >>> 0;
  }

  function drawBelow(bound: bigint): bigint {
    if (bound === 1n) return 0n;
    const bitLength = (bound - 1n).toString(2).length;
    const wordCount = Math.ceil(bitLength / 32);
    const mask = (1n << BigInt(bitLength)) - 1n;

    for (;;) {
      let value = 0n;

      for (let index = 0; index < wordCount; index += 1) {
        value = (value << 32n) | BigInt(nextWord());
      }
      value &= mask;

      if (value < bound) return value;
    }
  }

  return {
    id,
    version,
    space,
    next() {
      if (remaining === 0n) return null;

      if (sequence === Number.MAX_SAFE_INTEGER) {
        throw new RangeError('Search candidate sequence exceeds the safe integer limit.');
      }
      const index = drawBelow(remaining);
      const rank = swaps.get(index) ?? index;
      const last = remaining - 1n;

      swaps.set(index, swaps.get(last) ?? last);
      swaps.delete(last);
      remaining -= 1n;
      sequence += 1;
      const definition = executableStrategyDefinitionSchema.parse(space.at(rank));

      return { sequence, identity: canonicalSearchIdentity(definition), definition };
    },
  };
}
