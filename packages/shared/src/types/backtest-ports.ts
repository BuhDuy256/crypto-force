import type { BacktestBusEvent, BacktestJobPayload } from '../schemas/backtest-realtime.schema';

/** Name of the `pg-boss` queue that carries manual Backtest jobs (ADR-018). */
export const BACKTEST_QUEUE_NAME = 'backtest.manual';

/** PostgreSQL `LISTEN/NOTIFY` channel that carries Backtest progress events (ADR-018). */
export const BACKTEST_EVENTS_CHANNEL = 'backtest_events';

/** Producer side of the Backtest job queue, so services never call `pg-boss` directly (ADR-018). */
export interface BacktestJobQueue {
  start(): Promise<void>;
  enqueue(payload: BacktestJobPayload): Promise<{ jobId: string }>;
  hasActiveJob(runId: string): Promise<boolean>;
  stop(): Promise<void>;
}

/** Cross-process transport of Backtest progress events (ADR-018). */
export interface BacktestProgressBus {
  publish(event: BacktestBusEvent): Promise<void>;
  subscribe(onEvent: (event: BacktestBusEvent) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}
