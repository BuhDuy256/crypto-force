// Validates the Backtest realtime Zod contracts that the API, worker, and Web app consume in Phase 5.
// Pure Zod unit test: no fake, database, network, or timer. Run with
// `pnpm --filter @crypto-force/shared test`.
// The event types and payload fields come from the Interfaces in
// docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-21-shared-phase5-contracts.md
// and from the Backtest WebSocket and queue bus design in docs/architecture/22-api-endpoints.md.
import { expect, test } from 'vitest';
import type { BacktestRun } from '../src/schemas/backtest.schema';
import {
  backtestBusEventSchema,
  backtestJobPayloadSchema,
  backtestWsServerEventSchema,
} from '../src/schemas/backtest-realtime.schema';

const terminalRun: BacktestRun = {
  id: 'run-1',
  status: 'completed',
  progressPercent: 100,
  strategyId: null,
  strategyName: 'MA Crossover',
  strategyVersion: 'built-in',
  strategyKind: 'builtin',
  rules: ['LONG when MA(20) crosses above MA(50)'],
  pair: 'BTCUSDT',
  timeframe: '1h',
  from: '2025-05-01',
  to: '2025-05-15',
  capitalUsd: 100,
  feePercent: 0.08,
  slippageBps: 5,
  startedAt: '2026-11-30T00:00:00.000Z',
  endedAt: '2026-11-30T00:02:00.000Z',
  resultLabel: '+8.42% · max DD −1.20%',
  failureReason: null,
};

test('validates backtest job payload and progress bus events', () => {
  expect(
    backtestJobPayloadSchema.safeParse({
      runId: 'run-1',
      userId: 'user-1',
      origin: 'manual',
      enqueuedAt: '2026-11-30T00:00:00.000Z',
    }).success,
  ).toBe(true);
  expect(
    backtestBusEventSchema.safeParse({
      type: 'cancel_requested',
      runId: 'run-1',
      userId: 'user-1',
      requestedAt: '2026-11-30T00:01:00.000Z',
    }).success,
  ).toBe(true);
  expect(
    backtestWsServerEventSchema.safeParse({
      type: 'backtest_progress',
      runId: 'run-1',
      progressPercent: 45,
      updatedAt: '2026-11-30T00:01:00.000Z',
    }).success,
  ).toBe(true);
});

test('rejects a job payload with another origin or an unknown field', () => {
  const payload = {
    runId: 'run-1',
    userId: 'user-1',
    origin: 'manual' as const,
    enqueuedAt: '2026-11-30T00:00:00.000Z',
  };
  expect(backtestJobPayloadSchema.safeParse({ ...payload, origin: 'scheduled' }).success).toBe(
    false,
  );
  expect(backtestJobPayloadSchema.safeParse({ ...payload, cancelledAt: null }).success).toBe(false);
});

test('validates progress and terminal bus events', () => {
  expect(
    backtestBusEventSchema.safeParse({
      type: 'progress',
      runId: 'run-1',
      userId: 'user-1',
      progressPercent: 45,
      updatedAt: '2026-11-30T00:01:00.000Z',
    }).success,
  ).toBe(true);
  for (const type of ['completed', 'failed', 'cancelled'] as const) {
    expect(
      backtestBusEventSchema.safeParse({ type, runId: 'run-1', userId: 'user-1', run: terminalRun })
        .success,
    ).toBe(true);
  }
});

test('validates websocket heartbeat, error, and terminal events', () => {
  expect(
    backtestWsServerEventSchema.safeParse({ type: 'heartbeat', serverTime: 1_763_000_000_000 })
      .success,
  ).toBe(true);
  expect(
    backtestWsServerEventSchema.safeParse({
      type: 'error',
      code: 'UNSUPPORTED_MESSAGE',
      message: 'The Backtest channel does not accept client messages.',
    }).success,
  ).toBe(true);
  for (const type of ['backtest_completed', 'backtest_failed', 'backtest_cancelled'] as const) {
    expect(backtestWsServerEventSchema.safeParse({ type, run: terminalRun }).success).toBe(true);
    expect(backtestWsServerEventSchema.safeParse({ type }).success).toBe(false);
  }
});

test('rejects bus events with an invalid percentage or without a user or run', () => {
  const progress = {
    type: 'progress' as const,
    runId: 'run-1',
    userId: 'user-1',
    progressPercent: 45,
    updatedAt: '2026-11-30T00:01:00.000Z',
  };
  expect(backtestBusEventSchema.safeParse({ ...progress, progressPercent: 101 }).success).toBe(
    false,
  );
  expect(backtestBusEventSchema.safeParse({ ...progress, progressPercent: -1 }).success).toBe(
    false,
  );
  expect(backtestBusEventSchema.safeParse({ ...progress, userId: '' }).success).toBe(false);
  expect(backtestBusEventSchema.safeParse({ ...progress, userId: undefined }).success).toBe(false);
  expect(backtestBusEventSchema.safeParse({ ...progress, extra: true }).success).toBe(false);
  for (const type of ['completed', 'failed', 'cancelled'] as const) {
    expect(
      backtestBusEventSchema.safeParse({ type, runId: 'run-1', userId: 'user-1' }).success,
    ).toBe(false);
  }
});

test('rejects a job payload without a user', () => {
  expect(
    backtestJobPayloadSchema.safeParse({
      runId: 'run-1',
      origin: 'manual',
      enqueuedAt: '2026-11-30T00:00:00.000Z',
    }).success,
  ).toBe(false);
});

test('rejects progress outside 0 to 100 and unknown websocket fields', () => {
  const event = {
    type: 'backtest_progress' as const,
    runId: 'run-1',
    progressPercent: 45,
    updatedAt: '2026-11-30T00:01:00.000Z',
  };
  expect(backtestWsServerEventSchema.safeParse({ ...event, progressPercent: 101 }).success).toBe(
    false,
  );
  expect(backtestWsServerEventSchema.safeParse({ ...event, progressPercent: -1 }).success).toBe(
    false,
  );
  expect(backtestWsServerEventSchema.safeParse({ ...event, extra: true }).success).toBe(false);
});
