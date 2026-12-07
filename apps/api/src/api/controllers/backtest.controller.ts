// HTTP adapter for manual Backtest runs (ADR-017). It checks the body, the query, and the UUID path
// id with Zod, calls `BacktestService`, and answers with the shared contract and the status codes in
// `docs/architecture/22-api-endpoints.md`. It owns no database access and no business rule.
import { createBacktestInputSchema } from '@crypto-force/shared';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../errors/app-error';
import type { BacktestService } from '../../services/backtest.service';

const uuidSchema = z.uuid();
const listQuerySchema = z.strictObject({
  strategyId: uuidSchema.optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/)
    .optional(),
});
/** BT-30: the Trades table offers 10, 25, or 50 rows per page. */
const tradesQuerySchema = z.strictObject({
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .optional(),
  pageSize: z.enum(['10', '25', '50']).optional(),
});
const idempotencyKeySchema = z.string().trim().min(1).max(200);

function invalidBody(): AppError {
  return new AppError(400, 'INVALID_BODY', 'The request body is not valid.');
}

function invalidQuery(): AppError {
  return new AppError(400, 'INVALID_QUERY', 'The query is not valid.');
}

function parseBody<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw invalidBody();

  return parsed.data;
}

function parseQuery<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw invalidQuery();

  return parsed.data;
}

function parseId(req: Request): string {
  const parsed = uuidSchema.safeParse(req.params.id);

  if (!parsed.success) throw invalidBody();

  return parsed.data;
}

function idempotencyKeyOf(req: Request): string | undefined {
  const header = req.get('Idempotency-Key');

  if (header === undefined) return undefined;
  const parsed = idempotencyKeySchema.safeParse(header);

  if (!parsed.success) throw invalidBody();

  return parsed.data;
}

/** The account that the session middleware stored for this request. */
function userIdOf(res: Response): string {
  const locals: Record<string, unknown> = res.locals;
  const value = locals.userId;

  if (typeof value !== 'string' || value === '') {
    throw new AppError(401, 'UNAUTHENTICATED', 'The session is not valid.');
  }

  return value;
}

export function createBacktestController(service: BacktestService) {
  const list: RequestHandler = async (req, res) => {
    const query = parseQuery(listQuerySchema, req.query);

    res.json(
      await service.listRuns(userIdOf(res), {
        ...(query.strategyId === undefined ? {} : { strategyId: query.strategyId }),
        ...(query.limit === undefined ? {} : { limit: Number(query.limit) }),
      }),
    );
  };

  const active: RequestHandler = async (_req, res) => {
    res.json(await service.getActiveRun(userIdOf(res)));
  };

  const detail: RequestHandler = async (req, res) => {
    res.json(await service.getRunDetail(userIdOf(res), parseId(req)));
  };

  const trades: RequestHandler = async (req, res) => {
    const id = parseId(req);
    const query = parseQuery(tradesQuerySchema, req.query);
    const page = query.page === undefined ? 1 : Number(query.page);
    const pageSize = query.pageSize === undefined ? 10 : Number(query.pageSize);

    res.json(await service.listTrades(userIdOf(res), id, page, pageSize));
  };

  const create: RequestHandler = async (req, res) => {
    const input = parseBody(createBacktestInputSchema, req.body as unknown);

    res.status(201).json(await service.createRun(userIdOf(res), input, idempotencyKeyOf(req)));
  };

  const cancel: RequestHandler = async (req, res) => {
    res.json(await service.cancelRun(userIdOf(res), parseId(req)));
  };

  return { list, active, detail, trades, create, cancel };
}
