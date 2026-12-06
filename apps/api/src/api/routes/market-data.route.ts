import { Router } from 'express';
import type { Auth } from '../../configs/auth';
import type { createMarketDataService } from '../../services/market-data.service';
import type { RealtimeSignalService } from '../../services/realtime-signal.service';
import { createMarketDataController } from '../controllers/market-data.controller';
import { requireSession } from '../middlewares/session.middleware';

export function createMarketDataRouter({
  auth,
  marketDataService,
  realtimeSignalService,
}: {
  auth: Auth;
  marketDataService: ReturnType<typeof createMarketDataService>;
  realtimeSignalService?: RealtimeSignalService | undefined;
}) {
  const router = Router();
  const controller = createMarketDataController(marketDataService, realtimeSignalService);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(requireSession(auth));
  router.get('/candles', controller.candles);
  router.get('/summary', controller.summary);
  router.get('/signals', controller.signals);

  return router;
}
