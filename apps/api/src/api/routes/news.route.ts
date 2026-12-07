import express, { Router, type RequestHandler } from 'express';
import type { Auth } from '../../configs/auth';
import type { NewsService } from '../../services/news.service';
import { createNewsController } from '../controllers/news.controller';
import { requireSession } from '../middlewares/session.middleware';

export function createNewsRouter(deps: {
  auth: Auth;
  newsService: NewsService;
  sessionUser: RequestHandler;
}) {
  const router = Router();
  const controller = createNewsController(deps.newsService);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(requireSession(deps.auth));
  router.use(deps.sessionUser);
  router.use(express.json());
  router.get('/feed', controller.feed);
  router.get('/sentiment-summary', controller.sentimentSummary);
  router.get('/articles/:id', controller.article);
  router.get('/sources', controller.sources);
  router.patch('/sources/:id', controller.toggleSource);
  router.get('/crawl-config', controller.crawlConfig);
  router.put('/crawl-config', controller.updateCrawlConfig);
  router.post('/crawl/start', controller.startCrawl);
  router.post('/crawl/stop', controller.stopCrawl);

  return router;
}
