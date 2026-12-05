import { AppError } from '../../errors/app-error';
import {
  searchStartRequestSchema,
  searchRetryRequestSchema,
  searchControlRequestSchema,
  searchLeaderboardSortSchema,
  searchPageQuerySchema,
  searchDecimalStringSchema,
  searchSaveRequestSchema,
} from '@crypto-force/shared';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { SearchService } from '../../services/search.service';
import type { createSearchActionService } from '../../services/search-action.service';
import type { SearchCandleStreamService } from '../../services/search-candle-stream.service';
import { searchFailure } from '../../errors/search-error';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

function id(req: Request, name: string): string {
  return z.uuid().parse(req.params[name]);
}

function user(res: Response): string {
  return z.string().parse(res.locals.userId);
}

function page(req: Request) {
  return searchPageQuerySchema.parse({
    limit: req.query.limit,
    ...(req.query.cursor !== undefined ? { cursor: req.query.cursor } : {}),
  });
}

function revision(req: Request) {
  return searchDecimalStringSchema.parse(req.query.atEventRevision);
}

export function createSearchController(
  service: SearchService,
  actions?: ReturnType<typeof createSearchActionService>,
  candles?: SearchCandleStreamService,
): Record<string, RequestHandler> {
  const requireActions = () => {
    if (!actions) throw searchFailure('SEARCH_TEMPORARILY_UNAVAILABLE');

    return actions;
  };

  return {
    preflight: async (req, res) => {
      res.json(await service.preflight(user(res), req.body));
    },
    start: async (req, res) => {
      const result = await service.start(
        user(res),
        z.uuid().parse(req.headers['idempotency-key']),
        searchStartRequestSchema.parse(req.body),
      );

      res.status(result.replayed ? 200 : 201).json(result);
    },
    retry: async (req, res) => {
      const result = await service.retry(
        user(res),
        id(req, 'sessionId'),
        z.uuid().parse(req.headers['idempotency-key']),
        searchRetryRequestSchema.parse(req.body),
      );

      res.status(result.replayed ? 200 : 201).json(result);
    },
    control: async (req, res) => {
      res.json(
        await service.control(
          user(res),
          id(req, 'sessionId'),
          z.enum(['pause', 'resume', 'stop']).parse(req.params.action),
          searchControlRequestSchema.parse(req.body),
        ),
      );
    },
    active: async (_req, res) => {
      res.json(await service.active(user(res)));
    },
    history: async (req, res) => {
      res.json(await service.history(user(res), page(req)));
    },
    detail: async (req, res) => {
      res.json(
        await service.detail(user(res), id(req, 'sessionId'), {
          sort: searchLeaderboardSortSchema.parse(req.query.sort),
          limit: page(req).limit,
          candidateId:
            req.query.candidateId === undefined ? null : z.uuid().parse(req.query.candidateId),
        }),
      );
    },
    leaderboard: async (req, res) => {
      res.json(
        await service.leaderboard(user(res), id(req, 'sessionId'), {
          ...page(req),
          sort: searchLeaderboardSortSchema.parse(req.query.sort),
          atEventRevision: revision(req),
        }),
      );
    },
    candidate: async (req, res) => {
      res.json(
        await service.candidate(
          user(res),
          id(req, 'sessionId'),
          id(req, 'candidateId'),
          revision(req),
        ),
      );
    },
    retest: async (req, res) => {
      z.strictObject({}).parse(req.body);
      res.json(
        await requireActions().retest(user(res), id(req, 'sessionId'), id(req, 'candidateId')),
      );
    },
    save: async (req, res) => {
      const parsed = searchSaveRequestSchema.safeParse(req.body);

      if (!parsed.success) {
        if (z.strictObject({ name: z.unknown() }).safeParse(req.body).success)
          throw new AppError(400, 'INVALID_BODY', 'The request body is not valid.');
        throw searchFailure('INVALID_REQUEST');
      }
      const input = parsed.data;

      res
        .status(201)
        .json(
          await requireActions().save(
            user(res),
            id(req, 'sessionId'),
            id(req, 'candidateId'),
            input.name,
          ),
        );
    },
    notifications: async (req, res) => {
      const unreadOnly =
        z.enum(['true', 'false']).optional().parse(req.query.unreadOnly) === 'true';

      res.json(await requireActions().notifications(user(res), { ...page(req), unreadOnly }));
    },
    markRead: async (req, res) => {
      z.strictObject({}).parse(req.body);
      res.json({ notification: await requireActions().markRead(user(res), id(req, 'eventId')) });
    },
    audit: async (req, res) => {
      res.json(
        await requireActions().audit(user(res), id(req, 'sessionId'), {
          ...page(req),
          atEventRevision: revision(req),
        }),
      );
    },
    attempts: async (req, res) => {
      res.json(
        await requireActions().attempts(user(res), id(req, 'sessionId'), id(req, 'candidateId'), {
          ...page(req),
          atEventRevision: revision(req),
        }),
      );
    },
    candles: async (req, res) => {
      if (!candles) throw searchFailure('SEARCH_TEMPORARILY_UNAVAILABLE');
      const controller = new AbortController();
      const abort = () => {
        controller.abort();
      };

      res.once('close', abort);
      const download = await candles.download({
        userId: user(res),
        sessionId: id(req, 'sessionId'),
        authSessionId: z.string().parse(res.locals.authSessionId),
        signal: controller.signal,
      });

      try {
        res
          .type('application/octet-stream')
          .setHeader('X-Candle-Digest', download.digest)
          .setHeader('Content-Disposition', `attachment; filename="${download.filename}"`);
        await pipeline(Readable.from(download.body), res, { signal: controller.signal });
      } finally {
        download.release();
        res.off('close', abort);
      }
    },
  };
}
