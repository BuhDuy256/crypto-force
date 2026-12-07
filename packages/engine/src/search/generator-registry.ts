import { DomainGuidedGenerator } from './domain-guided-generator';
import { RandomGenerator } from './random-generator';
import { StratifiedGenerator } from './stratified-generator';
import type { SearchSpace, StrategyGenerator } from './types';

export type StrategyGeneratorFactory = (space: SearchSpace, seed: number) => StrategyGenerator;

export interface StrategyGeneratorRegistration {
  readonly id: string;
  readonly version: string;
  readonly create: StrategyGeneratorFactory;
}

export class GeneratorRegistry {
  private readonly generators = new Map<string, StrategyGeneratorRegistration>();

  register(entry: StrategyGeneratorRegistration): this {
    if (this.generators.has(entry.id)) {
      throw new Error(`Generator "${entry.id}" is already registered.`);
    }
    this.generators.set(entry.id, entry);

    return this;
  }

  require(id: string): StrategyGeneratorRegistration {
    const entry = this.generators.get(id);

    if (!entry) {
      throw new Error(`Unknown generator "${id}".`);
    }

    return entry;
  }

  create(id: string, space: SearchSpace, seed: number): StrategyGenerator {
    return this.require(id).create(space, seed);
  }

  listIds(): string[] {
    return [...this.generators.keys()];
  }
}

export function createDefaultGeneratorRegistry(): GeneratorRegistry {
  return new GeneratorRegistry()
    .register({
      id: 'random',
      version: '1.0.0',
      create: (space, seed) => new RandomGenerator(space, seed),
    })
    .register({
      id: 'domain_guided',
      version: '1.0.0',
      create: (space, seed) => new DomainGuidedGenerator(space, seed),
    })
    .register({
      id: 'stratified',
      version: '1.0.0',
      create: (space, seed) => new StratifiedGenerator(space, seed),
    });
}

export const defaultGeneratorRegistry = createDefaultGeneratorRegistry();
