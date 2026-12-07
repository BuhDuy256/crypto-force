import {
  newsFeedQuerySchema,
  newsSentimentSummaryQuerySchema,
  toggleNewsSourceInputSchema,
  updateNewsCrawlConfigInputSchema,
} from '@crypto-force/shared';
import type { RequestHandler, Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../errors/app-error';
import type { NewsService } from '../../services/news.service';

function parse<T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_BODY'): T {
  const result = schema.safeParse(value);

  if (!result.success)
    throw new AppError(
      400,
      code,
      code === 'INVALID_QUERY' ? 'The query is not valid.' : 'The request body is not valid.',
    );

  return result.data;
}

function userIdOf(res: Response): string {
  const locals: Record<string, unknown> = res.locals;

  if (typeof locals.userId !== 'string' || locals.userId === '')
    throw new AppError(401, 'UNAUTHENTICATED', 'The session is not valid.');

  return locals.userId;
}

const uuidSchema = z.uuid();

export function createNewsController(service: NewsService) {
  const feed: RequestHandler = async (req, res) => {
    res.json(await service.getFeed(parse(newsFeedQuerySchema, req.query, 'INVALID_QUERY')));
  };
  const sentimentSummary: RequestHandler = async (req, res) => {
    const query = parse(newsSentimentSummaryQuerySchema, req.query, 'INVALID_QUERY');

    res.json(await service.getSentimentSummary24h(query.asset));
  };
  const article: RequestHandler = async (req, res) => {
    res.json(await service.getArticleDetail(parse(uuidSchema, req.params.id)));
  };
  const sources: RequestHandler = async (_req, res) => {
    res.json(await service.listSources());
  };
  const toggleSource: RequestHandler = async (req, res) => {
    const id = parse(uuidSchema, req.params.id);
    const input = parse(toggleNewsSourceInputSchema, req.body as unknown);

    res.json(await service.toggleSource(id, input));
  };
  const crawlConfig: RequestHandler = async (_req, res) => {
    res.json(await service.getCrawlConfig(userIdOf(res)));
  };
  const updateCrawlConfig: RequestHandler = async (req, res) => {
    const input = parse(updateNewsCrawlConfigInputSchema, req.body as unknown);

    res.json(await service.updateCrawlConfig(userIdOf(res), input));
  };
  const startCrawl: RequestHandler = async (_req, res) => {
    res.json(await service.startCrawl(userIdOf(res)));
  };
  const stopCrawl: RequestHandler = async (_req, res) => {
    res.json(await service.stopCrawl(userIdOf(res)));
  };

  return {
    feed,
    sentimentSummary,
    article,
    sources,
    toggleSource,
    crawlConfig,
    updateCrawlConfig,
    startCrawl,
    stopCrawl,
  };
}
