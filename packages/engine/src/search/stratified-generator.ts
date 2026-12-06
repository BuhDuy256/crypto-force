import type { SearchCandidate } from '@crypto-force/shared';
import { canonicalSearchIdentity } from './canonical-identity';
import type { SearchSpace, StrategyGenerator } from './types';

export class StratifiedGenerator implements StrategyGenerator {
  readonly id = 'stratified';
  readonly version = '1.0.0';
  private readonly strata: { start: bigint; width: bigint; offset: bigint; emitted: bigint }[];
  private cursor = 0;
  private sequence = 0;

  constructor(
    readonly space: SearchSpace,
    seed: number,
    strataCount = 4,
  ) {
    if (!Number.isSafeInteger(seed) || seed < 0) {
      throw new RangeError('The seed must be a non-negative safe integer.');
    }

    if (!Number.isSafeInteger(strataCount) || strataCount < 1) {
      throw new RangeError('The stratum count must be a positive safe integer.');
    }
    const count = Number(space.size < BigInt(strataCount) ? space.size : BigInt(strataCount));

    this.strata = Array.from({ length: count }, (_, index) => {
      const start = (BigInt(index) * space.size) / BigInt(count);
      const end = (BigInt(index + 1) * space.size) / BigInt(count);
      const width = end - start;

      return { start, width, offset: BigInt(seed) % width, emitted: 0n };
    });
  }

  next(): SearchCandidate | null {
    for (let checked = 0; checked < this.strata.length; checked += 1) {
      const stratum = this.strata[this.cursor];

      this.cursor = (this.cursor + 1) % this.strata.length;

      if (!stratum || stratum.emitted === stratum.width) continue;

      if (this.sequence === Number.MAX_SAFE_INTEGER) {
        throw new RangeError('Search candidate sequence exceeds the safe integer limit.');
      }
      const rank = stratum.start + ((stratum.offset + stratum.emitted) % stratum.width);
      const definition = this.space.at(rank);

      stratum.emitted += 1n;
      this.sequence += 1;

      return { sequence: this.sequence, identity: canonicalSearchIdentity(definition), definition };
    }

    return null;
  }
}
