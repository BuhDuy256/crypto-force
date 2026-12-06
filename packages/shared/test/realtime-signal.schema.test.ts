/**
 * Contract tests for Realtime Strategy Signals REST queries, snapshots, and WebSocket signal frames.
 * Environment: pure Vitest without I/O or doubles.
 * Run: `pnpm --filter @crypto-force/shared exec vitest run test/realtime-signal.schema.test.ts`.
 * Expected values come from docs/architecture/22-api-endpoints.md (Endpoint Market Data and
 * Kênh WebSocket Market Data).
 */
import { describe, expect, it } from 'vitest';
import {
  realtimeSignalSnapshotInputSchema,
  realtimeSignalSnapshotSchema,
  wsClientMessageSchema,
  wsServerMessageSchema,
} from '../src/index';

const STRATEGY_ID = '11111111-1111-4111-8111-111111111111';

describe('realtime signal contracts', () => {
  it('accepts valid REST query input with and without strategyId', () => {
    expect(realtimeSignalSnapshotInputSchema.parse({ pair: 'BTCUSDT', timeframe: '5m' })).toEqual({
      pair: 'BTCUSDT',
      timeframe: '5m',
    });
    expect(
      realtimeSignalSnapshotInputSchema.parse({
        pair: 'ETHUSDT',
        timeframe: '1h',
        strategyId: STRATEGY_ID,
      }),
    ).toEqual({ pair: 'ETHUSDT', timeframe: '1h', strategyId: STRATEGY_ID });
  });

  it('rejects non-UUID strategyId in REST query input', () => {
    expect(
      realtimeSignalSnapshotInputSchema.safeParse({
        pair: 'BTCUSDT',
        timeframe: '5m',
        strategyId: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });

  it('accepts a valid realtime signal snapshot and WS signal frames', () => {
    const snapshot = {
      pair: 'BTCUSDT' as const,
      timeframe: '5m' as const,
      strategyId: STRATEGY_ID,
      strategyName: 'MA Cross',
      strategyKind: 'strategy' as const,
      latestSignal: 'BUY' as const,
      provisional: true,
      lastEvaluatedOpenTime: 1_700_000_100_000,
      markers: [{ openTime: 1_700_000_000_000, signal: 'BUY' as const }],
      overlays: [
        {
          id: 'ma-20',
          label: 'MA(20)',
          tone: 'primary' as const,
          points: [{ openTime: 1_700_000_000_000, value: 98_500.25 }],
        },
      ],
      dataTime: 1_700_000_100_500,
    };

    expect(realtimeSignalSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(
      wsClientMessageSchema.parse({
        type: 'subscribe',
        channels: [
          { kind: 'signal', pair: 'BTCUSDT', timeframe: '5m', strategyId: STRATEGY_ID },
          { kind: 'signal', pair: 'BTCUSDT', timeframe: '15m', strategyId: null },
        ],
      }).type,
    ).toBe('subscribe');
    expect(wsServerMessageSchema.parse({ type: 'signal', signal: snapshot }).type).toBe('signal');
  });

  it('rejects HOLD inside signal markers', () => {
    const result = realtimeSignalSnapshotSchema.safeParse({
      pair: 'BTCUSDT',
      timeframe: '5m',
      strategyId: null,
      strategyName: 'MA Crossover (built-in)',
      strategyKind: 'builtin',
      latestSignal: 'HOLD',
      provisional: false,
      lastEvaluatedOpenTime: 1_700_000_000_000,
      markers: [{ openTime: 1_700_000_000_000, signal: 'HOLD' }],
      overlays: [],
      dataTime: 1_700_000_000_000,
    });

    expect(result.success).toBe(false);
  });
});
