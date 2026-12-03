import type {
  ExecutableStrategyDefinition,
  SearchCandidate,
  SearchMethod,
} from '@crypto-force/shared';

export interface SearchSpace {
  readonly method: SearchMethod;
  readonly size: bigint;
  readonly excludedCount: bigint;
  readonly requiredWarmupBars: number;
  at(index: bigint): ExecutableStrategyDefinition;
}

export interface StrategyGenerator {
  readonly id: string;
  readonly version: string;
  readonly space: SearchSpace;
  next(): SearchCandidate | null;
}
