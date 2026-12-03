import type { SearchCandidate } from '@crypto-force/shared';
import { createSeededGenerator } from './seeded-generator';
import type { SearchSpace, StrategyGenerator } from './types';

export class DomainGuidedGenerator implements StrategyGenerator {
  readonly id = 'domain_guided';
  readonly version = '1.0.0';
  private readonly generator: StrategyGenerator;

  constructor(
    readonly space: SearchSpace,
    seed: number,
  ) {
    this.generator = createSeededGenerator(space, seed, this.id, this.version);
  }

  next(): SearchCandidate | null {
    return this.generator.next();
  }
}
