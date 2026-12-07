import type { EngineNewsSentimentItem } from '../schemas/engine.schema';
import type { SearchBusEvent, SearchJobPayload } from '../schemas/search-wire.schema';

export const SEARCH_COORDINATE_QUEUE_NAME = 'search.coordinate';
export const SEARCH_EVALUATE_QUEUE_NAME = 'search.evaluate';
export const SEARCH_EVENTS_CHANNEL = 'search_events';

export interface SearchJobQueue {
  start(): Promise<void>;
  enqueue(payload: SearchJobPayload): Promise<{ jobId: string }>;
  stop(): Promise<void>;
}

export interface SearchEventBus {
  publish(event: SearchBusEvent): Promise<void>;
  subscribe(onEvent: (event: SearchBusEvent) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/** ABI version 1 of the self-contained Search engine artifact. */
export interface SearchEngineArtifactModule {
  SEARCH_ENGINE_ABI_VERSION: number;
  describeArtifact(): {
    abiVersion: 1;
    engineVersion: string;
    generatorVersions: { random: string; domain_guided: string };
  };
  openSearchStream(input: { configuration: unknown }): {
    generatorId: string;
    generatorVersion: string;
    domainSize: string;
    excludedCount: string;
    requiredWarmupBars: number;
    next(): { sequence: number; identity: string; definition: unknown } | null;
  };
  evaluateSearchCandidate(input: {
    definition: unknown;
    config: unknown;
    candles: Float64Array;
    newsItems?: readonly EngineNewsSentimentItem[] | undefined;
    cancelFlag?: Int32Array;
  }):
    | {
        kind: 'success';
        metrics: {
          score: number;
          netReturnPercent: number;
          maxDrawdownPercent: number;
          winRatePercent: number;
          totalTrades: number;
          profitFactor: number | null;
          sharpeRatio: number | null;
        };
      }
    | { kind: 'failure'; code: string; message: string };
}
