import { z } from 'zod';
import { backtestRunSchema } from './backtest.schema';

const runIdSchema = z.string().min(1);
const userIdSchema = z.string().min(1);
const timestampSchema = z.string().min(1);
const progressPercentSchema = z.number().min(0).max(100);

/** Server to client frames on `/api/backtests/ws` (ADR-019). */
export const backtestWsServerEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('backtest_progress'),
    runId: runIdSchema,
    progressPercent: progressPercentSchema,
    updatedAt: timestampSchema,
  }),
  z.strictObject({
    type: z.literal('backtest_completed'),
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('backtest_failed'),
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('backtest_cancelled'),
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('heartbeat'),
    serverTime: z.number().int().nonnegative(),
  }),
  z.strictObject({
    type: z.literal('error'),
    code: z.enum(['CONNECTION_LIMIT_EXCEEDED', 'UNSUPPORTED_MESSAGE']),
    message: z.string().min(1),
  }),
]);

/** Payload of a manual Backtest job in `pg-boss` (ADR-018). */
export const backtestJobPayloadSchema = z.strictObject({
  runId: runIdSchema,
  userId: userIdSchema,
  origin: z.literal('manual'),
  enqueuedAt: timestampSchema,
});

/** Events published on the `backtest_events` PostgreSQL channel (ADR-018). */
export const backtestBusEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('progress'),
    runId: runIdSchema,
    userId: userIdSchema,
    progressPercent: progressPercentSchema,
    updatedAt: timestampSchema,
  }),
  z.strictObject({
    type: z.literal('completed'),
    runId: runIdSchema,
    userId: userIdSchema,
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('failed'),
    runId: runIdSchema,
    userId: userIdSchema,
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('cancelled'),
    runId: runIdSchema,
    userId: userIdSchema,
    run: backtestRunSchema,
  }),
  z.strictObject({
    type: z.literal('cancel_requested'),
    runId: runIdSchema,
    userId: userIdSchema,
    requestedAt: timestampSchema,
  }),
]);

export type BacktestWsServerEvent = z.infer<typeof backtestWsServerEventSchema>;
export type BacktestJobPayload = z.infer<typeof backtestJobPayloadSchema>;
export type BacktestBusEvent = z.infer<typeof backtestBusEventSchema>;
