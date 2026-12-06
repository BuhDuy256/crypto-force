// HTTP adapter for the Strategy Library and Composite Builder (ADR-016). It checks the body, the
// query, the UUID path id, and the optional `Idempotency-Key` header with Zod, calls
// `StrategyService`, and answers with the shared contract and the status codes in
// `docs/architecture/22-api-endpoints.md`. It owns no database access, no business rule, and no
// request-content logging.
import {
  compositeInputSchema,
  createStrategyInputSchema,
  renameStrategyInputSchema,
  strategyPreviewRequestSchema,
  updateStrategyInputSchema,
} from '@crypto-force/shared';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../errors/app-error';
import type { StrategyService } from '../../services/strategy.service';

const uuidSchema = z.uuid();
const strategyListQuerySchema = z.strictObject({
  kind: z.enum(['all', 'strategy', 'composite']).optional(),
  q: z.string().trim().min(1).optional(),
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

export function createStrategyController(service: StrategyService) {
  const preview: RequestHandler = async (req, res) => {
    const input = parseBody(strategyPreviewRequestSchema, req.body as unknown);
    // SE-40: the page read may take up to 60 seconds, so a client that leaves cancels it.
    const controller = new AbortController();
    const abort = () => {
      controller.abort();
    };

    res.on('close', abort);

    try {
      res.json(await service.preview(userIdOf(res), input, controller.signal));
    } finally {
      res.removeListener('close', abort);
    }
  };

  const list: RequestHandler = async (req, res) => {
    const query = parseQuery(strategyListQuerySchema, req.query);

    res.json(
      await service.list(userIdOf(res), {
        ...(query.kind === undefined ? {} : { kind: query.kind }),
        ...(query.q === undefined ? {} : { q: query.q }),
      }),
    );
  };

  const detail: RequestHandler = async (req, res) => {
    res.json(await service.getDetail(userIdOf(res), parseId(req)));
  };

  const create: RequestHandler = async (req, res) => {
    const input = parseBody(createStrategyInputSchema, req.body as unknown);

    res.status(201).json(await service.create(userIdOf(res), input, idempotencyKeyOf(req)));
  };

  const update: RequestHandler = async (req, res) => {
    const input = parseBody(updateStrategyInputSchema, req.body as unknown);

    res.json(await service.update(userIdOf(res), parseId(req), input));
  };

  const rename: RequestHandler = async (req, res) => {
    const input = parseBody(renameStrategyInputSchema, req.body as unknown);

    res.json(await service.rename(userIdOf(res), parseId(req), input));
  };

  const duplicate: RequestHandler = async (req, res) => {
    res.status(201).json(await service.duplicate(userIdOf(res), parseId(req)));
  };

  const remove: RequestHandler = async (req, res) => {
    res.json(await service.delete(userIdOf(res), parseId(req)));
  };

  const restore: RequestHandler = async (req, res) => {
    res.json(await service.restore(userIdOf(res), parseId(req)));
  };

  const setSignalSource: RequestHandler = async (req, res) => {
    res.json(await service.setSignalSource(userIdOf(res), parseId(req)));
  };

  const clearSignalSource: RequestHandler = async (_req, res) => {
    await service.clearSignalSource(userIdOf(res));
    res.status(204).end();
  };

  const createComposite: RequestHandler = async (req, res) => {
    const input = parseBody(compositeInputSchema, req.body as unknown);

    res.status(201).json(await service.createComposite(userIdOf(res), input));
  };

  const updateComposite: RequestHandler = async (req, res) => {
    const input = parseBody(compositeInputSchema, req.body as unknown);

    res.json(await service.updateComposite(userIdOf(res), parseId(req), input));
  };

  return {
    preview,
    list,
    detail,
    create,
    update,
    rename,
    duplicate,
    remove,
    restore,
    setSignalSource,
    clearSignalSource,
    createComposite,
    updateComposite,
  };
}
