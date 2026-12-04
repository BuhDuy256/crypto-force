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
