import type { RequestHandler } from 'msw';
import { backtestHandlers } from './backtest.handlers';
import { marketDataHandlers } from './market-data.handlers';
import { strategyHandlers } from './strategy.handlers';
import { discoveryHandlers } from './discovery.handlers';

export const handlers: RequestHandler[] = [
  ...discoveryHandlers,
  ...marketDataHandlers,
  ...strategyHandlers,
  ...backtestHandlers,
];
